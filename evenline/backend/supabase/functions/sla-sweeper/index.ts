// sla-sweeper — scheduled job (pg_cron + pg_net, every minute; see README).
//
//   1. Cases whose next_escalation_at has passed (it starts at sla_due_at): stamp sla_breached_at, then walk
//      up the facility's on-call ladder (settings.oncall.ladder), one rung per
//      settings.oncall.escalation_minutes[priority] (defaults P1 5, P2 15, P3 60, P4 240, P5 1440 min). P1/P2 keep
//      re-paging the top rung (MAX_REPAGES) until someone acts. Once the ladder is used up next_escalation_at
//      is cleared, so finished cases never crowd the window. Severity 3 and below (P3/P4/P5) wait for business
//      hours; a case on a regulatory clock escalates like severity 3 whatever its own severity (escalateCase).
//      At most PER_FACILITY cases per building per run, so one busy building cannot starve the others.
//   2. Call-off fill offers: send the next wave when the current one timed out; restart stalled confirmed
//      ones; tell the scheduler about call-offs nobody confirmed by text.
//   3. Ratings and reminders:
//      a. service-recovery alerts for ratings that need one (score <= 6 or "not taken care of") and have not
//         alerted (service_ratings.alerted_at is the claim). Never review requests: the review invitation is
//         offered in-channel when a rating completes (_shared/ratings.ts).
//      b. the rating ask for each newly resolved case (a grievance once it is closed), once per resolution
//         (cases.reputation_processed_at, cleared when the case reopens or closes); quiet hours defer it.
//      c. "due soon" for cases on a regulatory clock (records), 4 h before regulatory_due_at, once.
//      d. case tasks (the records callback) at their due time, once.
//      e. the day-before tour reminder (SPEC 3.8 timing), once.
//   4. Broadcasts: send scheduled ones that are due; send broadcast texts that waited for quiet hours.
//   5. Security notices: tell a family by text/email when a team member changed their passcode.
//   6. Housekeeping: close idle SMS / chat / app threads (24 h) and voice calls whose status callback never
//      arrived; drop web-chat rate-limit buckets idle for 2 days.
//
// Concurrency: every state change is a conditional UPDATE (optimistic claim), so overlapping runs or a
// manual escalation from the console never double-page.
// Auth: header x-evenline-secret = EVENLINE_INTERNAL_SECRET (verify_jwt is off for this function).
import { type Db, loadCarePack, serviceClient } from "../_shared/db.ts";
import { hasInternalSecret, json } from "../_shared/http.ts";
import { logger } from "../_shared/log.ts";
import { audit } from "../_shared/audit.ts";
import {
  advanceCallOff,
  alertScheduler,
  type Ctx,
  escalateCase,
  nextEscalationAt,
  nextEscalationLevel,
  sendPasscodeNotice,
  shiftLabel,
  startCallOffOffers,
  fairShare,
  withinBusinessHours,
} from "../_shared/notify-core.ts";
import { ratingFollowUp, sendRatingAsk } from "../_shared/ratings.ts";
import { type CaseTask, CASE_TASK_COLS, callbackReminder, regulatoryReminder, tourReminder, type TourRow, TOUR_REMINDER_COLS } from "../_shared/reminders.ts";
import { type Broadcast, BROADCAST_COLS, broadcastChannels, claimAndSendBroadcast, sendDeferredBroadcastTexts } from "../_shared/broadcast.ts";
import type { CallOff, CarePack, CaseRow, Contact, Facility, ServiceRating } from "../_shared/types.ts";
import { CALL_OFF_COLS, CASE_COLS, CONTACT_COLS, FACILITY_COLS, SERVICE_RATING_COLS } from "../_shared/types.ts";

const log = logger("sla-sweeper");
const ACTOR = "svc:sla-sweeper";
/** Rows read per run, and the most cases handled per facility per run (fairness across tenants). */
const OVERDUE_WINDOW = 1000;
const PER_FACILITY = 25;
/** A call-off nobody confirmed by text after this long is reported to the scheduler. */
const UNCONFIRMED_ALERT_MIN = 20;

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!hasInternalSecret(req)) return json({ error: "unauthorized" }, 401);
  const started = Date.now();
  const budget = started + 50_000; // stay well inside the edge-function wall clock
  const db = serviceClient(ACTOR);
  const ctx: Ctx = { db, actor: ACTOR, log };
  const report = {
    escalations: 0,
    breaches: 0,
    deferred: 0,
    call_off_waves: 0,
    unconfirmed_call_offs: 0,
    rating_alerts: 0,
    rating_asks: 0,
    due_soon: 0,
    task_reminders: 0,
    tour_reminders: 0,
    broadcasts: 0,
    broadcast_texts: 0,
    passcode_notices: 0,
    closed: 0,
    errors: 0,
  };
  const facilities = new FacilityCache(db);

  // ---- 1. overdue cases ------------------------------------------------------------------------------
  const now = new Date();
  const overdue = await db
    .from("cases")
    .select(CASE_COLS)
    .in("status", ["new", "assigned", "in_progress"])
    .lte("next_escalation_at", now.toISOString())
    .order("priority")
    .order("next_escalation_at")
    .limit(OVERDUE_WINDOW);
  if (overdue.error) {
    log.error("overdue_query", { code: overdue.error.code });
    report.errors++;
  }
  const due = fairShare((overdue.data ?? []) as CaseRow[], PER_FACILITY);
  if ((overdue.data?.length ?? 0) >= OVERDUE_WINDOW || due.length < (overdue.data?.length ?? 0)) {
    log.warn("overdue_window_limited", { read: overdue.data?.length ?? 0, handled: due.length, window: OVERDUE_WINDOW, per_facility: PER_FACILITY });
  }
  for (const c of due) {
    if (Date.now() > budget) break;
    try {
      const f = await facilities.get(c.facility_id);
      if (!f) continue;
      if (!c.sla_breached_at) {
        const b = await db.from("cases").update({ sla_breached_at: now.toISOString() }).eq("id", c.id).is("sla_breached_at", null).select("id");
        if (b.data?.length) {
          report.breaches++;
          await audit(db, ACTOR, {
            org_id: c.org_id,
            facility_id: c.facility_id,
            action: "sla_breached",
            entity: "cases",
            entity_id: c.id,
            detail: { priority: c.priority, department: c.department },
          }, log);
        }
      }
      // Severity 3 and below are not worth waking anyone for: they wait for business hours (checked again in
      // 30 minutes). A regulated case is treated as severity 3, which also waits.
      if ((c.priority === "P3" || c.priority === "P4" || c.priority === "P5") && !withinBusinessHours(f, now)) {
        await db.from("cases").update({ next_escalation_at: new Date(now.getTime() + 30 * 60_000).toISOString() })
          .eq("id", c.id).eq("escalation_level", c.escalation_level);
        report.deferred++;
        continue;
      }
      const next = nextEscalationLevel(f, c, now);
      if (next === null) {
        // Not time yet (e.g. a manual escalation just happened) or the ladder is used up: reschedule or retire.
        const last = c.last_escalated_at ? new Date(c.last_escalated_at) : now;
        await db.from("cases").update({ next_escalation_at: c.escalation_level === 0 ? now.toISOString() : nextEscalationAt(f, c, c.escalation_level, last) })
          .eq("id", c.id).eq("escalation_level", c.escalation_level);
        continue;
      }
      const claimed = await db
        .from("cases")
        .update({ escalation_level: next, last_escalated_at: now.toISOString(), next_escalation_at: nextEscalationAt(f, c, next, now) })
        .eq("id", c.id)
        .eq("escalation_level", c.escalation_level)
        .in("status", ["new", "assigned", "in_progress"])
        .select("id");
      if (!claimed.data?.length) continue; // someone else escalated or resolved it meanwhile
      await escalateCase(ctx, f, c, next);
      report.escalations++;
    } catch (e) {
      report.errors++;
      log.error("escalation_failed", { case_id: c.id, err: e instanceof Error ? e.message : String(e) });
    }
  }

  // ---- 2. call-off waves -----------------------------------------------------------------------------
  const waves = await db
    .from("call_offs")
    .select(CALL_OFF_COLS)
    .eq("status", "offered")
    .lte("next_wave_at", now.toISOString())
    .limit(100);
  const stalled = await db
    .from("call_offs")
    .select(CALL_OFF_COLS)
    .eq("status", "open")
    .eq("offer_wave", 0)
    .not("confirmed_at", "is", null) // unconfirmed call-offs (possible spoofed caller ID) never start offers
    .lt("received_at", new Date(now.getTime() - 2 * 60_000).toISOString())
    .limit(50);
  for (const co of [...((waves.data ?? []) as CallOff[]), ...((stalled.data ?? []) as CallOff[])]) {
    if (Date.now() > budget) break;
    try {
      const f = await facilities.get(co.facility_id);
      if (!f) continue;
      if (co.status === "open") await startCallOffOffers(ctx, f, co.id);
      else await advanceCallOff(ctx, f, co);
      report.call_off_waves++;
    } catch (e) {
      report.errors++;
      log.error("call_off_wave_failed", { call_off_id: co.id, err: e instanceof Error ? e.message : String(e) });
    }
  }

  // Call-offs nobody confirmed from the phone on file: the shift may be uncovered, or someone spoofed a
  // staff number. Tell the scheduler once (scheduler_notified_at is the claim).
  const unconfirmed = await db
    .from("call_offs")
    .select(CALL_OFF_COLS)
    .eq("status", "open")
    .is("confirmed_at", null)
    .is("scheduler_notified_at", null)
    .lt("received_at", new Date(now.getTime() - UNCONFIRMED_ALERT_MIN * 60_000).toISOString())
    .limit(50);
  for (const co of (unconfirmed.data ?? []) as CallOff[]) {
    if (Date.now() > budget) break;
    try {
      const f = await facilities.get(co.facility_id);
      if (!f) continue;
      const claimed = await db.from("call_offs").update({ scheduler_notified_at: now.toISOString() }).eq("id", co.id).is("scheduler_notified_at", null).select("id");
      if (!claimed.data?.length) continue;
      await alertScheduler(ctx, f, co, `UNCONFIRMED call-off for the ${shiftLabel(co)}: the staff member has not confirmed by text, so no replacement texts were sent. Call them to check.`);
      report.unconfirmed_call_offs++;
    } catch (e) {
      report.errors++;
      log.error("unconfirmed_call_off_failed", { call_off_id: co.id, err: e instanceof Error ? e.message : String(e) });
    }
  }

  // ---- 3. ratings and reminders ----------------------------------------------------------------------
  // a. Service-recovery alerts. An answered rating alerts at once (handleRatingReply); this catches the rest,
  //    including a session ask whose "No" came without a score (alerted 2 h after the ask).
  const since14 = new Date(now.getTime() - 14 * 86400_000).toISOString();
  const twoHoursAgo = new Date(now.getTime() - 2 * 3600_000).toISOString();
  const alerts = await db
    .from("service_ratings")
    .select(SERVICE_RATING_COLS)
    .eq("needs_alert", true)
    .is("alerted_at", null)
    .gte("asked_at", since14)
    .order("asked_at")
    .limit(50);
  for (const r of (alerts.data ?? []) as ServiceRating[]) {
    if (Date.now() > budget) break;
    if (!r.answered_at && r.asked_at > twoHoursAgo) continue; // half-answered: give them time to finish
    try {
      const f = await facilities.get(r.facility_id);
      if (!f) continue;
      if ((await ratingFollowUp(ctx, f, r)) === "alerted") report.rating_alerts++;
    } catch (e) {
      report.errors++;
      log.error("rating_alert_failed", { rating_id: r.id, err: e instanceof Error ? e.message : String(e) });
    }
  }

  // b. Rating asks for newly resolved / closed cases (oldest first; deferred ones stay unmarked and retry).
  const resolved = await db
    .from("cases")
    .select(CASE_COLS)
    .in("status", ["resolved", "closed"])
    .is("reputation_processed_at", null)
    .not("contact_id", "is", null)
    .gte("resolved_at", since14)
    .order("resolved_at")
    .limit(100);
  for (const c of (resolved.data ?? []) as CaseRow[]) {
    if (Date.now() > budget) break;
    try {
      const f = await facilities.get(c.facility_id);
      if (!f) continue;
      const r = await sendRatingAsk(ctx, f, c);
      if (r === "deferred") continue;
      if (r === "sent" || r === "in_app") report.rating_asks++;
      // A grievance is asked when it is CLOSED: a resolved one stays unmarked until then.
      if (c.is_grievance && c.status !== "closed") continue;
      await db.from("cases").update({ reputation_processed_at: now.toISOString() }).eq("id", c.id).is("reputation_processed_at", null);
    } catch (e) {
      report.errors++;
      log.error("rating_ask_failed", { case_id: c.id, err: e instanceof Error ? e.message : String(e) });
    }
  }

  // c. "Due soon" on a regulatory clock.
  const dueSoon = await db
    .from("cases")
    .select(CASE_COLS)
    .in("status", ["new", "assigned", "in_progress"])
    .is("regulatory_reminded_at", null)
    .not("regulatory_due_at", "is", null)
    .lte("regulatory_due_at", new Date(now.getTime() + 4 * 3600_000).toISOString())
    .gte("regulatory_due_at", now.toISOString())
    .order("regulatory_due_at")
    .limit(100);
  for (const c of (dueSoon.data ?? []) as CaseRow[]) {
    if (Date.now() > budget) break;
    try {
      const fp = await facilities.withPack(c.facility_id);
      if (!fp) continue;
      if ((await regulatoryReminder(ctx, fp.facility, fp.pack, c, now)) === "sent") report.due_soon++;
    } catch (e) {
      report.errors++;
      log.error("due_soon_failed", { case_id: c.id, err: e instanceof Error ? e.message : String(e) });
    }
  }

  // d. Case tasks at their due time.
  const tasks = await db
    .from("case_tasks")
    .select(CASE_TASK_COLS)
    .is("done_at", null)
    .is("reminded_at", null)
    .lte("due_at", now.toISOString())
    .gte("due_at", since14)
    .order("due_at")
    .limit(100);
  for (const t of (tasks.data ?? []) as CaseTask[]) {
    if (Date.now() > budget) break;
    try {
      const fp = await facilities.withPack(t.facility_id);
      if (!fp) continue;
      const c = await db.from("cases").select("id, number, facility_id, department, status").eq("id", t.case_id).maybeSingle();
      if (!c.data) continue;
      if ((await callbackReminder(ctx, fp.facility, fp.pack, t, c.data as CaseRow, now)) === "sent") report.task_reminders++;
    } catch (e) {
      report.errors++;
      log.error("task_reminder_failed", { task_id: t.id, err: e instanceof Error ? e.message : String(e) });
    }
  }

  // e. Day-before tour reminders: tours 2-26 h away that have not had one.
  const tours = await db
    .from("tours")
    .select(TOUR_REMINDER_COLS)
    .in("status", ["scheduled", "requested"])
    .is("reminder_sent_at", null)
    .gte("at", new Date(now.getTime() + 2 * 3600_000).toISOString())
    .lte("at", new Date(now.getTime() + 26 * 3600_000).toISOString())
    .order("at")
    .limit(200);
  for (const t of (tours.data ?? []) as TourRow[]) {
    if (Date.now() > budget) break;
    try {
      const fp = await facilities.withPack(t.facility_id);
      if (!fp) continue;
      if ((await tourReminder(ctx, fp.facility, fp.pack, t, now)) === "sent") report.tour_reminders++;
    } catch (e) {
      report.errors++;
      log.error("tour_reminder_failed", { tour_id: t.id, err: e instanceof Error ? e.message : String(e) });
    }
  }

  // ---- 4. broadcasts ---------------------------------------------------------------------------------
  const scheduled = await db
    .from("broadcasts")
    .select(BROADCAST_COLS)
    .is("sent_at", null)
    .is("send_started_at", null)
    .lte("scheduled_for", now.toISOString())
    .order("scheduled_for")
    .limit(5);
  for (const b of (scheduled.data ?? []) as Broadcast[]) {
    if (Date.now() > budget) break;
    try {
      const f = await facilities.get(b.facility_id);
      const channels = broadcastChannels(undefined, b);
      if (!f || !channels) continue;
      const r = await claimAndSendBroadcast(ctx, f, b, channels, b.urgent === true);
      if (!("error" in r)) report.broadcasts++;
    } catch (e) {
      report.errors++;
      log.error("scheduled_broadcast_failed", { broadcast_id: b.id, err: e instanceof Error ? e.message : String(e) });
    }
  }
  try {
    report.broadcast_texts = await sendDeferredBroadcastTexts(ctx, (id) => facilities.get(id), budget);
  } catch (e) {
    report.errors++;
    log.error("deferred_broadcast_texts_failed", { err: e instanceof Error ? e.message : String(e) });
  }

  // ---- 5. security notices ---------------------------------------------------------------------------
  const notices = await db.from("contacts").select(CONTACT_COLS).eq("passcode_notice_pending", true).limit(50);
  for (const c of (notices.data ?? []) as Contact[]) {
    if (Date.now() > budget) break;
    try {
      const f = await facilities.get(c.facility_id);
      if (!f) continue;
      if ((await sendPasscodeNotice(ctx, f, c)) === "sent") report.passcode_notices++;
    } catch (e) {
      report.errors++;
      log.error("passcode_notice_failed", { contact_id: c.id, err: e instanceof Error ? e.message : String(e) });
    }
  }

  // ---- 6. housekeeping -------------------------------------------------------------------------------
  const idleSms = await db
    .from("conversations")
    .update({ status: "closed", ended_at: now.toISOString() })
    .in("channel", ["sms", "chat", "app"])
    .eq("status", "open")
    .lt("last_message_at", new Date(now.getTime() - 24 * 3600_000).toISOString())
    .select("id");
  const staleCalls = await db
    .from("conversations")
    .update({ status: "closed", ended_at: now.toISOString() })
    .eq("channel", "voice")
    .eq("status", "open")
    .is("ended_at", null)
    .lt("last_message_at", new Date(now.getTime() - 2 * 3600_000).toISOString())
    .select("id");
  report.closed = (idleSms.data?.length ?? 0) + (staleCalls.data?.length ?? 0);
  await db.from("chat_rate_limits").delete().lt("updated_at", new Date(now.getTime() - 2 * 86400_000).toISOString());

  log.info("sweep", { ...report, ms: Date.now() - started });
  return json({ ok: true, ...report });
});

/** Facilities (with their pack warmed) loaded once per sweep. */
class FacilityCache {
  private m = new Map<string, { facility: Facility; pack: CarePack } | null>();
  constructor(private db: Db) {}
  async withPack(id: string): Promise<{ facility: Facility; pack: CarePack } | null> {
    if (this.m.has(id)) return this.m.get(id)!;
    const r = await this.db.from("facilities").select(FACILITY_COLS).eq("id", id).maybeSingle();
    const f = (r.data as Facility | null) ?? null;
    const v = f ? { facility: f, pack: await loadCarePack(this.db, f.care_type) } : null;
    this.m.set(id, v);
    return v;
  }
  async get(id: string): Promise<Facility | null> {
    return (await this.withPack(id))?.facility ?? null;
  }
}
