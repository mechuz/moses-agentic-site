// reviews-reply: POST { review_id } with Authorization: Bearer <member JWT> (owner, admin or director of the
// building). Posts the approved reply to Google: the review must be a Google review with reply_status 'approved'
// (approved by an owner, admin or director), the text must pass checkReplySafe (no names, relationships, care
// details, rooms, dates, other phone numbers or emails) and be at most 4096 bytes. Then
// PUT .../reviews/{id}/reply { comment } and the review is marked posted.
import { accessToken, type SyncEnv } from "../_shared/calendar.ts";
import { type Db, serviceClient, userClient } from "../_shared/db.ts";
import {
  businessConnection,
  GbpError,
  logGbpError,
  putReply,
} from "../_shared/gbp.ts";
import { bearer, json } from "../_shared/http.ts";
import { logger } from "../_shared/log.ts";
import {
  checkReplySafe,
  MAX_REPLY_BYTES,
  replyBytes,
} from "../_shared/review-reply.ts";
import type { Facility } from "../_shared/types.ts";
import { FACILITY_COLS } from "../_shared/types.ts";
import { syncEnv } from "../calendar-sync/handler.ts";

const log = logger("reviews-reply");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface Deps {
  db?: Db;
  env?: SyncEnv;
  whoami?: (jwt: string) => Promise<{ userId: string; client: Db } | null>;
}

async function defaultWhoami(
  jwt: string,
): Promise<{ userId: string; client: Db } | null> {
  const uc = userClient(jwt);
  const { data, error } = await uc.auth.getUser(jwt);
  return error || !data.user ? null : { userId: data.user.id, client: uc };
}

interface ReviewRow {
  id: string;
  facility_id: string;
  source: string;
  external_id: string | null;
  reply: string | null;
  reply_status: string;
  approved_by: string | null;
}

export async function handle(req: Request, deps: Deps = {}): Promise<Response> {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const jwt = bearer(req);
  if (!jwt) return json({ error: "unauthorized" }, 401);
  const who = await (deps.whoami ?? defaultWhoami)(jwt);
  if (!who) return json({ error: "unauthorized" }, 401);
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }
  const id = String(body.review_id ?? "");
  if (!UUID.test(id)) return json({ error: "invalid_id" }, 400);
  // Read under the member's own RLS: a review of another building is simply not found.
  const r = await who.client.from("reviews").select(
    "id, facility_id, source, external_id, reply, reply_status, approved_by",
  ).eq("id", id).maybeSingle();
  if (r.error || !r.data) return json({ error: "not_found" }, 404);
  const rv = r.data as ReviewRow;
  const mgr = await who.client.rpc("is_facility_manager", {
    p_facility: rv.facility_id,
  });
  if (mgr.error || mgr.data !== true) {
    return json({
      error: "forbidden",
      detail: "Only an owner, admin or director posts a reply.",
    }, 403);
  }
  if (rv.source !== "google" || !rv.external_id) {
    return json({
      error: "not_google",
      detail: "Only Google reviews are answered from here.",
    }, 400);
  }
  if (rv.reply_status !== "approved" || !rv.approved_by || !rv.reply?.trim()) {
    return json({
      error: "not_approved",
      detail:
        "An owner, admin or director approves the reply before it is posted.",
    }, 409);
  }
  if (replyBytes(rv.reply) > MAX_REPLY_BYTES) {
    return json({
      error: "too_long",
      detail: "Google accepts replies of up to 4096 bytes.",
    }, 413);
  }

  const db = deps.db ?? serviceClient(`svc:reviews-reply:${who.userId}`);
  const fq = await db.from("facilities").select(FACILITY_COLS).eq(
    "id",
    rv.facility_id,
  ).maybeSingle();
  const f = fq.data as Facility | null;
  if (!f) return json({ error: "not_found" }, 404);
  const [res, con] = await Promise.all([
    db.from("residents").select("name").eq("facility_id", f.id).limit(5000),
    db.from("contacts").select("name").eq("facility_id", f.id).neq(
      "kind",
      "staff",
    ).limit(5000),
  ]);
  const names = [
    ...((res.data ?? []) as { name: string | null }[]),
    ...((con.data ?? []) as { name: string | null }[]),
  ].map((x) => x.name ?? "").filter(Boolean);
  const check = checkReplySafe(rv.reply, {
    names,
    phone: f.phone,
    email: (f.settings as { email?: string }).email ?? null,
    facility: f.name,
  });
  if (!check.ok) {
    return json({ error: "unsafe_reply", problems: check.problems }, 422);
  }

  const g = f.settings.reputation?.google;
  const conn = await businessConnection(db, f.id);
  if (!g?.account_id || !g?.location_id || !conn) {
    return json({
      error: "not_connected",
      detail: "Connect the building's Google Business Profile first.",
    }, 409);
  }
  try {
    const token = await accessToken(db, conn, deps.env ?? syncEnv());
    const out = await putReply(
      token,
      g.account_id,
      g.location_id,
      rv.external_id,
      rv.reply,
    );
    const up = await db.from("reviews").update({
      reply_status: "posted",
      replied_at: new Date().toISOString(),
      reply_moderation: out.moderation,
      reply_policy_violation: out.violation,
      google_update_time: out.updateTime ?? null,
    }).eq("id", rv.id);
    if (up.error) {
      log.error("posted_but_not_recorded", {
        review_id: rv.id,
        code: up.error.code,
      });
    }
    return json({ ok: true, moderation: out.moderation });
  } catch (e) {
    logGbpError(log, "reply_failed", e, { review_id: rv.id });
    return json({
      error: "google_failed",
      status: e instanceof GbpError ? e.status : 502,
    }, 502);
  }
}
