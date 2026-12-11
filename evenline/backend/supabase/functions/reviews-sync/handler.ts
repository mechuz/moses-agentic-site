// reviews-sync: scheduled hourly (x-evenline-secret). For each building with reputation.google = { account_id,
// location_id } and an active Business Profile connection: read reviews newest-updated first until one is older
// than the last sync, store them, draft replies, and alert the administrator once for each new 1-3 star review.
// Nothing here posts a reply (reviews-reply does, after approval) or hides a review.
import { accessToken, type SyncEnv } from "../_shared/calendar.ts";
import { type Db, loadCarePack, serviceClient } from "../_shared/db.ts";
import {
  businessConnection,
  listReviews,
  logGbpError,
  upsertReviews,
} from "../_shared/gbp.ts";
import { hasInternalSecret, json } from "../_shared/http.ts";
import { logger } from "../_shared/log.ts";
import type { Ctx } from "../_shared/notify-core.ts";
import type { CarePack, Facility } from "../_shared/types.ts";
import { FACILITY_COLS } from "../_shared/types.ts";
import { syncEnv } from "../calendar-sync/handler.ts";

const log = logger("reviews-sync");
const ACTOR = "svc:reviews-sync";

export async function handle(
  req: Request,
  deps: { db?: Db; env?: SyncEnv; pack?: (care: string) => Promise<CarePack> } =
    {},
): Promise<Response> {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!hasInternalSecret(req)) return json({ error: "unauthorized" }, 401);
  const db = deps.db ?? serviceClient(ACTOR);
  const e = deps.env ?? syncEnv();
  const ctx: Ctx = { db, actor: ACTOR, log };
  const fs = await db.from("facilities").select(FACILITY_COLS).eq(
    "active",
    true,
  ).limit(1000);
  if (fs.error) return json({ error: "query_failed" }, 500);
  const report = {
    facilities: 0,
    inserted: 0,
    updated: 0,
    alerted: 0,
    errors: 0,
  };
  for (const f of (fs.data ?? []) as Facility[]) {
    const g = f.settings.reputation?.google;
    if (!g?.account_id || !g?.location_id) continue;
    const conn = await businessConnection(db, f.id);
    if (!conn) continue;
    report.facilities++;
    try {
      const token = await accessToken(db, conn, e);
      const since = conn.last_synced_at
        ? new Date(Date.parse(conn.last_synced_at) - 86400000)
        : null;
      const reviews = await listReviews(
        token,
        g.account_id,
        g.location_id,
        since,
      );
      const pack = await (deps.pack ?? ((c: string) => loadCarePack(db, c)))(
        f.care_type,
      );
      const admin = String(
        pack.emergency_rules.administrator_title ?? "administrator",
      ).toLowerCase();
      const r = await upsertReviews(ctx, f, reviews, admin);
      report.inserted += r.inserted;
      report.updated += r.updated;
      report.alerted += r.alerted;
      await db.from("oauth_connections").update({
        last_synced_at: new Date().toISOString(),
        status: "active",
        last_error: null,
      }).eq("id", conn.id);
    } catch (err) {
      report.errors++;
      logGbpError(log, "reviews_sync_failed", err, { facility_id: f.id });
      await db.from("oauth_connections").update({
        status: "error",
        last_error:
          "Reviews could not be read: reconnect the Business Profile if this continues.",
      })
        .eq("id", conn.id);
    }
  }
  log.info("sync", report);
  return json({ ok: true, ...report });
}
