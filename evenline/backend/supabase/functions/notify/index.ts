// notify — outbound notifications on demand.
//
// POST JSON, one of:
//   { "type": "case_alert",      "case_id": "…" }                 new-case alert to the owning department
//   { "type": "escalation",      "case_id": "…", "level"?: 2 }    escalate up the on-call ladder now (level must be
//                                                                  above the current one and within the ladder;
//                                                                  staff below director: once per 5 minutes)
//   { "type": "call_off_offers", "call_off_id": "…" }             text the replacement list (first YES wins)
//   { "type": "rating_ask",      "case_id": "…" }                 ask the family to rate how a resolved / closed case
//                                                                  was handled (once per resolution; a grievance only
//                                                                  when closed; never for an allegation)
//   { "type": "review_request",  "case_id": "…" }                 legacy name: service recovery for this case's low
//                                                                  ratings that have not alerted yet (no review links
//                                                                  are ever sent from here; see _shared/ratings.ts)
//
// Callers:
//   - server-to-server (database webhooks, pg_net, other functions): header x-evenline-secret = EVENLINE_INTERNAL_SECRET
//   - the console / family app: Authorization: Bearer <user JWT>. The row is first read through RLS with the
//     user's own token, so a user can only trigger notifications for cases / call-offs they can see; escalation
//     and call-off offers additionally require a staff role at that facility.
// SMS goes through Twilio REST, email through Brevo (see _shared/notify-core.ts).
import { serviceClient, userClient } from "../_shared/db.ts";
import { optEnv } from "../_shared/env.ts";
import { bearer, hasInternalSecret, json } from "../_shared/http.ts";
import { logger } from "../_shared/log.ts";
import { audit } from "../_shared/audit.ts";
import {
  type Ctx,
  escalateCase,
  facilityWithPack,
  ladder,
  manualEscalationLevel,
  nextEscalationAt,
  notifyDepartment,
  startCallOffOffers,
} from "../_shared/notify-core.ts";
import { ratingFollowUp, sendRatingAsk } from "../_shared/ratings.ts";
import type { CaseRow, ServiceRating } from "../_shared/types.ts";
import { CASE_COLS, SERVICE_RATING_COLS } from "../_shared/types.ts";

const log = logger("notify");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Kind = "case_alert" | "escalation" | "call_off_offers" | "rating_ask" | "review_request";
const KINDS: Kind[] = ["case_alert", "escalation", "call_off_offers", "rating_ask", "review_request"];
/** Manual escalations by staff below director are limited to one per case per this many minutes. */
const MANUAL_ESCALATION_COOLDOWN_MIN = 5;
const SENIOR_ROLES = new Set(["owner", "admin", "director"]);

function cors(req: Request): Record<string, string> {
  const allowed = (optEnv("EVENLINE_CONSOLE_ORIGINS") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const origin = req.headers.get("origin") ?? "";
  return allowed.includes(origin)
    ? {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
      Vary: "Origin",
    }
    : {};
}

Deno.serve(async (req) => {
  const h = cors(req);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405, h);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "invalid_json" }, 400, h);
  }
  const type = body.type as Kind;
  if (!KINDS.includes(type)) return json({ error: "unknown_type" }, 400, h);
  const id = String(type === "call_off_offers" ? body.call_off_id ?? "" : body.case_id ?? "");
  if (!UUID.test(id)) return json({ error: "invalid_id" }, 400, h);

  // ---- who is asking? --------------------------------------------------------------------------------
  let actor = "svc:notify";
  let userId: string | null = null;
  let role: string | null = null;
  if (!hasInternalSecret(req)) {
    const jwt = bearer(req);
    if (!jwt) return json({ error: "unauthorized" }, 401, h);
    try {
      const uc = userClient(jwt);
      const { data: u, error } = await uc.auth.getUser(jwt);
      if (error || !u.user) return json({ error: "unauthorized" }, 401, h);
      userId = u.user.id;
      const table = type === "call_off_offers" ? "call_offs" : "cases";
      const row = await uc.from(table).select("id, facility_id").eq("id", id).maybeSingle();
      if (row.error || !row.data) return json({ error: "not_found" }, 404, h); // invisible under RLS = not found
      if (type === "escalation" || type === "call_off_offers") {
        const staff = await uc.rpc("is_facility_staff", { p_facility: row.data.facility_id });
        if (staff.error || staff.data !== true) return json({ error: "forbidden" }, 403, h);
        const r = await uc.rpc("facility_role", { p_facility: row.data.facility_id });
        role = r.error ? null : (r.data as string | null);
      }
      actor = `notify.user:${userId}`;
    } catch (e) {
      log.error("auth_failed", { err: e instanceof Error ? e.message : String(e) });
      return json({ error: "unavailable" }, 503, h);
    }
  }

  const db = serviceClient(actor);
  const ctx: Ctx = { db, actor: userId ? `user:${userId}` : "svc:notify", log };
  try {
    const result = await run(ctx, type, id, body, userId ? role ?? "staff" : "internal");
    log.info("notify", { type, id, via: userId ? "user" : "internal", result });
    return json({ ok: true, ...result }, 200, h);
  } catch (e) {
    log.error("notify_failed", { type, id, err: e instanceof Error ? e.message : String(e) });
    return json({ error: "failed" }, 500, h);
  }
});

async function run(ctx: Ctx, type: Kind, id: string, body: Record<string, unknown>, role: string): Promise<Record<string, unknown>> {
  if (type === "call_off_offers") {
    const co = await ctx.db.from("call_offs").select("facility_id").eq("id", id).maybeSingle();
    if (!co.data) return { skipped: "not_found" };
    const fp = await facilityWithPack(ctx.db, co.data.facility_id);
    if (!fp) return { skipped: "facility_not_found" };
    return await startCallOffOffers(ctx, fp.facility, id);
  }

  const r = await ctx.db.from("cases").select(CASE_COLS).eq("id", id).maybeSingle();
  const c = r.data as CaseRow | null;
  if (!c) return { skipped: "not_found" };
  const fp = await facilityWithPack(ctx.db, c.facility_id);
  if (!fp) return { skipped: "facility_not_found" };
  const { facility, pack } = fp;

  switch (type) {
    case "case_alert": {
      // Once per case: a second call (e.g. webhook retry) is a no-op.
      const prior = await ctx.db.from("case_events").select("id").eq("case_id", c.id).eq("kind", "notification").limit(1);
      if (prior.data?.length) return { skipped: "already_notified" };
      return { sent: await notifyDepartment(ctx, facility, pack, c) };
    }
    case "escalation": {
      if (["resolved", "closed"].includes(c.status)) return { skipped: "case_closed" };
      const v = manualEscalationLevel(body.level, c.escalation_level, ladder(facility).length, c.priority);
      if ("error" in v) return { skipped: v.error, current_level: c.escalation_level };
      const level = v.level;
      if (role !== "internal" && !SENIOR_ROLES.has(role) && c.last_escalated_at) {
        const wait = MANUAL_ESCALATION_COOLDOWN_MIN * 60_000 - (Date.now() - Date.parse(c.last_escalated_at));
        if (wait > 0) return { skipped: "cooldown", retry_after_s: Math.ceil(wait / 1000) };
      }
      // Optimistic concurrency: only one escalator (this call or the sweeper) moves the ladder.
      const now = new Date();
      const claimed = await ctx.db
        .from("cases")
        .update({ escalation_level: level, last_escalated_at: now.toISOString(), next_escalation_at: nextEscalationAt(facility, c, level, now) })
        .eq("id", c.id)
        .eq("escalation_level", c.escalation_level)
        .select("id");
      if (!claimed.data?.length) return { skipped: "concurrent_escalation" };
      const sent = await escalateCase(ctx, facility, c, level);
      await audit(ctx.db, ctx.actor, {
        org_id: facility.org_id,
        facility_id: facility.id,
        action: "case_escalated_manual",
        entity: "cases",
        entity_id: c.id,
        detail: { level, from_level: c.escalation_level, sent, role },
      }, ctx.log);
      return { level, sent };
    }
    case "rating_ask":
      return { result: await sendRatingAsk(ctx, facility, c) };
    case "review_request": {
      const rows = await ctx.db.from("service_ratings").select(SERVICE_RATING_COLS).eq("case_id", c.id).eq("needs_alert", true).is("alerted_at", null);
      const out: string[] = [];
      for (const r of (rows.data ?? []) as ServiceRating[]) out.push(await ratingFollowUp(ctx, facility, r));
      return { result: out.length ? out : "skipped" };
    }
  }
  return {};
}
