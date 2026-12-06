// sla-sweeper — scheduled job (pg_cron + pg_net, every minute; see README).
//
//   1. Cases past sla_due_at: stamp sla_breached_at, then walk up the facility's on-call ladder
//      (settings.oncall.ladder), one rung per settings.oncall.escalation_minutes[priority]
//      (defaults P1 5, P2 15, P3 60, P4 240 min). P1/P2 keep re-paging the top rung until someone acts.
//   2. Call-off fill offers: send the next wave when the current one timed out; restart stalled ones.
//   3. Reputation: review requests / service-recovery alerts for newly rated cases (respects quiet hours).
//   4. Housekeeping: close idle SMS threads (24 h) and voice calls whose status callback never arrived.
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
  type Ctx,
  escalateCase,
  nextEscalationLevel,
  reputationFollowUp,
  startCallOffOffers,
} from "../_shared/notify-core.ts";
import type { CallOff, CaseRow, Facility } from "../_shared/types.ts";
import { CALL_OFF_COLS, CASE_COLS, FACILITY_COLS } from "../_shared/types.ts";

const log = logger("sla-sweeper");
const ACTOR = "svc:sla-sweeper";

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!hasInternalSecret(req)) return json({ error: "unauthorized" }, 401);
  const started = Date.now();
  const budget = started + 50_000; // stay well inside the edge-function wall clock
  const db = serviceClient(ACTOR);
  const ctx: Ctx = { db, actor: ACTOR, log };
  const report = { escalations: 0, breaches: 0, call_off_waves: 0, reputation: 0, closed: 0, errors: 0 };
  const facilities = new FacilityCache(db);

  // ---- 1. overdue cases ------------------------------------------------------------------------------
  const now = new Date();
  const overdue = await db
    .from("cases")
    .select(CASE_COLS)
    .in("status", ["new", "assigned", "in_progress"])
    .lt("sla_due_at", now.toISOString())
    .order("priority")
    .order("sla_due_at")
    .limit(200);
  if (overdue.error) {
    log.error("overdue_query", { code: overdue.error.code });
    report.errors++;
  }
  for (const c of (overdue.data ?? []) as CaseRow[]) {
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
      const next = nextEscalationLevel(f, c, now);
      if (next === null) continue;
      const claimed = await db
        .from("cases")
        .update({ escalation_level: next, last_escalated_at: now.toISOString() })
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

  // ---- 3. reputation follow-ups ----------------------------------------------------------------------
  const rated = await db
    .from("cases")
    .select(CASE_COLS)
    .in("status", ["resolved", "closed"])
    .not("satisfaction", "is", null)
    .gte("resolved_at", new Date(now.getTime() - 14 * 86400_000).toISOString())
    .or("review_requested_at.is.null,recovery_alerted_at.is.null")
    .limit(100);
  for (const c of (rated.data ?? []) as CaseRow[]) {
    if (Date.now() > budget) break;
    try {
      const f = await facilities.get(c.facility_id);
      if (!f) continue;
      const r = await reputationFollowUp(ctx, f, c);
      if (r === "review_sent" || r === "recovery") report.reputation++;
    } catch (e) {
      report.errors++;
      log.error("reputation_failed", { case_id: c.id, err: e instanceof Error ? e.message : String(e) });
    }
  }

  // ---- 4. housekeeping -------------------------------------------------------------------------------
  const idleSms = await db
    .from("conversations")
    .update({ status: "closed", ended_at: now.toISOString() })
    .eq("channel", "sms")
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

  log.info("sweep", { ...report, ms: Date.now() - started });
  return json({ ok: true, ...report });
});

/** Facilities (with their pack warmed) loaded once per sweep. */
class FacilityCache {
  private m = new Map<string, Facility | null>();
  constructor(private db: Db) {}
  async get(id: string): Promise<Facility | null> {
    if (this.m.has(id)) return this.m.get(id)!;
    const r = await this.db.from("facilities").select(FACILITY_COLS).eq("id", id).maybeSingle();
    const f = (r.data as Facility | null) ?? null;
    if (f) await loadCarePack(this.db, f.care_type);
    this.m.set(id, f);
    return f;
  }
}
