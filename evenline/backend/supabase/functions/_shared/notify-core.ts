// Outbound engine shared by line-inbound, notify and sla-sweeper:
//   - every SMS / call / email is written to outbound_messages (who, why, status) before it is sent,
//   - consent, STOP and TCPA quiet hours are enforced here, in one place,
//   - emergency pages, case escalations, department alerts, call-off fill offers and review requests.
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
import { formatLocal, formatLocalDate, isQuietHours } from "./time.ts";
import { type EmergencyKind, emergencyLabel } from "./safety.ts";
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
  contact?: Pick<Contact, "id" | "consent_sms" | "sms_opted_out_at"> | null;
  related?: Related;
  /** Non-operational messages (review requests) need recorded prior consent. */
  requireConsent?: boolean;
  /** Non-urgent messages wait for 8:00–21:00 facility-local time (TCPA). */
  respectQuietHours?: boolean;
}

export async function sendSmsLogged(ctx: Ctx, o: SmsOpts): Promise<SendStatus> {
  if (!o.to) return "failed";
  if (o.respectQuietHours && isQuietHours(new Date(), o.facility.timezone)) return "deferred";
  let blocked: string | null = null;
  if (o.contact?.sms_opted_out_at) blocked = "opted_out";
  else if (o.requireConsent && !o.contact?.consent_sms) blocked = "no_consent";
  else if (!o.facility.phone && !optEnv("TWILIO_MESSAGING_SERVICE_SID")) blocked = "no_from_number";

  const ins = await ctx.db
    .from("outbound_messages")
    .insert({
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
    })
    .select("id")
    .single();
  const rowId = must(ins, "outbound insert").id as string;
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
    await ctx.db.from("outbound_messages").update({ status: "sent", provider_id: r.sid }).eq("id", rowId);
    return "sent";
  } catch (e) {
    const err = e instanceof Error ? e.message : String(e);
    await ctx.db.from("outbound_messages").update({ status: "failed", error: err.slice(0, 300) }).eq("id", rowId);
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
}

/** Outbound voice page: reads `say` twice. Used for P1 pages so a sleeping phone actually rings. */
export async function placeCallLogged(ctx: Ctx, o: CallOpts): Promise<SendStatus> {
  if (!o.to) return "failed";
  const from = o.facility.phone ?? optEnv("TWILIO_PAGER_FROM");
  const ins = await ctx.db
    .from("outbound_messages")
    .insert({
      facility_id: o.facility.id,
      channel: "voice",
      to_address: o.to,
      purpose: o.purpose,
      related_entity: o.related?.entity ?? null,
      related_id: o.related?.id ?? null,
      body: o.say,
      status: from ? "queued" : "blocked",
      error: from ? null : "no_from_number",
    })
    .select("id")
    .single();
  const rowId = must(ins, "outbound insert").id as string;
  if (!from) return "blocked";
  const v = { voice: "Polly.Joanna-Neural", language: "en-US" };
  const doc = twiml(el("Say", v, o.say), el("Pause", { length: 1 }), el("Say", v, o.say));
  try {
    const r = await placeCall({ to: o.to, from, twiml: doc });
    await ctx.db.from("outbound_messages").update({ status: "sent", provider_id: r.sid }).eq("id", rowId);
    return "sent";
  } catch (e) {
    const err = e instanceof Error ? e.message : String(e);
    await ctx.db.from("outbound_messages").update({ status: "failed", error: err.slice(0, 300) }).eq("id", rowId);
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

async function caseEvent(
  ctx: Ctx,
  c: Pick<CaseRow, "id" | "facility_id">,
  kind: "notification" | "escalation" | "ai_action",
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
 * SPEC §5: page the on-duty charge nurse and the administrator immediately (SMS + voice call, in parallel).
 * Memory-care style packs with an elopement protocol page the whole ladder for a missing resident.
 */
export async function pageEmergency(ctx: Ctx, p: EmergencyPage): Promise<{ sms: number; calls: number; responders: number }> {
  const { facility, pack, caseRow, kind } = p;
  const elopement = kind === "missing_resident" && pack.emergency_rules.elopement_protocol;
  const responders = elopement
    ? dedupe([...pageResponders(facility, pack), ...ladder(facility), ...departmentResponders(facility, pack, pack.emergency_rules.clinical_department)])
    : pageResponders(facility, pack);
  const label = emergencyLabel(kind);
  const link = consoleUrl(facility, `cases/${caseRow.id}`);
  const sms = `EVENLINE EMERGENCY — ${facility.name}: ${label}${elopement ? ". MISSING RESIDENT PROTOCOL ACTIVATED" : ""}. ` +
    `Caller: ${p.callerPhone ?? "unknown"}. P1 case #${caseRow.number}. ${link}`;
  const say = `Emergency page from Evenline at ${facility.name}. A caller reported a ${label}` +
    `${elopement ? ". The missing resident protocol is active" : ""}. Case number ${caseRow.number}. Details are in your text messages.`;
  const related = { entity: "cases", id: caseRow.id };
  const smsRes = await Promise.allSettled(
    responders.filter((r) => r.phone).map((r) => sendSmsLogged(ctx, { facility, to: r.phone, body: sms, purpose: "emergency_page", related })),
  );
  const callRes = await Promise.allSettled(
    responders.filter((r) => r.phone).map((r) => placeCallLogged(ctx, { facility, to: r.phone, say, purpose: "emergency_page", related })),
  );
  const out = { sms: count(smsRes), calls: count(callRes), responders: responders.length };
  await caseEvent(ctx, caseRow, "notification", elopement ? "Emergency page sent (elopement protocol)" : "Emergency page sent", {
    ...out,
    kind,
    roles: responders.map((r) => r.role ?? null),
  });
  if (out.sms + out.calls === 0) ctx.log.error("emergency_page_undelivered", { case_id: caseRow.id, responders: responders.length });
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
  await caseEvent(ctx, c, "notification", `Alerted ${c.department}`, { sent, recipients: rs.length });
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
  if (rung.phone) jobs.push(sendSmsLogged(ctx, { facility: f, to: rung.phone, body: line, purpose: "escalation", related }));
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
  await caseEvent(ctx, c, "escalation", `Escalated to level ${level} (${rung.role ?? rung.name ?? "on-call"})`, {
    level,
    role: rung.role ?? null,
    overdue_minutes: overdue,
    sent,
  });
  return sent;
}

/** SMS conversation that needs a person: tell on-call staff (no message content in the alert). */
export async function notifyHandoff(ctx: Ctx, f: Facility, conv: Pick<Conversation, "id">, reason: string): Promise<number> {
  const oc = f.settings.oncall ?? {};
  const to = oc.transfer_number ?? oc.charge_nurse?.phone;
  const body = `Evenline — ${f.name}: a text conversation needs a team member (${reason.replace(/_/g, " ")}). ` +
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

async function alertScheduler(ctx: Ctx, f: Facility, co: CallOff, text: string) {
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

function shiftLabel(co: Pick<CallOff, "role" | "shift" | "shift_date">, lang = "en"): string {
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

  const contacts = must(
    await ctx.db.from("contacts").select(CONTACT_COLS).in("id", pending.map((p) => p.contact_id)),
    "offer contacts",
  ) as Contact[];
  const wave = co.offer_wave + 1;
  await Promise.allSettled(pending.map(async (p) => {
    const c = contacts.find((x) => x.id === p.contact_id);
    const es = (c?.language ?? "en").startsWith("es");
    const body = es
      ? `${f.name}: hay un ${shiftLabel(co, "es")} disponible. Responda SI para tomarlo o NO para pasar. El primer SI se lo queda.`
      : `${f.name}: open ${shiftLabel(co)}. Reply YES to take it or NO to pass. First YES gets the shift.`;
    const st = c
      ? await sendSmsLogged(ctx, { facility: f, to: c.phone, body, contact: c, purpose: "call_off_offer", requireConsent: true, related: { entity: "call_offs", id: co.id } })
      : "failed";
    await ctx.db
      .from("call_off_offers")
      .update({ status: st === "sent" ? "sent" : "failed", wave, sent_at: new Date().toISOString() })
      .eq("id", p.id);
  }));
  await ctx.db
    .from("call_offs")
    .update({ status: "offered", offer_wave: wave, next_wave_at: new Date(Date.now() + waveMinutes * 60000).toISOString() })
    .eq("id", co.id)
    .in("status", ["open", "offered"]);
  return "sent";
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

/**
 * After a resolved case is rated:
 *   rating >= reputation.min_rating (default 4)  -> one review request (consent + quiet hours; FTC: honest
 *     reviews, no incentives). With reputation.ask_all every rated case is asked (no review gating).
 *   rating <= 2 -> service-recovery alert to the administrator.
 */
export async function reputationFollowUp(
  ctx: Ctx,
  f: Facility,
  c: CaseRow,
): Promise<"review_sent" | "recovery" | "deferred" | "skipped"> {
  if (!["resolved", "closed"].includes(c.status) || c.satisfaction == null) return "skipped";
  const rep = f.settings.reputation ?? {};
  let result: "review_sent" | "recovery" | "deferred" | "skipped" = "skipped";

  if (c.satisfaction <= 2 && !c.recovery_alerted_at) {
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

  const minRating = rep.min_rating ?? 4;
  if (c.review_requested_at || !rep.review_url || !c.contact_id) return result;
  if (!(c.satisfaction >= minRating || rep.ask_all)) return result;

  const contact = must(await ctx.db.from("contacts").select(CONTACT_COLS).eq("id", c.contact_id).maybeSingle(), "review contact") as Contact | null;
  if (!contact) return result;
  const canSms = !!contact.phone && contact.consent_sms && !contact.sms_opted_out_at;
  const canEmail = !!contact.email && contact.consent_email;
  if (!canSms && !canEmail) return result;
  if (canSms && isQuietHours(new Date(), f.timezone)) return result === "skipped" ? "deferred" : result;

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
  await audit(ctx.db, ctx.actor, {
    org_id: f.org_id,
    facility_id: f.id,
    action: "review_requested",
    entity: "cases",
    entity_id: c.id,
    detail: { channel: canSms ? "sms" : "email", rating: c.satisfaction },
  }, ctx.log);
  return "review_sent";
}

/** Loads facility + pack together (used by notify and the sweeper). */
export async function facilityWithPack(db: Db, facilityId: string): Promise<{ facility: Facility; pack: CarePack } | null> {
  const r = await db.from("facilities").select("id, org_id, name, care_type, timezone, phone, address, settings, active").eq("id", facilityId).maybeSingle();
  const facility = must(r, "load facility") as Facility | null;
  if (!facility) return null;
  return { facility, pack: await loadCarePack(db, facility.care_type) };
}

