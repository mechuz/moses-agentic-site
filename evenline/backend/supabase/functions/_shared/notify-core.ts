// Outbound engine shared by line-inbound, notify and sla-sweeper:
//   - every SMS / call / email is written to outbound_messages (who, why, status) before it is sent,
//   - consent, STOP and TCPA quiet hours are enforced here, in one place,
//   - emergency pages, case escalations, department alerts, call-off fill offers and review requests,
//   - native push to the members' registered devices (device_tokens; FCM / APNs, see push.ts) alongside SMS.
//
// Minimum necessary (HIPAA): pages and alerts carry the facility, case number, department, priority and a
// console link — never resident names, diagnoses or the caller's words. Staff open the console to see more.
import { type Db, loadCarePack, must } from "./db.ts";
import { functionsBaseUrl, optEnv } from "./env.ts";
import type { Logger } from "./log.ts";
import { maskPhone } from "./log.ts";
import { audit } from "./audit.ts";
import { el, placeCall, sendSms, twiml } from "./twilio.ts";
import { sendEmail } from "./brevo.ts";
import { formatLocal, formatLocalDate, isOpen, isQuietHours } from "./time.ts";
import { type EmergencyKind, emergencyLabel } from "./safety.ts";
import { allegationDepartment, BILLING_DEPARTMENTS, feedbackBlockReason, LOW_RATING_MAX, packLeaders } from "./care-rules.ts";
import { type PushMessage, type PushPlatform, pushSender } from "./push.ts";
import type {
  CallOff,
  CarePack,
  CaseRow,
  Contact,
  Conversation,
  Facility,
  OutboundPurpose,
  Priority,
  Responder,
} from "./types.ts";
import { CALL_OFF_COLS, CONTACT_COLS } from "./types.ts";

export interface Ctx {
  db: Db;
  /** Actor written to audit rows, e.g. "svc:ai:concierge", "svc:sla-sweeper", "user:<uuid>". */
  actor: string;
  log: Logger;
}

export type SendStatus = "sent" | "failed" | "blocked" | "deferred";

interface Related {
  entity: string;
  id: string;
}

// ============================================================================ primitives

export interface SmsOpts {
  facility: Facility;
  to: string | null | undefined;
  body: string;
  purpose: OutboundPurpose;
  contact?: (Pick<Contact, "id" | "consent_sms" | "sms_opted_out_at"> & { timezone?: string | null }) | null;
  related?: Related;
  /** Non-operational messages (review requests, broadcasts) need recorded prior consent. */
  requireConsent?: boolean;
  /** Non-urgent messages wait for 8:00–20:00 in the recipient's time zone (TCPA + strictest state rules). */
  respectQuietHours?: boolean;
  /**
   * Emergency pages: the page goes out even if the outbound_messages log insert fails (the log is
   * best-effort and retried after the send). Never used for consent-gated messages.
   */
  critical?: boolean;
}

/** Quiet-hours window end used for every non-urgent text (strictest common state rule). */
export const QUIET_END = "20:00";

/** True when a non-urgent text to this recipient must wait (recipient time zone, else the facility's). */
export function recipientQuiet(f: Pick<Facility, "timezone">, contact?: { timezone?: string | null } | null, now = new Date()): boolean {
  return isQuietHours(now, contact?.timezone || f.timezone, QUIET_END);
}

async function logOutbound(ctx: Ctx, row: Record<string, unknown>, critical: boolean): Promise<string | null> {
  const ins = await ctx.db.from("outbound_messages").insert(row).select("id").single();
  if (ins.error) {
    if (!critical) must(ins, "outbound insert");
    ctx.log.error("outbound_log_failed", { purpose: row.purpose, code: ins.error.code });
    return null;
  }
  return ins.data.id as string;
}

async function finishLog(ctx: Ctx, rowId: string | null, row: Record<string, unknown>, patch: Record<string, unknown>) {
  if (rowId) {
    await ctx.db.from("outbound_messages").update(patch).eq("id", rowId);
    return;
  }
  // The pre-send insert failed (critical page): try once more to leave a record of what was sent.
  const { error } = await ctx.db.from("outbound_messages").insert({ ...row, ...patch });
  if (error) ctx.log.error("outbound_log_retry_failed", { purpose: row.purpose, code: error.code });
}

export async function sendSmsLogged(ctx: Ctx, o: SmsOpts): Promise<SendStatus> {
  if (!o.to) return "failed";
  if (o.respectQuietHours && recipientQuiet(o.facility, o.contact)) return "deferred";
  let blocked: string | null = null;
  if (o.contact?.sms_opted_out_at) blocked = "opted_out";
  else if (o.requireConsent && !o.contact?.consent_sms) blocked = "no_consent";
  else if (!o.facility.phone && !optEnv("TWILIO_MESSAGING_SERVICE_SID")) blocked = "no_from_number";
  const critical = !!o.critical && !o.requireConsent;

  const row = {
    facility_id: o.facility.id,
    channel: "sms",
    to_address: o.to,
    contact_id: o.contact?.id ?? null,
    purpose: o.purpose,
    related_entity: o.related?.entity ?? null,
    related_id: o.related?.id ?? null,
    body: o.body,
    status: blocked ? "blocked" : "queued",
    error: blocked,
  };
  const rowId = await logOutbound(ctx, row, critical);
  if (blocked) {
    ctx.log.info("sms_blocked", { purpose: o.purpose, reason: blocked });
    return "blocked";
  }
  try {
    const r = await sendSms({
      to: o.to,
      from: o.facility.phone ?? "",
      body: o.body,
      statusCallback: `${functionsBaseUrl()}/line-inbound?step=sms-status`,
    });
    await finishLog(ctx, rowId, row, { status: "sent", provider_id: r.sid });
    return "sent";
  } catch (e) {
    const err = e instanceof Error ? e.message : String(e);
    await finishLog(ctx, rowId, row, { status: "failed", error: err.slice(0, 300) });
    ctx.log.warn("sms_failed", { purpose: o.purpose, to: maskPhone(o.to), err });
    return "failed";
  }
}

export interface CallOpts {
  facility: Facility;
  to: string | null | undefined;
  say: string;
  purpose: OutboundPurpose;
  related?: Related;
  /** See SmsOpts.critical. */
  critical?: boolean;
}

/** Outbound voice page: reads `say` twice. Used for P1 pages so a sleeping phone actually rings. */
export async function placeCallLogged(ctx: Ctx, o: CallOpts): Promise<SendStatus> {
  if (!o.to) return "failed";
  const from = o.facility.phone ?? optEnv("TWILIO_PAGER_FROM");
  const row = {
    facility_id: o.facility.id,
    channel: "voice",
    to_address: o.to,
    purpose: o.purpose,
    related_entity: o.related?.entity ?? null,
    related_id: o.related?.id ?? null,
    body: o.say,
    status: from ? "queued" : "blocked",
    error: from ? null : "no_from_number",
  };
  const rowId = await logOutbound(ctx, row, !!o.critical);
  if (!from) return "blocked";
  const v = { voice: "Polly.Joanna-Neural", language: "en-US" };
  const doc = twiml(el("Say", v, o.say), el("Pause", { length: 1 }), el("Say", v, o.say));
  try {
    const r = await placeCall({ to: o.to, from, twiml: doc });
    await finishLog(ctx, rowId, row, { status: "sent", provider_id: r.sid });
    return "sent";
  } catch (e) {
    const err = e instanceof Error ? e.message : String(e);
    await finishLog(ctx, rowId, row, { status: "failed", error: err.slice(0, 300) });
    ctx.log.warn("call_failed", { purpose: o.purpose, to: maskPhone(o.to), err });
    return "failed";
  }
}

export interface EmailOpts {
  facility: Facility;
  to: string | null | undefined;
  toName?: string | null;
  subject: string;
  text: string;
  purpose: OutboundPurpose;
  contact?: Pick<Contact, "id" | "consent_email"> | null;
  related?: Related;
  /** Commercial-ish mail (review requests): needs consent and gets a CAN-SPAM footer + List-Unsubscribe. */
  marketing?: boolean;
}

export async function sendEmailLogged(ctx: Ctx, o: EmailOpts): Promise<SendStatus> {
  if (!o.to) return "failed";
  const blocked = o.marketing && !o.contact?.consent_email ? "no_consent" : null;
  let text = o.text;
  const headers: Record<string, string> = {};
  if (o.marketing) {
    const unsub = optEnv("EVENLINE_UNSUBSCRIBE_EMAIL") ?? optEnv("BREVO_SENDER_EMAIL");
    text += `\n\n—\n${o.facility.name}${o.facility.address ? `\n${o.facility.address}` : ""}\n` +
      `You received this because you are a contact of ${o.facility.name}. To stop these emails, reply "unsubscribe"` +
      (unsub ? ` or write to ${unsub}.` : ".");
    if (unsub) headers["List-Unsubscribe"] = `<mailto:${unsub}?subject=unsubscribe>`;
  }
  const ins = await ctx.db
    .from("outbound_messages")
    .insert({
      facility_id: o.facility.id,
      channel: "email",
      to_address: o.to,
      contact_id: o.contact?.id ?? null,
      purpose: o.purpose,
      related_entity: o.related?.entity ?? null,
      related_id: o.related?.id ?? null,
      body: `${o.subject}\n\n${text}`,
      status: blocked ? "blocked" : "queued",
      error: blocked,
    })
    .select("id")
    .single();
  const rowId = must(ins, "outbound insert").id as string;
  if (blocked) return "blocked";
  try {
    const r = await sendEmail({
      to: { email: o.to, name: o.toName ?? undefined },
      subject: o.subject,
      text,
      headers: Object.keys(headers).length ? headers : undefined,
      tags: [o.purpose],
    });
    await ctx.db.from("outbound_messages").update({ status: "sent", provider_id: r.messageId }).eq("id", rowId);
    return "sent";
  } catch (e) {
    const err = e instanceof Error ? e.message : String(e);
    await ctx.db.from("outbound_messages").update({ status: "failed", error: err.slice(0, 300) }).eq("id", rowId);
    ctx.log.warn("email_failed", { purpose: o.purpose, err });
    return "failed";
  }
}

// ============================================================================ push

/** Notification categories members can switch off for push (settings in the app). P1 cannot be switched off. */
export type PushCategory = "p1" | "new_cases" | "sla_breaches" | "leads" | "call_offs" | "family_messages" | "broadcasts";

export interface PushMember {
  user_id: string;
  role: string;
  facility_ids: string[] | null;
  departments: string[] | null;
  phone: string | null;
  notification_prefs: Record<string, { push?: boolean } | undefined> | null;
}

/** True when this member should get a push in `category` for facility `f`. */
export function wantsPush(m: PushMember, f: Pick<Facility, "id">, category: PushCategory): boolean {
  if (m.role === "family" && category !== "broadcasts" && category !== "family_messages") return false;
  const inFacility = m.role === "owner" || m.role === "admin" || (m.facility_ids ?? []).includes(f.id);
  if (!inFacility) return false;
  return category === "p1" || m.notification_prefs?.[category]?.push !== false;
}

/**
 * Push to every registered device of these users. Dead tokens are deleted; each attempt is logged in
 * outbound_messages (channel push, token masked). Never throws: push is in addition to SMS/voice, not instead.
 */
export async function pushToUsers(
  ctx: Ctx,
  f: Facility,
  userIds: string[],
  msg: PushMessage,
  purpose: OutboundPurpose,
  related?: Related,
): Promise<number> {
  const ids = [...new Set(userIds)].filter(Boolean);
  if (!ids.length) return 0;
  const r = await ctx.db.from("device_tokens").select("id, user_id, platform, token").in("user_id", ids).limit(1000);
  if (r.error) {
    ctx.log.warn("push_tokens_query_failed", { code: r.error.code });
    return 0;
  }
  let sent = 0;
  await Promise.allSettled((r.data as { id: string; platform: PushPlatform; token: string }[]).map(async (t) => {
    const sender = pushSender(t.platform);
    if (!sender?.configured()) return;
    const res = await sender.send(t.token, msg);
    if (res.status === "sent") sent++;
    if (res.status === "invalid_token") await ctx.db.from("device_tokens").delete().eq("id", t.id);
    const { error } = await ctx.db.from("outbound_messages").insert({
      facility_id: f.id,
      channel: "push",
      to_address: `${t.platform}:…${t.token.slice(-6)}`,
      purpose,
      related_entity: related?.entity ?? null,
      related_id: related?.id ?? null,
      body: `${msg.title}\n${msg.body}`,
      status: res.status === "sent" ? "sent" : "failed",
      error: res.status === "sent" ? null : (res.error ?? res.status).slice(0, 300),
    });
    if (error) ctx.log.warn("push_log_failed", { code: error.code });
  }));
  return sent;
}

/** Push to the facility's members chosen by `pick`, honouring each member's category preference. */
export async function pushToMembers(
  ctx: Ctx,
  f: Facility,
  pick: (m: PushMember) => boolean,
  category: PushCategory,
  msg: PushMessage,
  purpose: OutboundPurpose,
  related?: Related,
): Promise<number> {
  try {
    const r = await ctx.db.from("members").select("user_id, role, facility_ids, departments, phone, notification_prefs").eq("org_id", f.org_id).limit(2000);
    if (r.error) {
      ctx.log.warn("push_members_query_failed", { code: r.error.code });
      return 0;
    }
    const ids = (r.data as PushMember[]).filter((m) => wantsPush(m, f, category) && pick(m)).map((m) => m.user_id);
    return await pushToUsers(ctx, f, ids, msg, purpose, related);
  } catch (e) {
    ctx.log.warn("push_failed", { err: e instanceof Error ? e.message : String(e) });
    return 0;
  }
}

const LEADERS = new Set(["owner", "admin", "director", "oncall"]);
const phoneSet = (rs: Responder[]) => new Set(rs.map((r) => r.phone).filter((x): x is string => !!x));

// ============================================================================ helpers

export function consoleUrl(f: Facility, path: string): string {
  const base = (f.settings.console_url ?? optEnv("EVENLINE_CONSOLE_URL") ?? "").replace(/\/+$/, "");
  return base ? `${base}/#/${path.replace(/^\/+/, "")}` : `(open Evenline: ${path})`;
}

function dedupe(rs: (Responder | undefined | null)[]): Responder[] {
  const seen = new Set<string>();
  const out: Responder[] = [];
  for (const r of rs) {
    if (!r || (!r.phone && !r.email)) continue;
    const k = r.phone || r.email!;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(r);
  }
  return out;
}

/** Responders for the pack's page_roles (charge_nurse, administrator, …) from settings.oncall. */
export function pageResponders(f: Facility, pack: CarePack): Responder[] {
  const oc = f.settings.oncall ?? {};
  const roles = pack.emergency_rules.page_roles?.length ? pack.emergency_rules.page_roles : ["charge_nurse", "administrator"];
  return dedupe(
    roles.flatMap((role) => {
      const direct = (oc as Record<string, unknown>)[role] as Responder | undefined;
      return direct ? [direct] : (oc.ladder ?? []).filter((r) => r.role === role);
    }),
  );
}

export function ladder(f: Facility): Responder[] {
  const oc = f.settings.oncall ?? {};
  return dedupe(oc.ladder?.length ? oc.ladder : [oc.charge_nurse, oc.administrator]);
}

function departmentResponders(f: Facility, pack: CarePack, department: string): Responder[] {
  const map = f.settings.department_contacts ?? {};
  const key = Object.keys(map).find((k) => k.toLowerCase() === department.toLowerCase());
  if (key) return dedupe(map[key]);
  if (department.toLowerCase() === pack.emergency_rules.clinical_department.toLowerCase()) {
    return dedupe([f.settings.oncall?.charge_nurse]);
  }
  return dedupe([f.settings.oncall?.administrator]);
}

export async function caseEvent(
  ctx: Ctx,
  c: Pick<CaseRow, "id" | "facility_id">,
  kind: "notification" | "escalation" | "ai_action" | "grievance" | "note",
  body: string,
  detail: Record<string, unknown>,
) {
  const { error } = await ctx.db.from("case_events").insert({
    case_id: c.id,
    facility_id: c.facility_id,
    actor: ctx.actor,
    kind,
    body,
    detail,
  });
  if (error) ctx.log.error("case_event_failed", { kind, code: error.code });
}

const count = (rs: PromiseSettledResult<SendStatus>[]) =>
  rs.filter((r) => r.status === "fulfilled" && r.value === "sent").length;

// ============================================================================ emergencies

export interface EmergencyPage {
  facility: Facility;
  pack: CarePack;
  caseRow: Pick<CaseRow, "id" | "number" | "facility_id" | "org_id">;
  kind: EmergencyKind;
  callerPhone?: string | null;
}

/**
 * SPEC §5: page the on-duty charge nurse and the administrator immediately (SMS + voice call, all at once).
 * Memory-care style packs with an elopement protocol page the whole ladder for a missing resident.
 * Pages are sent before they are logged (a database hiccup must never stop a page), and if no page could be
 * delivered the rest of the on-call ladder and the department contacts are tried before giving up loudly.
 */
export async function pageEmergency(
  ctx: Ctx,
  p: EmergencyPage,
): Promise<{ sms: number; calls: number; responders: number; fallback: boolean; push: number }> {
  const { facility, pack, caseRow, kind } = p;
  const elopement = kind === "missing_resident" && pack.emergency_rules.elopement_protocol;
  const responders = elopement
    ? dedupe([...pageResponders(facility, pack), ...ladder(facility), ...departmentResponders(facility, pack, pack.emergency_rules.clinical_department)])
    : pageResponders(facility, pack);
  const label = emergencyLabel(kind);
  const link = consoleUrl(facility, `cases/${caseRow.id}`);
  const police = kind === "violence" ? " Decide now whether to call police." : "";
  const sms = `EVENLINE EMERGENCY — ${facility.name}: ${label}${elopement ? ". MISSING RESIDENT PROTOCOL ACTIVATED" : ""}.${police} ` +
    `Caller: ${p.callerPhone ?? "unknown"}. P1 case #${caseRow.number}. ${link}`;
  const say = `Emergency page from Evenline at ${facility.name}. A caller reported a ${label}` +
    `${elopement ? ". The missing resident protocol is active" : ""}.${police} Case number ${caseRow.number}. Details are in your text messages.`;
  const related = { entity: "cases", id: caseRow.id };
  const blast = (rs: Responder[]) =>
    Promise.all([
      Promise.allSettled(rs.filter((r) => r.phone).map((r) => sendSmsLogged(ctx, { facility, to: r.phone, body: sms, purpose: "emergency_page", related, critical: true }))),
      Promise.allSettled(rs.filter((r) => r.phone).map((r) => placeCallLogged(ctx, { facility, to: r.phone, say, purpose: "emergency_page", related, critical: true }))),
    ]);
  const phones = phoneSet(responders);
  const pushed = pushToMembers(ctx, facility, (m) => LEADERS.has(m.role) || (!!m.phone && phones.has(m.phone)), "p1", {
    title: `EMERGENCY — ${facility.name}`,
    body: `${label}${elopement ? " (missing resident protocol)" : ""}. P1 case #${caseRow.number}. Open Evenline now.`,
    urgent: true,
    data: { kind: "p1", case_id: caseRow.id },
    collapseId: `case-${caseRow.id}`,
  }, "emergency_page", related);
  const [smsRes, callRes] = await blast(responders);
  const out = { sms: count(smsRes), calls: count(callRes), responders: responders.length, fallback: false, push: 0 };
  if (out.sms + out.calls === 0) {
    // Nobody reachable: widen to everyone on the ladder, the clinical department and the transfer line.
    const tried = new Set(responders.map((r) => r.phone));
    const oc = facility.settings.oncall ?? {};
    const wider = dedupe([
      ...ladder(facility),
      oc.administrator,
      oc.charge_nurse,
      ...departmentResponders(facility, pack, pack.emergency_rules.clinical_department),
      oc.transfer_number ? { role: "transfer_line", phone: oc.transfer_number } : null,
    ]).filter((r) => r.phone && !tried.has(r.phone));
    if (wider.length) {
      const [s2, c2] = await blast(wider);
      out.sms += count(s2);
      out.calls += count(c2);
      out.responders += wider.length;
      out.fallback = true;
    }
  }
  out.push = await pushed;
  await caseEvent(ctx, caseRow, "notification", elopement ? "Emergency page sent (elopement protocol)" : "Emergency page sent", {
    ...out,
    kind,
    roles: responders.map((r) => r.role ?? null),
  });
  if (out.sms + out.calls === 0) {
    ctx.log.error("emergency_page_undelivered", { case_id: caseRow.id, responders: out.responders });
    await caseEvent(ctx, caseRow, "escalation", "EMERGENCY PAGE NOT DELIVERED to anyone. Check on-call numbers and call the caller back now.", {
      kind,
      responders: out.responders,
    });
  }
  return out;
}

/**
 * Abuse / neglect / exploitation allegation (CMS F609): page the administrator (and abuse coordinator) and
 * the charge nurse, and record the state-report deadlines on the case. The page carries no caller words.
 */
/**
 * Who an allegation pages (care rules, migration 0004): the administrator / executive director / agency director
 * and the pack's clinical lead (DON, Health & Wellness Director, Clinical Manager, Program Director, hospice
 * Clinical Director), plus the abuse-prevention coordinator, the Administration department contacts and the
 * charge nurse (SMS only, to protect the resident now). Never the Business Office or Billing.
 */
export function allegationResponders(f: Facility, pack: CarePack): {
  administrator: Responder[];
  clinicalLead: Responder[];
  others: Responder[];
  all: Responder[];
  titles: { administrator: string; clinical_lead: string };
} {
  const oc = f.settings.oncall ?? {};
  const leaders = packLeaders(pack);
  const rungs = (oc.ladder ?? []) as Responder[];
  const byRole = (...roles: string[]) => rungs.filter((r) => !!r.role && roles.includes(r.role));
  const contactsOf = (department: string) => {
    const map = f.settings.department_contacts ?? {};
    const key = Object.keys(map).find((k) => k.toLowerCase() === department.toLowerCase());
    return key && !BILLING_DEPARTMENTS.has(key.toLowerCase()) ? (map[key] ?? []) : [];
  };
  const administrator = dedupe(oc.administrator ? [oc.administrator] : byRole("administrator", "executive_director"));
  const named = (oc as Record<string, unknown>)[leaders.clinical_lead_role] as Responder | undefined;
  let clinicalLead = dedupe(
    oc.clinical_lead ? [oc.clinical_lead] : named ? [named] : byRole("clinical_lead", leaders.clinical_lead_role),
  );
  // Last resort: the clinical department's own contacts (better than no clinical lead at all).
  if (!clinicalLead.length) clinicalLead = dedupe(contactsOf(pack.emergency_rules.clinical_department));
  const others = dedupe([oc.abuse_coordinator, ...contactsOf(allegationDepartment(pack)), oc.charge_nurse]);
  // No administrator on file: the whole ladder, so somebody with authority still hears about it.
  const all = dedupe([...administrator, ...clinicalLead, ...others, ...(administrator.length ? [] : ladder(f))]);
  return {
    administrator,
    clinicalLead,
    others,
    all,
    titles: { administrator: leaders.administrator_title, clinical_lead: leaders.clinical_lead_title },
  };
}

export async function pageAllegation(
  ctx: Ctx,
  p: { facility: Facility; pack: CarePack; caseRow: Pick<CaseRow, "id" | "number" | "facility_id" | "org_id">; channel: string },
): Promise<{ sms: number; calls: number; responders: number; push: number; administrator: number; clinical_lead: number }> {
  const { facility, caseRow } = p;
  const oc = facility.settings.oncall ?? {};
  const who = allegationResponders(facility, p.pack);
  const responders = who.all;
  const paged = `${who.titles.administrator} and ${who.titles.clinical_lead}`;
  const now = Date.now();
  const due2h = new Date(now + 2 * 3600_000);
  const due24h = new Date(now + 24 * 3600_000);
  const link = consoleUrl(facility, `cases/${caseRow.id}`);
  const sms = `EVENLINE ALLEGATION — ${facility.name}: a ${p.channel} caller reported possible abuse, neglect, exploitation or mistreatment. ` +
    `P1 grievance case #${caseRow.number} (${allegationDepartment(p.pack)}); paging the ${paged}. ` +
    `Reportable: notify the state agency by ${formatLocal(due2h, facility.timezone)} if serious bodily injury, otherwise by ${formatLocal(due24h, facility.timezone)}. ${link}`;
  const say = `Evenline alert at ${facility.name}. A caller reported possible abuse or neglect. This may need a report to the state within two hours. ` +
    `Case number ${caseRow.number}. Details are in your text messages.`;
  const related = { entity: "cases", id: caseRow.id };
  const phones = phoneSet(responders);
  const pushed = pushToMembers(ctx, facility, (m) => ["owner", "admin", "director"].includes(m.role) || (!!m.phone && phones.has(m.phone)), "p1", {
    title: `Allegation reported — ${facility.name}`,
    body: `Possible abuse or neglect. P1 grievance #${caseRow.number}; may be reportable within 2 hours.`,
    urgent: true,
    data: { kind: "allegation", case_id: caseRow.id },
    collapseId: `case-${caseRow.id}`,
  }, "allegation_page", related);
  const isChargeNurse = (r: Responder) => r.role === "charge_nurse" || (!!oc.charge_nurse?.phone && r.phone === oc.charge_nurse.phone);
  const [smsRes, callRes] = await Promise.all([
    Promise.allSettled(responders.filter((r) => r.phone).map((r) => sendSmsLogged(ctx, { facility, to: r.phone, body: sms, purpose: "allegation_page", related, critical: true }))),
    Promise.allSettled(
      responders.filter((r) => r.phone && !isChargeNurse(r)).map((r) =>
        placeCallLogged(ctx, { facility, to: r.phone, say, purpose: "allegation_page", related, critical: true })
      ),
    ),
    Promise.allSettled(responders.filter((r) => r.email).map((r) =>
      sendEmailLogged(ctx, {
        facility,
        to: r.email,
        toName: r.name,
        subject: `Allegation reported — case #${caseRow.number} (reportable)`,
        text: `${sms}\n\nOpen the case in Evenline for the caller's report. Do not forward this email.`,
        purpose: "allegation_page",
        related,
      })
    )),
  ]);
  const out = {
    sms: count(smsRes),
    calls: count(callRes),
    responders: responders.length,
    push: await pushed,
    administrator: who.administrator.length,
    clinical_lead: who.clinicalLead.length,
  };
  await caseEvent(
    ctx,
    caseRow,
    "grievance",
    `Allegation of abuse, neglect, exploitation or mistreatment reported via the ${p.channel} line. State report due within 2 hours if serious bodily injury ` +
      `(by ${formatLocal(due2h, facility.timezone)}), otherwise within 24 hours (by ${formatLocal(due24h, facility.timezone)}). ` +
      `Protect the resident, start the investigation and document both.`,
    { report_due_2h: due2h.toISOString(), report_due_24h: due24h.toISOString(), regulation: "CMS F609 / 42 CFR 483.12(c)" },
  );
  await caseEvent(ctx, caseRow, "notification", `${paged} paged (allegation)`, out);
  if (out.sms + out.calls === 0) ctx.log.error("allegation_page_undelivered", { case_id: caseRow.id, responders: responders.length });
  if (!who.clinicalLead.length) ctx.log.error("allegation_no_clinical_lead", { case_id: caseRow.id, facility_id: facility.id });
  return out;
}

// ============================================================================ cases

/** New-case alert to the owning department (SMS for P1/P2, email always when available). */
export async function notifyDepartment(ctx: Ctx, f: Facility, pack: CarePack, c: CaseRow): Promise<number> {
  const rs = departmentResponders(f, pack, c.department);
  const link = consoleUrl(f, `cases/${c.id}`);
  const due = formatLocal(new Date(c.sla_due_at), f.timezone);
  const line = `${f.name}: new ${c.priority} case #${c.number} for ${c.department} (${c.category.replace(/_/g, " ")}). Due ${due}. ${link}`;
  const related = { entity: "cases", id: c.id };
  const urgent = c.priority === "P1" || c.priority === "P2";
  const dep = c.department.toLowerCase();
  const pushed = urgent || withinBusinessHours(f)
    ? pushToMembers(ctx, f, (m) => (m.departments ?? []).some((d) => d.toLowerCase() === dep), c.priority === "P1" ? "p1" : "new_cases", {
      title: `New ${c.priority} case — ${c.department}`,
      body: `${f.name}: case #${c.number} (${c.category.replace(/_/g, " ")}). Due ${due}.`,
      urgent,
      data: { kind: "case", case_id: c.id },
      collapseId: `case-${c.id}`,
    }, "case_alert", related)
    : Promise.resolve(0);
  const res = await Promise.allSettled([
    ...rs.filter((r) => urgent && r.phone).map((r) => sendSmsLogged(ctx, { facility: f, to: r.phone, body: line, purpose: "case_alert", related })),
    ...rs.filter((r) => r.email).map((r) =>
      sendEmailLogged(ctx, {
        facility: f,
        to: r.email,
        toName: r.name,
        subject: `[${c.priority}] Case #${c.number} — ${c.department}`,
        text: `${line}\n\nOpen the case in Evenline to see the details.`,
        purpose: "case_alert",
        related,
      })
    ),
    // No email on file and not urgent: fall back to SMS so the department still hears about it.
    ...rs.filter((r) => !urgent && !r.email && r.phone).map((r) =>
      sendSmsLogged(ctx, { facility: f, to: r.phone, body: line, purpose: "case_alert", related })
    ),
  ]);
  const sent = count(res);
  await caseEvent(ctx, c, "notification", `Alerted ${c.department}`, { sent, recipients: rs.length, push: await pushed });
  return sent;
}

export const DEFAULT_ESCALATION_MINUTES: Record<Priority, number> = { P1: 5, P2: 15, P3: 60, P4: 240 };

/** Extra re-pages of the top rung for P1/P2 once the ladder is exhausted (P1: 12 × 5 min = 1 h). */
export const MAX_REPAGES = 12;

/**
 * Next ladder level for an overdue case, or null if it is not time yet.
 * Level 1 fires at breach; each further level after escalation_minutes[priority].
 */
export function nextEscalationLevel(
  f: Facility,
  c: Pick<CaseRow, "priority" | "escalation_level" | "last_escalated_at">,
  now: Date,
): number | null {
  const rungs = Math.max(1, ladder(f).length);
  const step = f.settings.oncall?.escalation_minutes?.[c.priority] ?? DEFAULT_ESCALATION_MINUTES[c.priority];
  if (c.escalation_level === 0) return 1;
  const last = c.last_escalated_at ? Date.parse(c.last_escalated_at) : 0;
  if (now.getTime() - last < step * 60_000) return null;
  const urgent = c.priority === "P1" || c.priority === "P2";
  const max = urgent ? rungs + MAX_REPAGES : rungs;
  return c.escalation_level < max ? c.escalation_level + 1 : null;
}

/**
 * When the sweeper should look at a case again after it reached `level` (null once the ladder, including
 * the P1/P2 re-pages, is used up: the case then drops out of the sweeper's window).
 */
export function nextEscalationAt(f: Facility, c: Pick<CaseRow, "priority">, level: number, from: Date): string | null {
  const rungs = Math.max(1, ladder(f).length);
  const urgent = c.priority === "P1" || c.priority === "P2";
  if (level >= (urgent ? rungs + MAX_REPAGES : rungs)) return null;
  const step = f.settings.oncall?.escalation_minutes?.[c.priority] ?? DEFAULT_ESCALATION_MINUTES[c.priority];
  return new Date(from.getTime() + step * 60_000).toISOString();
}

/** Valid manual escalation level, or an error code. Levels only go up and stay within the ladder (+ re-pages for P1/P2). */
export function manualEscalationLevel(
  requested: unknown,
  current: number,
  rungs: number,
  priority: string,
): { level: number } | { error: "level_not_higher" | "level_out_of_range" } {
  const max = Math.max(1, rungs) + (priority === "P1" || priority === "P2" ? MAX_REPAGES : 0);
  const level = requested === undefined || requested === null || requested === "" ? current + 1 : Number(requested);
  if (!Number.isInteger(level) || level < 1 || level > max) return { error: "level_out_of_range" };
  if (level <= current) return { error: "level_not_higher" };
  return { level };
}

/** One step up the on-call ladder for an overdue case. Level 1 = first rung. */
export async function escalateCase(ctx: Ctx, f: Facility, c: CaseRow, level: number): Promise<number> {
  const rungs = ladder(f);
  if (!rungs.length) {
    ctx.log.error("no_oncall_ladder", { facility_id: f.id });
    return 0;
  }
  const rung = rungs[Math.min(level, rungs.length) - 1];
  const link = consoleUrl(f, `cases/${c.id}`);
  const overdue = Math.max(0, Math.round((Date.now() - Date.parse(c.sla_due_at)) / 60000));
  const line = `ESCALATION L${level} — ${f.name}: ${c.priority} case #${c.number} (${c.department}) is ${overdue} min past its SLA ` +
    `(due ${formatLocal(new Date(c.sla_due_at), f.timezone)}), status ${c.status.replace("_", " ")}. ${link}`;
  const related = { entity: "cases", id: c.id };
  const jobs: Promise<SendStatus>[] = [];
  // P3/P4 are not worth waking anyone for: outside business hours they escalate by email only.
  const quiet = (c.priority === "P3" || c.priority === "P4") && !withinBusinessHours(f);
  if (rung.phone && !quiet) jobs.push(sendSmsLogged(ctx, { facility: f, to: rung.phone, body: line, purpose: "escalation", related }));
  if (rung.email) {
    jobs.push(sendEmailLogged(ctx, {
      facility: f,
      to: rung.email,
      toName: rung.name,
      subject: `Escalation L${level}: case #${c.number} overdue (${c.priority})`,
      text: line,
      purpose: "escalation",
      related,
    }));
  }
  if (!quiet && rung.phone) {
    jobs.push(pushToMembers(ctx, f, (m) => m.phone === rung.phone, c.priority === "P1" ? "p1" : "sla_breaches", {
      title: `Escalation L${level} — ${c.priority} case #${c.number}`,
      body: `${f.name}: ${c.department} case is ${overdue} min past its SLA.`,
      urgent: c.priority === "P1" || c.priority === "P2",
      data: { kind: "escalation", case_id: c.id, level: String(level) },
      collapseId: `case-${c.id}`,
    }, "escalation", related).then((n) => (n > 0 ? "sent" : "failed") as SendStatus));
  }
  if (c.priority === "P1" && rung.phone) {
    jobs.push(placeCallLogged(ctx, {
      facility: f,
      to: rung.phone,
      say: `Evenline escalation at ${f.name}. Priority one case number ${c.number} is past due. Details are in your text messages.`,
      purpose: "escalation",
      related,
    }));
  }
  const sent = count(await Promise.allSettled(jobs));
  await caseEvent(ctx, c, "escalation", `Escalated to level ${level} (${rung.role ?? rung.name ?? "on-call"})${quiet ? " by email (after hours)" : ""}`, {
    level,
    role: rung.role ?? null,
    overdue_minutes: overdue,
    sent,
    after_hours_email_only: quiet,
  });
  return sent;
}

/** Business hours when configured; a facility without business_hours is treated as 08:00–20:00 local. */
export function withinBusinessHours(f: Facility, now = new Date()): boolean {
  const h = f.settings.business_hours;
  return h && Object.keys(h).length ? isOpen(now, f.timezone, h) : !isQuietHours(now, f.timezone, QUIET_END);
}

/** SMS conversation that needs a person: tell on-call staff (no message content in the alert). */
export async function notifyHandoff(ctx: Ctx, f: Facility, conv: Pick<Conversation, "id"> & { channel?: string }, reason: string): Promise<number> {
  const oc = f.settings.oncall ?? {};
  const to = oc.transfer_number ?? oc.charge_nurse?.phone;
  const kind = conv.channel === "chat" ? "website chat" : conv.channel === "app" ? "family app" : "text";
  const body = `Evenline — ${f.name}: a ${kind} conversation needs a team member (${reason.replace(/_/g, " ")}). ` +
    `Reply from the console: ${consoleUrl(f, `line/${conv.id}`)}`;
  const st = await sendSmsLogged(ctx, { facility: f, to, body, purpose: "handoff", related: { entity: "conversations", id: conv.id } });
  return st === "sent" ? 1 : 0;
}

/** New lead from the line: alert the admissions/sales department. */
export async function notifyLead(ctx: Ctx, f: Facility, pack: CarePack, leadId: string, department: string, tour?: string) {
  const rs = departmentResponders(f, pack, department);
  const body = `${f.name}: new ${pack.vocabulary.admission} inquiry from the line${tour ? `, tour booked for ${tour}` : ""}. ` +
    `Call back fast — speed to lead matters. ${consoleUrl(f, `admissions/${leadId}`)}`;
  const related = { entity: "leads", id: leadId };
  await Promise.allSettled([
    ...rs.filter((r) => r.phone).map((r) => sendSmsLogged(ctx, { facility: f, to: r.phone, body, purpose: "lead_alert", related })),
    ...rs.filter((r) => r.email).map((r) =>
      sendEmailLogged(ctx, { facility: f, to: r.email, toName: r.name, subject: `New inquiry — ${f.name}`, text: body, purpose: "lead_alert", related })
    ),
  ]);
}

// ============================================================================ call-offs

function replacementList(f: Facility, role: string): string[] | null {
  const lists = f.settings.staffing?.replacement_lists ?? {};
  const key = Object.keys(lists).find((k) => k.toLowerCase() === role.toLowerCase());
  return key ? lists[key] : null;
}

export async function alertScheduler(ctx: Ctx, f: Facility, co: CallOff, text: string) {
  const s = f.settings.staffing?.scheduler ?? f.settings.oncall?.administrator;
  const related = { entity: "call_offs", id: co.id };
  const body = `${f.name} staffing: ${text} ${consoleUrl(f, `staffing/${co.id}`)}`;
  await Promise.allSettled([
    s?.phone ? sendSmsLogged(ctx, { facility: f, to: s.phone, body, purpose: "scheduler_alert", related }) : Promise.resolve("failed" as SendStatus),
    s?.email
      ? sendEmailLogged(ctx, { facility: f, to: s.email, toName: s.name, subject: `Staffing: ${text.slice(0, 80)}`, text: body, purpose: "scheduler_alert", related })
      : Promise.resolve("failed" as SendStatus),
  ]);
}

// ============================================================================ passcode security

/**
 * verify_contact_passcode returned 'locked_out': the third lockout within 24 hours, so the passcode now needs a
 * manager reset. Tells the administrator (SMS + email) and managers (push). No name or PHI in the text.
 */
export async function alertPasscodeLock(ctx: Ctx, f: Facility, contactId: string, channel: string): Promise<void> {
  const admin = f.settings.oncall?.administrator;
  const related = { entity: "contacts", id: contactId };
  const text = `Evenline security — ${f.name}: a family passcode was locked after repeated wrong attempts by ${channel}. ` +
    `It stays locked until an owner, admin or director resets it. If the family did not make these attempts, ` +
    `someone may be trying to impersonate them. ${consoleUrl(f, `contacts/${contactId}`)}`;
  await Promise.allSettled([
    admin?.phone ? sendSmsLogged(ctx, { facility: f, to: admin.phone, body: text, purpose: "security_alert", related }) : Promise.resolve("failed"),
    admin?.email
      ? sendEmailLogged(ctx, { facility: f, to: admin.email, toName: admin.name, subject: `Security: family passcode locked at ${f.name}`, text, purpose: "security_alert", related })
      : Promise.resolve("failed"),
    pushToMembers(ctx, f, (m) => ["owner", "admin", "director"].includes(m.role), "sla_breaches", {
      title: `Passcode locked — ${f.name}`,
      body: "Repeated wrong passcode attempts. A manager must reset it.",
      data: { kind: "passcode_locked", contact_id: contactId },
    }, "security_alert", related),
  ]);
}

/**
 * A team member changed a family passcode (contacts.passcode_notice_pending): tell the contact once, by SMS
 * (consent, opt-out and the recipient's quiet hours apply), else by email. "deferred" = retry next sweep.
 */
export async function sendPasscodeNotice(ctx: Ctx, f: Facility, contact: Contact): Promise<"sent" | "deferred" | "none"> {
  const canSms = !!contact.phone && !!contact.consent_sms && !contact.sms_opted_out_at;
  const canEmail = !!contact.email && !!contact.consent_email;
  if (canSms && recipientQuiet(f, contact)) return "deferred";
  const claimed = must(
    await ctx.db.from("contacts").update({ passcode_notice_pending: false }).eq("id", contact.id).eq("passcode_notice_pending", true).select("id"),
    "claim passcode notice",
  ) as unknown[];
  if (!claimed.length || (!canSms && !canEmail)) return "none";
  const es = contact.language.startsWith("es");
  const call = f.phone ? (es ? ` al ${f.phone}` : ` at ${f.phone}`) : "";
  const body = es
    ? `${f.name}: nuestro equipo cambió el código de acceso de su cuenta familiar. Si usted no lo pidió, llámenos${call}.`
    : `${f.name}: our team changed the passcode on your family account. If you did not ask for this, please call us${call}.`;
  const related = { entity: "contacts", id: contact.id };
  if (canSms) {
    await sendSmsLogged(ctx, { facility: f, to: contact.phone, body, contact, purpose: "security_alert", requireConsent: true, related });
  } else {
    await sendEmailLogged(ctx, {
      facility: f,
      to: contact.email,
      toName: contact.name,
      contact,
      purpose: "security_alert",
      related,
      subject: es ? `Su código de acceso de ${f.name} cambió` : `Your ${f.name} passcode was changed`,
      text: body,
    });
  }
  return "sent";
}

export function shiftLabel(co: Pick<CallOff, "role" | "shift" | "shift_date">, lang = "en"): string {
  const date = formatLocalDate(co.shift_date, lang);
  if (lang.startsWith("es")) {
    const s = { day: "de día", evening: "de tarde", night: "de noche", other: "" }[co.shift];
    return `turno ${s} de ${co.role} el ${date}`.replace(/\s+/g, " ");
  }
  return `${co.role} ${co.shift === "other" ? "" : co.shift + " "}shift on ${date}`;
}

/**
 * Builds the ranked offer list for a new call-off (facility replacement list for the role, else staff
 * contacts with that role) and sends the first wave. Idempotent: re-running does not duplicate offers.
 */
export async function startCallOffOffers(ctx: Ctx, f: Facility, callOffId: string): Promise<{ offers: number }> {
  const co = must(await ctx.db.from("call_offs").select(CALL_OFF_COLS).eq("id", callOffId).single(), "load call-off") as CallOff;
  if (co.status !== "open" && co.status !== "offered") return { offers: 0 };
  if (!co.confirmed_at) return { offers: 0 }; // waiting for the staff member to confirm by SMS (caller ID can be spoofed)

  let ids = replacementList(f, co.role);
  if (!ids) {
    const r = await ctx.db
      .from("contacts")
      .select("id")
      .eq("facility_id", f.id)
      .eq("kind", "staff")
      .ilike("staff_role", co.role)
      .order("name")
      .limit(25);
    ids = (must(r, "staff by role") as { id: string }[]).map((x) => x.id);
  }
  ids = ids.filter((id) => id !== co.staff_contact_id);
  const eligible = ids.length
    ? (must(
      await ctx.db.from("contacts").select("id, phone, consent_sms, sms_opted_out_at").eq("facility_id", f.id).in("id", ids),
      "replacement contacts",
    ) as Pick<Contact, "id" | "phone" | "consent_sms" | "sms_opted_out_at">[])
      .filter((c) => c.phone && c.consent_sms && !c.sms_opted_out_at)
    : [];
  const ordered = ids.filter((id) => eligible.some((c) => c.id === id));
  if (ordered.length) {
    const { error } = await ctx.db.from("call_off_offers").upsert(
      ordered.map((contact_id, i) => ({ facility_id: f.id, call_off_id: co.id, contact_id, rank: i + 1 })),
      { onConflict: "call_off_id,contact_id", ignoreDuplicates: true },
    );
    if (error) throw new Error(`offers insert: ${error.message}`);
  }
  await audit(ctx.db, ctx.actor, {
    org_id: f.org_id,
    facility_id: f.id,
    action: "call_off_offers_built",
    entity: "call_offs",
    entity_id: co.id,
    detail: { offers: ordered.length },
  }, ctx.log);
  await advanceCallOff(ctx, f, co);
  return { offers: ordered.length };
}

/** Sends the next wave of offers, or marks the shift uncovered and alerts the scheduler when the list is exhausted. */
export async function advanceCallOff(ctx: Ctx, f: Facility, co: CallOff): Promise<"sent" | "uncovered" | "noop"> {
  if (co.status === "covered" || co.status === "uncovered") return "noop";
  const waveSize = Math.max(1, Math.min(10, f.settings.staffing?.wave_size ?? 3));
  const waveMinutes = Math.max(2, Math.min(120, f.settings.staffing?.wave_minutes ?? 10));
  const pending = must(
    await ctx.db
      .from("call_off_offers")
      .select("id, contact_id, rank")
      .eq("call_off_id", co.id)
      .eq("status", "pending")
      .order("rank")
      .limit(waveSize),
    "pending offers",
  ) as { id: string; contact_id: string; rank: number }[];

  if (!pending.length) {
    const claimed = must(
      await ctx.db
        .from("call_offs")
        .update({ status: "uncovered", next_wave_at: null, scheduler_notified_at: new Date().toISOString() })
        .eq("id", co.id)
        .in("status", ["open", "offered"])
        .select("id"),
      "mark uncovered",
    ) as { id: string }[];
    if (claimed.length) {
      await alertScheduler(ctx, f, co, `UNCOVERED — no one has accepted the ${shiftLabel(co)}. Replacement list exhausted.`);
    }
    return "uncovered";
  }

  // Claim the wave first: the sweeper and a NO reply can both call this, and only one may send wave N+1.
  const wave = co.offer_wave + 1;
  const wonWave = must(
    await ctx.db
      .from("call_offs")
      .update({ status: "offered", offer_wave: wave, next_wave_at: new Date(Date.now() + waveMinutes * 60000).toISOString() })
      .eq("id", co.id)
      .eq("offer_wave", co.offer_wave)
      .in("status", ["open", "offered"])
      .select("id"),
    "claim wave",
  ) as unknown[];
  if (!wonWave.length) return "noop";
  // Then claim each offer (pending -> sent) so no offer can be texted twice.
  const claimed = must(
    await ctx.db
      .from("call_off_offers")
      .update({ status: "sent", wave, sent_at: new Date().toISOString() })
      .in("id", pending.map((p) => p.id))
      .eq("status", "pending")
      .select("id, contact_id"),
    "claim offers",
  ) as { id: string; contact_id: string }[];
  if (!claimed.length) return "noop";

  const contacts = must(
    await ctx.db.from("contacts").select(CONTACT_COLS).in("id", claimed.map((p) => p.contact_id)),
    "offer contacts",
  ) as Contact[];
  await Promise.allSettled(claimed.map(async (p) => {
    const c = contacts.find((x) => x.id === p.contact_id);
    const es = (c?.language ?? "en").startsWith("es");
    const body = es
      ? `${f.name}: hay un ${shiftLabel(co, "es")} disponible. Responda SI para tomarlo o NO para pasar. El primer SI se lo queda.`
      : `${f.name}: open ${shiftLabel(co)}. Reply YES to take it or NO to pass. First YES gets the shift.`;
    const st = c
      ? await sendSmsLogged(ctx, { facility: f, to: c.phone, body, contact: c, purpose: "call_off_offer", requireConsent: true, related: { entity: "call_offs", id: co.id } })
      : "failed";
    if (st !== "sent") await ctx.db.from("call_off_offers").update({ status: "failed" }).eq("id", p.id).eq("status", "sent");
  }));
  return "sent";
}

/**
 * An AI-logged call-off is held until the staff member confirms it from the phone on file (caller ID can be
 * spoofed; a text reply proves the person holds that phone). Returns the SMS status.
 */
export async function requestCallOffConfirmation(ctx: Ctx, f: Facility, co: CallOff, staff: Contact): Promise<SendStatus> {
  const es = (staff.language ?? "en").startsWith("es");
  const body = es
    ? `${f.name}: recibimos una ausencia para su ${shiftLabel(co, "es")}. Responda SI para confirmar y buscaremos reemplazo, o NO si usted no la pidió.`
    : `${f.name}: we received a call-off for your ${shiftLabel(co)}. Reply YES to confirm and we'll find coverage, or NO if this wasn't you.`;
  return await sendSmsLogged(ctx, { facility: f, to: staff.phone, body, purpose: "call_off_confirm", related: { entity: "call_offs", id: co.id } });
}

/**
 * YES/NO from a staff member who has an unconfirmed call-off: YES confirms it and starts the replacement
 * offers; NO cancels it and tells the scheduler (possible spoofed call). Returns null when nothing is pending.
 */
export async function confirmCallOff(ctx: Ctx, f: Facility, contact: Contact, reply: "yes" | "no"): Promise<string | null> {
  const pending = must(
    await ctx.db
      .from("call_offs")
      .select(CALL_OFF_COLS)
      .eq("facility_id", f.id)
      .eq("staff_contact_id", contact.id)
      .is("confirmed_at", null)
      .in("status", ["open"])
      .order("received_at", { ascending: false })
      .limit(1),
    "unconfirmed call-off",
  ) as CallOff[];
  const co = pending[0];
  if (!co) return null;
  const es = (contact.language ?? "en").startsWith("es");
  if (reply === "yes") {
    const ok = must(
      await ctx.db.from("call_offs").update({ confirmed_at: new Date().toISOString() }).eq("id", co.id).is("confirmed_at", null).select("id"),
      "confirm call-off",
    ) as unknown[];
    if (ok.length) {
      await audit(ctx.db, ctx.actor, { org_id: f.org_id, facility_id: f.id, action: "call_off_confirmed", entity: "call_offs", entity_id: co.id }, ctx.log);
      await startCallOffOffers(ctx, f, co.id);
    }
    return es ? "Gracias, confirmado. Ya estamos buscando reemplazo." : "Thanks, confirmed. We're finding coverage now.";
  }
  const cancelled = must(
    await ctx.db.from("call_offs").update({ status: "uncovered", next_wave_at: null, scheduler_notified_at: new Date().toISOString() })
      .eq("id", co.id).is("confirmed_at", null).select("id"),
    "reject call-off",
  ) as unknown[];
  if (cancelled.length) {
    await audit(ctx.db, ctx.actor, { org_id: f.org_id, facility_id: f.id, action: "call_off_disputed", entity: "call_offs", entity_id: co.id }, ctx.log);
    await alertScheduler(ctx, f, co, `DISPUTED — ${contact.name ?? "a staff member"} says they did not call off the ${shiftLabel(co)}. Check who called; no replacement texts were sent.`);
  }
  return es ? "Entendido. Avisamos al encargado de horarios; su turno sigue en pie." : "Understood. We've told the scheduler; your shift stands.";
}

/**
 * A staff member texted YES/NO. Returns the SMS reply, or null when they have no live offer (the message
 * then goes to the concierge as usual). "First YES wins" is enforced by a conditional UPDATE.
 */
export async function handleOfferReply(ctx: Ctx, f: Facility, contact: Contact, reply: "yes" | "no"): Promise<string | null> {
  const offers = must(
    await ctx.db
      .from("call_off_offers")
      .select("id, call_off_id, wave, sent_at")
      .eq("facility_id", f.id)
      .eq("contact_id", contact.id)
      .eq("status", "sent")
      .order("sent_at", { ascending: false })
      .limit(5),
    "live offers",
  ) as { id: string; call_off_id: string; wave: number | null }[];
  if (!offers.length) return null;
  const cos = must(
    await ctx.db.from("call_offs").select(CALL_OFF_COLS).in("id", offers.map((o) => o.call_off_id)).neq("status", "covered"),
    "offer call-offs",
  ) as CallOff[];
  const offer = offers.find((o) => cos.some((c) => c.id === o.call_off_id));
  const es = contact.language.startsWith("es");
  if (!offer) {
    await ctx.db.from("call_off_offers").update({ status: "expired", responded_at: new Date().toISOString() }).in("id", offers.map((o) => o.id));
    return es ? "Gracias por responder: ese turno ya está cubierto." : "Thanks for replying — that shift has already been filled.";
  }
  const co = cos.find((c) => c.id === offer.call_off_id)!;
  const now = new Date().toISOString();

  if (reply === "no") {
    await ctx.db.from("call_off_offers").update({ status: "declined", responded_at: now }).eq("id", offer.id);
    // Whole current wave declined? Don't wait for the timer.
    const open = must(
      await ctx.db.from("call_off_offers").select("id").eq("call_off_id", co.id).eq("status", "sent").eq("wave", co.offer_wave),
      "wave status",
    ) as unknown[];
    if (!open.length) await advanceCallOff(ctx, f, co);
    return es ? "Entendido, gracias por avisar." : "No problem — thanks for letting us know.";
  }

  const won = must(
    await ctx.db
      .from("call_offs")
      .update({ status: "covered", covered_by: contact.id, covered_at: now, next_wave_at: null })
      .eq("id", co.id)
      .in("status", ["open", "offered", "uncovered"])
      .select("id"),
    "claim shift",
  ) as { id: string }[];
  if (!won.length) {
    await ctx.db.from("call_off_offers").update({ status: "expired", responded_at: now }).eq("id", offer.id);
    return es ? "Gracias por responder: ese turno ya está cubierto." : "Thanks for replying — that shift has already been filled.";
  }
  await ctx.db.from("call_off_offers").update({ status: "accepted", responded_at: now }).eq("id", offer.id);
  const others = must(
    await ctx.db
      .from("call_off_offers")
      .update({ status: "cancelled" })
      .eq("call_off_id", co.id)
      .in("status", ["pending", "sent"])
      .select("contact_id, sent_at"),
    "cancel other offers",
  ) as { contact_id: string; sent_at: string | null }[];
  const notify = others.filter((o) => o.sent_at).map((o) => o.contact_id);
  if (notify.length) {
    const cs = must(await ctx.db.from("contacts").select(CONTACT_COLS).in("id", notify), "notify contacts") as Contact[];
    await Promise.allSettled(cs.map((c) =>
      sendSmsLogged(ctx, {
        facility: f,
        to: c.phone,
        contact: c,
        purpose: "call_off_update",
        requireConsent: true,
        body: c.language.startsWith("es")
          ? `${f.name}: el ${shiftLabel(co, "es")} ya fue cubierto. ¡Gracias!`
          : `${f.name}: the ${shiftLabel(co)} has been filled. Thank you!`,
        related: { entity: "call_offs", id: co.id },
      })
    ));
  }
  await alertScheduler(ctx, f, co, `COVERED — ${contact.name ?? "a team member"} accepted the ${shiftLabel(co)}.`);
  await audit(ctx.db, ctx.actor, {
    org_id: f.org_id,
    facility_id: f.id,
    action: "call_off_covered",
    entity: "call_offs",
    entity_id: co.id,
    detail: { covered_by: contact.id, wave: offer.wave },
  }, ctx.log);
  return es
    ? `¡Confirmado! El ${shiftLabel(co, "es")} en ${f.name} es suyo. Gracias.`
    : `You're confirmed for the ${shiftLabel(co)} at ${f.name}. Thank you!`;
}

// ============================================================================ reputation

export type ReputationResult = "review_sent" | "recovery" | "deferred" | "skipped" | "excluded";

/**
 * After a resolved case is rated:
 *   excluded case (grievance, allegation, any P1, crisis / self-harm, death or end-of-life, flagged sensitive;
 *     see care-rules.ts) -> nothing goes to the family. The database refuses those ratings and review requests
 *     too (migration 0004); this check keeps the engine from even trying.
 *   every other rating -> one neutral review request (consent + recipient quiet hours; FTC/Google: honest
 *     reviews, no incentives, no gating). The score never decides who is asked: reputation.ask_all cannot be
 *     false and min_rating is ignored. No review_url means no review requests at all.
 *   rating <= LOW_RATING_MAX -> also a service-recovery alert to the administrator.
 * When nothing is left to do, reputation_processed_at is set so the sweeper never selects the case again.
 */
export async function reputationFollowUp(
  ctx: Ctx,
  f: Facility,
  c: CaseRow,
): Promise<ReputationResult> {
  if (!["resolved", "closed"].includes(c.status) || c.satisfaction == null) return "skipped";
  const rep = f.settings.reputation ?? {};
  let result: ReputationResult = "skipped";
  const processed = async (): Promise<boolean> => {
    const r = await ctx.db.from("cases").update({ reputation_processed_at: new Date().toISOString() }).eq("id", c.id).is("reputation_processed_at", null)
      .select("id");
    return !!(r.data as unknown[] | null)?.length;
  };

  const blocked = feedbackBlockReason(c);
  if (blocked) {
    if (await processed()) {
      await audit(ctx.db, ctx.actor, {
        org_id: f.org_id,
        facility_id: f.id,
        action: "review_request_blocked",
        entity: "cases",
        entity_id: c.id,
        detail: { reason: blocked },
      }, ctx.log);
    }
    return "excluded";
  }

  if (c.satisfaction <= LOW_RATING_MAX && !c.recovery_alerted_at) {
    const claimed = must(
      await ctx.db.from("cases").update({ recovery_alerted_at: new Date().toISOString() }).eq("id", c.id).is("recovery_alerted_at", null).select("id"),
      "claim recovery",
    ) as unknown[];
    if (claimed.length) {
      const admin = f.settings.oncall?.administrator;
      const text = `${f.name}: case #${c.number} (${c.department}) was rated ${c.satisfaction}/5 by the family. ` +
        `Please reach out personally today. ${consoleUrl(f, `cases/${c.id}`)}`;
      const related = { entity: "cases", id: c.id };
      await Promise.allSettled([
        admin?.phone ? sendSmsLogged(ctx, { facility: f, to: admin.phone, body: text, purpose: "service_recovery", related }) : Promise.resolve("failed"),
        admin?.email
          ? sendEmailLogged(ctx, { facility: f, to: admin.email, toName: admin.name, subject: `Service recovery: case #${c.number} rated ${c.satisfaction}/5`, text, purpose: "service_recovery", related })
          : Promise.resolve("failed"),
      ]);
      result = "recovery";
    }
  }

  // No gating: every family that rated gets the same request, whatever the score.
  if (c.review_requested_at || !rep.review_url || !c.contact_id) {
    await processed();
    return result;
  }
  const contact = must(await ctx.db.from("contacts").select(CONTACT_COLS).eq("id", c.contact_id).maybeSingle(), "review contact") as Contact | null;
  const canSms = !!contact?.phone && !!contact?.consent_sms && !contact?.sms_opted_out_at;
  const canEmail = !!contact?.email && !!contact?.consent_email;
  if (!contact || (!canSms && !canEmail)) {
    await processed();
    return result;
  }
  if (canSms && recipientQuiet(f, contact)) return result === "skipped" ? "deferred" : result; // retried by the sweeper

  // Claim before sending so the sweeper and the notify endpoint can never both send.
  const claimed = must(
    await ctx.db.from("cases").update({ review_requested_at: new Date().toISOString() }).eq("id", c.id).is("review_requested_at", null).select("id"),
    "claim review request",
  ) as unknown[];
  if (!claimed.length) return result;

  const first = (contact.name ?? "").split(/\s+/)[0];
  const es = contact.language.startsWith("es");
  const related = { entity: "cases", id: c.id };
  if (canSms) {
    const body = es
      ? `Gracias por su opinión${first ? `, ${first}` : ""}. Si tiene un minuto, ¿podría dejar una reseña honesta de ${f.name}? ${rep.review_url} Responda STOP para no recibir más mensajes.`
      : `Thank you for your feedback${first ? `, ${first}` : ""}. If you have a minute, would you share an honest review of ${f.name}? ${rep.review_url} Reply STOP to opt out.`;
    await sendSmsLogged(ctx, { facility: f, to: contact.phone, body, contact, purpose: "review_request", requireConsent: true, respectQuietHours: true, related });
  } else {
    await sendEmailLogged(ctx, {
      facility: f,
      to: contact.email,
      toName: contact.name,
      contact,
      marketing: true,
      purpose: "review_request",
      related,
      subject: es ? `¿Nos ayuda con una reseña de ${f.name}?` : `Would you review ${f.name}?`,
      text: es
        ? `Gracias por su opinión${first ? `, ${first}` : ""}.\n\nSi tiene un minuto, nos ayudaría mucho una reseña honesta de ${f.name}:\n${rep.review_url}`
        : `Thank you for your feedback${first ? `, ${first}` : ""}.\n\nIf you have a minute, an honest review of ${f.name} helps other families:\n${rep.review_url}`,
    });
  }
  await processed();
  await audit(ctx.db, ctx.actor, {
    org_id: f.org_id,
    facility_id: f.id,
    action: "review_requested",
    entity: "cases",
    entity_id: c.id,
    detail: { channel: canSms ? "sms" : "email", rating: c.satisfaction, ask_all: true },
  }, ctx.log);
  return "review_sent";
}

/** At most `per` rows per facility, keeping the query's priority order. */
export function fairShare<T extends { facility_id: string }>(rows: T[], per: number): T[] {
  const n = new Map<string, number>();
  return rows.filter((r) => {
    const k = (n.get(r.facility_id) ?? 0) + 1;
    n.set(r.facility_id, k);
    return k <= per;
  });
}

/** Loads facility + pack together (used by notify and the sweeper). */
export async function facilityWithPack(db: Db, facilityId: string): Promise<{ facility: Facility; pack: CarePack } | null> {
  const r = await db.from("facilities").select("id, org_id, name, care_type, timezone, phone, address, settings, active").eq("id", facilityId).maybeSingle();
  const facility = must(r, "load facility") as Facility | null;
  if (!facility) return null;
  return { facility, pack: await loadCarePack(db, facility.care_type) };
}

