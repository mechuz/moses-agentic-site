// Scheduled reminders the sla-sweeper sends (SPEC 1.3, 3.6, 3.8):
//   - regulatoryReminder: one "due soon" notice 4 hours before a case's regulatory due time (records requests), by
//     push + email to the owning department and the administrator (regulatory_reminded_at is the claim).
//   - callbackReminder: a case task (the records callback) that reached its due time, once (reminded_at), by push +
//     email to the owning department.
//   - tourReminder: the day-before tour reminder by SMS (3.8 timing: tour - 24 h, moved out of the recipient's quiet
//     hours to 09:00 when that is still >= 2 h before the tour, otherwise skipped), once (reminder_sent_at).
// Every send is claimed with a conditional UPDATE first, so overlapping sweeps never double-send.
import { must } from "./db.ts";
import {
  caseEvent,
  consoleUrl,
  type Ctx,
  departmentResponders,
  pushToMembers,
  recipientQuiet,
  sendEmailLogged,
  sendSmsLogged,
} from "./notify-core.ts";
import { fmtWhen, hm, isEs } from "./records.ts";
import { reminderTime, tourText } from "./tours.ts";
import type { CarePack, CaseRow, Contact, Facility } from "./types.ts";
import { CONTACT_COLS } from "./types.ts";

/** How long before the regulatory due time the "due soon" reminder goes out. */
export const REGULATORY_REMINDER_HOURS = 4;

const lower = (s: string) => s.toLowerCase();

function deptPush(department: string, admins: boolean) {
  const dep = lower(department);
  return (m: { role: string; departments?: string[] | null }) =>
    (m.departments ?? []).some((d) => lower(d) === dep) ||
    (admins &&
      (m.role === "owner" || m.role === "admin" || m.role === "director"));
}

/** "Due soon" for a case on a regulatory clock: push + email to the department and the administrator, once. */
export async function regulatoryReminder(
  ctx: Ctx,
  f: Facility,
  pack: CarePack,
  c: CaseRow,
  now = new Date(),
): Promise<"sent" | "skipped"> {
  if (
    !c.regulatory_due_at || c.regulatory_reminded_at ||
    ["resolved", "closed"].includes(c.status)
  ) return "skipped";
  const due = Date.parse(c.regulatory_due_at);
  if (due - now.getTime() > REGULATORY_REMINDER_HOURS * 3600_000) {
    return "skipped";
  }
  const claimed = must(
    await ctx.db.from("cases").update({
      regulatory_reminded_at: now.toISOString(),
    }).eq("id", c.id).is("regulatory_reminded_at", null).select("id"),
    "claim regulatory reminder",
  ) as unknown[];
  if (!claimed.length) return "skipped";
  const when = fmtWhen(due, "en", f.timezone);
  const link = consoleUrl(f, `cases/${c.id}`);
  const rule = c.regulatory_rule ? ` (${c.regulatory_rule})` : "";
  const line =
    `${f.name}: case #${c.number} · ${c.department} · records request due ${when}${rule}. ${link}`;
  const related = { entity: "cases", id: c.id };
  const admin = f.settings.oncall?.administrator;
  const rs = departmentResponders(f, pack, c.department);
  const recipients = admin?.email && !rs.some((r) => r.email === admin.email)
    ? [...rs, admin]
    : rs;
  await Promise.allSettled([
    ...recipients.filter((r) => r.email).map((r) =>
      sendEmailLogged(ctx, {
        facility: f,
        to: r.email,
        toName: r.name,
        subject: `[Due soon] Case #${c.number}: records request due ${when}`,
        text:
          `${line}\n\nThe legal clock for this request ends ${when}. Open the case in Family Concierge to finish it or record the extension.`,
        purpose: "records_reminder",
        related,
      })
    ),
    pushToMembers(
      ctx,
      f,
      deptPush(c.department, true),
      "sla_breaches",
      {
        title: `Due soon · case #${c.number}`,
        body: `Records request due ${when}.`,
        data: { kind: "case", case_id: c.id },
        collapseId: `case-${c.id}-due`,
      },
      "records_reminder",
      related,
    ),
  ]);
  await caseEvent(
    ctx,
    c,
    "notification",
    `Due-soon reminder: records request due ${when}`,
    { reminder: "regulatory" },
  );
  return "sent";
}

export interface CaseTask {
  id: string;
  case_id: string;
  facility_id: string;
  kind: string;
  title: string;
  due_at: string | null;
  done_at: string | null;
  reminded_at: string | null;
}
export const CASE_TASK_COLS =
  "id, case_id, facility_id, kind, title, due_at, done_at, reminded_at";

/** A case task reached its due time and is not done: push + email to the department, once. */
export async function callbackReminder(
  ctx: Ctx,
  f: Facility,
  pack: CarePack,
  t: CaseTask,
  c: Pick<CaseRow, "id" | "number" | "facility_id" | "department" | "status">,
  now = new Date(),
): Promise<"sent" | "skipped"> {
  if (
    t.done_at || t.reminded_at || !t.due_at ||
    Date.parse(t.due_at) > now.getTime()
  ) return "skipped";
  if (["resolved", "closed"].includes(c.status)) return "skipped";
  const claimed = must(
    await ctx.db.from("case_tasks").update({ reminded_at: now.toISOString() })
      .eq("id", t.id).is("reminded_at", null).is("done_at", null).select("id"),
    "claim task reminder",
  ) as unknown[];
  if (!claimed.length) return "skipped";
  const link = consoleUrl(f, `cases/${c.id}`);
  const line =
    `${f.name}: case #${c.number} · ${c.department} · task due now: ${t.title}. ${link}`;
  const related = { entity: "cases", id: c.id };
  await Promise.allSettled([
    ...departmentResponders(f, pack, c.department).filter((r) => r.email).map((
      r,
    ) =>
      sendEmailLogged(ctx, {
        facility: f,
        to: r.email,
        toName: r.name,
        subject: `[Task due] Case #${c.number}: ${t.title}`,
        text: line,
        purpose: "records_reminder",
        related,
      })
    ),
    pushToMembers(
      ctx,
      f,
      deptPush(c.department, false),
      "new_cases",
      {
        title: `Task due · case #${c.number}`,
        body: t.title,
        data: { kind: "case", case_id: c.id },
        collapseId: `task-${t.id}`,
      },
      "records_reminder",
      related,
    ),
  ]);
  return "sent";
}

export interface TourRow {
  id: string;
  facility_id: string;
  lead_id: string;
  at: string;
  status: string;
  reminder_sent_at: string | null;
}
export const TOUR_REMINDER_COLS =
  "id, facility_id, lead_id, at, status, reminder_sent_at";

/**
 * The day-before reminder for one tour. "not_yet" until its time (3.8); "skipped" when the reminder cannot go
 * out (no texting consent, opted out, or the quiet-hours move would land closer than 2 h to the tour).
 */
export async function tourReminder(
  ctx: Ctx,
  f: Facility,
  pack: CarePack,
  t: TourRow,
  now = new Date(),
): Promise<"sent" | "not_yet" | "skipped"> {
  if (t.reminder_sent_at || !["scheduled", "requested"].includes(t.status)) {
    return "skipped";
  }
  const at = Date.parse(t.at);
  if (at <= now.getTime()) return "skipped";
  const lead = must(
    await ctx.db.from("leads").select("id, contact_id").eq("id", t.lead_id)
      .maybeSingle(),
    "tour lead",
  ) as
    | { id: string; contact_id: string | null }
    | null;
  if (!lead?.contact_id) return "skipped";
  const contact = must(
    await ctx.db.from("contacts").select(CONTACT_COLS).eq("id", lead.contact_id)
      .maybeSingle(),
    "tour contact",
  ) as Contact | null;
  if (!contact?.phone || !contact.consent_sms || contact.sms_opted_out_at) {
    return "skipped";
  }
  const due = reminderTime(
    at,
    contact.timezone || f.timezone,
    (ms) => recipientQuiet(f, contact, new Date(ms)),
  );
  if (due === null) return "skipped";
  if (now.getTime() < due || recipientQuiet(f, contact, now)) return "not_yet";
  const claimed = must(
    await ctx.db.from("tours").update({ reminder_sent_at: now.toISOString() })
      .eq("id", t.id).is("reminder_sent_at", null).select("id"),
    "claim tour reminder",
  ) as unknown[];
  if (!claimed.length) return "skipped";
  const lang = contact.language ?? "en";
  const body = tourText.reminder({
    noun: pack.emergency_rules.tour_label ?? "tour",
    facility: f.name,
    time: hm(at, f.timezone, isEs(lang)),
    lang,
  });
  await sendSmsLogged(ctx, {
    facility: f,
    to: contact.phone,
    body,
    contact,
    purpose: "tour_reminder",
    requireConsent: true,
    related: { entity: "tours", id: t.id },
  });
  return "sent";
}
