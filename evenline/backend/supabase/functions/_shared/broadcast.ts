// Family / staff broadcasts: audience resolution, per-channel compliance and sending (used by broadcast-send
// and the sla-sweeper, which sends scheduled broadcasts and texts that waited for quiet hours to end).
//
//   SMS    recorded consent (consent_sms) and no STOP, 08:00–20:00 in the recipient's time zone unless the
//          broadcast is marked urgent (deferred texts are queued and sent by the sweeper), STOP footer,
//          one text per phone number.
//   Email  recorded consent (consent_email), CAN-SPAM footer with the facility's postal address and an
//          unsubscribe route (List-Unsubscribe), one email per address. No postal address = not sent.
//   Push   registered devices (device_tokens) of family members linked to the audience's contacts, or of
//          staff members for a staff audience, honouring each member's "broadcasts" push preference.
//   All    the title and body are checked for resident names and identifiers first (no PHI in broadcasts).
import { type Db, must } from "./db.ts";
import { audit } from "./audit.ts";
import { functionsBaseUrl } from "./env.ts";
import { type Ctx, type PushMember, pushToUsers, recipientQuiet, sendEmailLogged, sendSmsLogged, wantsPush } from "./notify-core.ts";
import { sendSms } from "./twilio.ts";
import type { Contact, Facility } from "./types.ts";
import { CONTACT_COLS } from "./types.ts";

export type BroadcastChannel = "sms" | "email" | "push";
export const BROADCAST_CHANNELS: BroadcastChannel[] = ["sms", "email", "push"];

export interface Broadcast {
  id: string;
  org_id: string;
  facility_id: string;
  audience: "everyone" | "families" | "residents" | "staff";
  resident_ids: string[];
  channel: string;
  channels: string[] | null;
  title: string;
  body: string;
  scheduled_for: string | null;
  sent_at: string | null;
  send_started_at: string | null;
  urgent: boolean | null;
}
export const BROADCAST_COLS =
  "id, org_id, facility_id, audience, resident_ids, channel, channels, title, body, scheduled_for, sent_at, send_started_at, urgent";

export interface ChannelStats {
  recipients: number;
  sent: number;
  failed: number;
  blocked: number;
  deferred: number;
}
export type BroadcastStats = Partial<Record<BroadcastChannel, ChannelStats>> & { contacts: number; completed_at?: string };

/** Channels to use: the request's, else the row's channels[], else its single channel (app = push). */
export function broadcastChannels(requested: unknown, b: Pick<Broadcast, "channel" | "channels">): BroadcastChannel[] | null {
  const raw = Array.isArray(requested) ? requested : b.channels?.length ? b.channels : [b.channel === "app" ? "push" : b.channel];
  const out = [...new Set(raw.map((c) => (c === "app" ? "push" : String(c))))];
  return out.length && out.every((c): c is BroadcastChannel => (BROADCAST_CHANNELS as string[]).includes(c)) ? out as BroadcastChannel[] : null;
}

export function audienceKinds(a: Broadcast["audience"]): Contact["kind"][] {
  return a === "families" ? ["family"] : a === "residents" ? ["resident"] : a === "staff" ? ["staff"] : ["family", "resident", "staff"];
}

export function smsBroadcastText(f: Pick<Facility, "name">, b: Pick<Broadcast, "title" | "body">, lang = "en"): string {
  const footer = lang.startsWith("es") ? "Responda STOP para cancelar." : "Reply STOP to opt out.";
  const title = b.title.trim();
  const main = `${f.name}: ${title}${/[.!?]$/.test(title) ? "" : "."} ${b.body.trim()}`;
  return `${main.slice(0, 1200 - footer.length - 1)} ${footer}`;
}

const DOB = /\b(dob|d\.o\.b\.|date of birth|born on)\b|\b(0?[1-9]|1[0-2])[/-](0?[1-9]|[12]\d|3[01])[/-](19|20)?\d{2}\b/i;
const IDS = /\b(mrn|medical record|ssn|social security|medicare (number|id)|medicaid (number|id))\b|\b\d{3}-\d{2}-\d{4}\b/i;

/**
 * Possible PHI in a broadcast: a current resident's full name (or "First L."), dates of birth, record numbers.
 * Returns the kinds found (never the matched text, so the API response itself carries no PHI).
 */
export function phiFindings(text: string, residentNames: string[]): string[] {
  const t = ` ${text.toLowerCase().replace(/\s+/g, " ")} `;
  const out = new Set<string>();
  for (const name of residentNames) {
    const parts = name.toLowerCase().replace(/[^\p{L}\s'-]/gu, " ").split(/\s+/).filter(Boolean);
    if (parts.length < 2) continue;
    const first = parts[0];
    const last = parts[parts.length - 1];
    const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const full = new RegExp(`(^|[^\\p{L}])${esc(first)}\\s+(\\p{L}+\\.?\\s+)?${esc(last)}([^\\p{L}]|$)`, "u");
    const initial = new RegExp(`(^|[^\\p{L}])${esc(first)}\\s+${esc(last[0])}\\.`, "u");
    if (full.test(t) || initial.test(t)) out.add("resident_name");
  }
  if (DOB.test(text)) out.add("date_of_birth");
  if (IDS.test(text)) out.add("record_number");
  return [...out];
}

/** Audience contacts (one row per contact; channel dedupe happens per channel). */
export async function audienceContacts(db: Db, b: Broadcast): Promise<Contact[]> {
  let q = db.from("contacts").select(CONTACT_COLS).eq("facility_id", b.facility_id).in("kind", audienceKinds(b.audience));
  if (b.resident_ids?.length && b.audience !== "staff") q = q.in("resident_id", b.resident_ids);
  return must(await q.limit(5000), "broadcast audience") as Contact[];
}

/** Runs `fn` over `items` with at most `n` in flight. */
export async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>): Promise<void> {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]);
  }));
}

function uniqueBy<T>(xs: T[], key: (x: T) => string | null | undefined, better: (a: T, b: T) => boolean): T[] {
  const m = new Map<string, T>();
  for (const x of xs) {
    const k = key(x);
    if (!k) continue;
    const cur = m.get(k);
    if (!cur || better(x, cur)) m.set(k, x);
  }
  return [...m.values()];
}

const empty = (): ChannelStats => ({ recipients: 0, sent: 0, failed: 0, blocked: 0, deferred: 0 });

/** Eligible recipients per channel without sending anything (dry run / preview). */
export async function previewBroadcast(ctx: Ctx, f: Facility, b: Broadcast, channels: BroadcastChannel[]) {
  const contacts = await audienceContacts(ctx.db, b);
  const out: Record<string, number> = { contacts: contacts.length };
  if (channels.includes("sms")) out.sms = smsRecipients(contacts).filter((c) => c.consent_sms && !c.sms_opted_out_at).length;
  if (channels.includes("email")) out.email = f.address ? emailRecipients(contacts).filter((c) => c.consent_email).length : 0;
  if (channels.includes("push")) out.push_users = (await pushUserIds(ctx.db, f, b, contacts)).length;
  return out;
}

const smsRecipients = (cs: Contact[]) =>
  uniqueBy(cs.filter((c) => c.phone), (c) => c.phone, (a, b) => (a.consent_sms && !a.sms_opted_out_at) && !(b.consent_sms && !b.sms_opted_out_at));
const emailRecipients = (cs: Contact[]) => uniqueBy(cs.filter((c) => c.email), (c) => c.email?.toLowerCase(), (a, b) => a.consent_email && !b.consent_email);

async function pushUserIds(db: Db, f: Facility, b: Broadcast, contacts: Contact[]): Promise<string[]> {
  const r = await db.from("members").select("user_id, role, facility_ids, departments, phone, notification_prefs, contact_id").eq("org_id", f.org_id).limit(5000);
  if (r.error) return [];
  const ids = new Set(contacts.map((c) => c.id));
  const staffRoles = new Set(["owner", "admin", "director", "staff", "oncall"]);
  return (r.data as (PushMember & { contact_id: string | null })[])
    .filter((m) =>
      (m.role === "family" ? !!m.contact_id && ids.has(m.contact_id) && b.audience !== "staff" : staffRoles.has(m.role) && (b.audience === "staff" || b.audience === "everyone")) &&
      wantsPush(m, f, "broadcasts")
    )
    .map((m) => m.user_id);
}

/** Sends a broadcast on the given channels. The caller has already claimed it (send_started_at). */
export async function sendBroadcast(ctx: Ctx, f: Facility, b: Broadcast, channels: BroadcastChannel[], urgent: boolean): Promise<BroadcastStats> {
  const contacts = await audienceContacts(ctx.db, b);
  const stats: BroadcastStats = { contacts: contacts.length };
  const related = { entity: "broadcasts", id: b.id };

  if (channels.includes("sms")) {
    const s = (stats.sms = empty());
    const rs = smsRecipients(contacts);
    s.recipients = rs.length;
    await pool(rs, 8, async (c) => {
      const body = smsBroadcastText(f, b, c.language);
      if (!urgent && c.consent_sms && !c.sms_opted_out_at && recipientQuiet(f, c)) {
        // Queued for the sweeper, which sends it once the recipient's quiet hours end.
        const { error } = await ctx.db.from("outbound_messages").insert({
          facility_id: f.id,
          channel: "sms",
          to_address: c.phone,
          contact_id: c.id,
          purpose: "broadcast",
          related_entity: related.entity,
          related_id: related.id,
          body,
          status: "queued",
          error: "deferred_quiet_hours",
        });
        if (error) s.failed++;
        else s.deferred++;
        return;
      }
      const st = await sendSmsLogged(ctx, { facility: f, to: c.phone, body, contact: c, purpose: "broadcast", requireConsent: true, related });
      s[st === "sent" ? "sent" : st === "blocked" ? "blocked" : st === "deferred" ? "deferred" : "failed"]++;
    });
  }

  if (channels.includes("email")) {
    const s = (stats.email = empty());
    const rs = emailRecipients(contacts);
    s.recipients = rs.length;
    if (!f.address) {
      s.blocked = rs.length; // CAN-SPAM needs a valid physical postal address in every email
    } else {
      await pool(rs, 6, async (c) => {
        const st = await sendEmailLogged(ctx, {
          facility: f,
          to: c.email,
          toName: c.name,
          contact: c,
          marketing: true,
          purpose: "broadcast",
          related,
          subject: `${f.name}: ${b.title.trim()}`.slice(0, 150),
          text: b.body.trim(),
        });
        s[st === "sent" ? "sent" : st === "blocked" ? "blocked" : "failed"]++;
      });
    }
  }

  if (channels.includes("push")) {
    const s = (stats.push = empty());
    const users = await pushUserIds(ctx.db, f, b, contacts);
    s.recipients = users.length;
    s.sent = await pushToUsers(ctx, f, users, {
      title: `${f.name}: ${b.title.trim()}`.slice(0, 100),
      body: b.body.trim().slice(0, 240),
      urgent,
      data: { kind: "broadcast", broadcast_id: b.id },
      collapseId: `broadcast-${b.id}`,
    }, "broadcast", related);
  }

  stats.completed_at = new Date().toISOString();
  return stats;
}

/**
 * Broadcast texts that waited for the recipient's quiet hours to end (queued by sendBroadcast). Each row is
 * claimed before sending; consent and STOP are checked again at send time. Rows older than 36 hours expire.
 */
export async function sendDeferredBroadcastTexts(ctx: Ctx, facilityOf: (id: string) => Promise<Facility | null>, budgetAt: number): Promise<number> {
  const rows = must(
    await ctx.db.from("outbound_messages").select("id, facility_id, to_address, contact_id, body, created_at")
      .eq("purpose", "broadcast").eq("channel", "sms").eq("status", "queued").eq("error", "deferred_quiet_hours")
      .order("created_at").limit(300),
    "deferred broadcast texts",
  ) as { id: string; facility_id: string; to_address: string; contact_id: string | null; body: string; created_at: string }[];
  let sent = 0;
  for (const m of rows) {
    if (Date.now() > budgetAt) break;
    if (Date.now() - Date.parse(m.created_at) > 36 * 3600_000) {
      await ctx.db.from("outbound_messages").update({ status: "failed", error: "expired_quiet_hours" }).eq("id", m.id).eq("error", "deferred_quiet_hours");
      continue;
    }
    const f = await facilityOf(m.facility_id);
    const c = m.contact_id
      ? (must(await ctx.db.from("contacts").select(CONTACT_COLS).eq("id", m.contact_id).maybeSingle(), "deferred contact") as Contact | null)
      : null;
    if (!f || !c) continue;
    if (recipientQuiet(f, c)) continue;
    const claimed = must(
      await ctx.db.from("outbound_messages").update({ error: "sending" }).eq("id", m.id).eq("error", "deferred_quiet_hours").select("id"),
      "claim deferred text",
    ) as unknown[];
    if (!claimed.length) continue;
    if (c.sms_opted_out_at || !c.consent_sms) {
      await ctx.db.from("outbound_messages").update({ status: "blocked", error: c.sms_opted_out_at ? "opted_out" : "no_consent" }).eq("id", m.id);
      continue;
    }
    try {
      const r = await sendSms({ to: m.to_address, from: f.phone ?? "", body: m.body, statusCallback: `${functionsBaseUrl()}/line-inbound?step=sms-status` });
      await ctx.db.from("outbound_messages").update({ status: "sent", error: null, provider_id: r.sid }).eq("id", m.id);
      sent++;
    } catch (e) {
      await ctx.db.from("outbound_messages").update({ status: "failed", error: (e instanceof Error ? e.message : String(e)).slice(0, 300) }).eq("id", m.id);
    }
  }
  return sent;
}

/** A claim older than this is treated as a crashed send and may be retried. */
const STALE_CLAIM_MS = 15 * 60_000;

/** Claims a broadcast (send_started_at), sends it, stores sent_at + stats and audits the counts. */
export async function claimAndSendBroadcast(ctx: Ctx, f: Facility, b: Broadcast, channels: BroadcastChannel[], urgent: boolean) {
  const now = new Date();
  const stale = new Date(now.getTime() - STALE_CLAIM_MS).toISOString();
  const claimed = must(
    await ctx.db.from("broadcasts").update({ send_started_at: now.toISOString() }).eq("id", b.id).is("sent_at", null)
      .or(`send_started_at.is.null,send_started_at.lt.${stale}`).select("id"),
    "claim broadcast",
  ) as unknown[];
  if (!claimed.length) return { error: "already_sending" as const };
  const stats = await sendBroadcast(ctx, f, b, channels, urgent);
  must(await ctx.db.from("broadcasts").update({ sent_at: new Date().toISOString(), stats: { ...stats, channels, urgent } }).eq("id", b.id).select("id"), "save stats");
  await audit(ctx.db, ctx.actor, {
    org_id: f.org_id,
    facility_id: f.id,
    action: "broadcast_sent",
    entity: "broadcasts",
    entity_id: b.id,
    detail: { channels, urgent, audience: b.audience, contacts: stats.contacts, sms: stats.sms, email: stats.email, push: stats.push },
  }, ctx.log);
  return { broadcast_id: b.id, channels, stats };
}
