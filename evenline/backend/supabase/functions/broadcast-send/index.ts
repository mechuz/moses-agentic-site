// broadcast-send — send a family / staff broadcast (a row in public.broadcasts) and record its stats.
//
// POST JSON { "broadcast_id": uuid, "channels"?: ["sms","email","push"], "urgent"?: bool, "dry_run"?: bool,
//             "send_now"?: bool }
//   dry_run   counts eligible recipients per channel, sends nothing
//   urgent    skips the SMS quiet-hours wait (building closures, safety notices); consent and STOP still apply
//   send_now  sends a broadcast whose scheduled_for is still in the future (otherwise the sweeper sends it then)
//
// Callers: the console (Authorization: Bearer <user JWT>; owner, admin or director of the facility, checked
// with is_facility_manager under the user's own RLS), or server-to-server with x-evenline-secret (the
// sla-sweeper uses the same code in-process for scheduled broadcasts).
// Rules per channel are in _shared/broadcast.ts. A broadcast is sent once: send_started_at is claimed with a
// conditional UPDATE, sent_at + stats are written at the end, and an audit row records the counts (no text).
import { loadFacility, must, serviceClient, userClient } from "../_shared/db.ts";
import { optEnv } from "../_shared/env.ts";
import { bearer, hasInternalSecret, json } from "../_shared/http.ts";
import { logger } from "../_shared/log.ts";
import type { Ctx } from "../_shared/notify-core.ts";
import {
  type Broadcast,
  BROADCAST_COLS,
  broadcastChannels,
  claimAndSendBroadcast,
  phiFindings,
  previewBroadcast,
} from "../_shared/broadcast.ts";

const log = logger("broadcast-send");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  const id = String(body.broadcast_id ?? "");
  if (!UUID.test(id)) return json({ error: "invalid_id" }, 400, h);

  // ---- who is asking? --------------------------------------------------------------------------------
  let actor = "svc:broadcast";
  let userId: string | null = null;
  const internal = hasInternalSecret(req);
  if (!internal) {
    const jwt = bearer(req);
    if (!jwt) return json({ error: "unauthorized" }, 401, h);
    try {
      const uc = userClient(jwt);
      const { data: u, error } = await uc.auth.getUser(jwt);
      if (error || !u.user) return json({ error: "unauthorized" }, 401, h);
      userId = u.user.id;
      const row = await uc.from("broadcasts").select("id, facility_id").eq("id", id).maybeSingle();
      if (row.error || !row.data) return json({ error: "not_found" }, 404, h);
      const mgr = await uc.rpc("is_facility_manager", { p_facility: row.data.facility_id });
      if (mgr.error || mgr.data !== true) return json({ error: "forbidden", detail: "Only an owner, admin or director can send broadcasts." }, 403, h);
      actor = `broadcast.user:${userId}`;
    } catch (e) {
      log.error("auth_failed", { err: e instanceof Error ? e.message : String(e) });
      return json({ error: "unavailable" }, 503, h);
    }
  }

  const db = serviceClient(actor);
  const ctx: Ctx = { db, actor: userId ? `user:${userId}` : "svc:broadcast", log };
  try {
    const b = must(await db.from("broadcasts").select(BROADCAST_COLS).eq("id", id).maybeSingle(), "broadcast") as Broadcast | null;
    if (!b) return json({ error: "not_found" }, 404, h);
    const f = await loadFacility(db, b.facility_id);
    if (!f) return json({ error: "facility_not_found" }, 404, h);
    const channels = broadcastChannels(body.channels, b);
    if (!channels) return json({ error: "invalid_channels", allowed: ["sms", "email", "push"] }, 400, h);
    if (!b.title?.trim() || !b.body?.trim()) return json({ error: "empty_broadcast" }, 400, h);

    // Broadcasts go to many people: no resident names, dates of birth or record numbers, on any channel.
    const residents = must(await db.from("residents").select("name").eq("facility_id", f.id).in("status", ["pending", "active", "on_leave"]).limit(5000), "residents") as { name: string }[];
    const phi = phiFindings(`${b.title}\n${b.body}`, residents.map((r) => r.name));
    if (phi.length) return json({ error: "possible_phi", findings: phi, detail: "Remove resident names and identifiers from the broadcast." }, 422, h);

    if (body.dry_run === true) return json({ ok: true, dry_run: true, channels, ...(await previewBroadcast(ctx, f, b, channels)) }, 200, h);
    if (b.sent_at) return json({ error: "already_sent", sent_at: b.sent_at }, 409, h);
    if (b.scheduled_for && Date.parse(b.scheduled_for) > Date.now() && body.send_now !== true) {
      return json({ ok: true, scheduled_for: b.scheduled_for, detail: "Will be sent at the scheduled time." }, 202, h);
    }

    const urgent = body.urgent === true || b.urgent === true;
    const result = await claimAndSendBroadcast(ctx, f, b, channels, urgent);
    if ("error" in result) return json(result, 409, h);
    return json({ ok: true, ...result }, 200, h);
  } catch (e) {
    log.error("broadcast_failed", { id, err: e instanceof Error ? e.message : String(e) });
    return json({ error: "failed" }, 500, h);
  }
});
