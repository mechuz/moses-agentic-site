// calendar-sync: scheduled every 10 minutes (pg_cron + pg_net, x-evenline-secret like sla-sweeper). For each
// connected tour-host calendar: refresh the access token, read busy times for now .. now + the building's horizon,
// replace the stored blocks (replace_calendar_busy). A failing connection is marked 'error' with a short reason and
// keeps its last blocks; it is retried on the next run.
import {
  type Connection,
  CONNECTION_COLS,
  syncConnection,
  type SyncEnv,
} from "../_shared/calendar.ts";
import { type Db, serviceClient } from "../_shared/db.ts";
import { env } from "../_shared/env.ts";
import { hasInternalSecret, json } from "../_shared/http.ts";
import { logger } from "../_shared/log.ts";

const log = logger("calendar-sync");

export function syncEnv(): SyncEnv {
  return {
    googleClientId: env("GOOGLE_CLIENT_ID"),
    googleClientSecret: env("GOOGLE_CLIENT_SECRET"),
    msClientId: env("MS_CLIENT_ID"),
    msClientSecret: env("MS_CLIENT_SECRET"),
    tokenKey: env("CALENDAR_TOKEN_KEY"),
  };
}

export async function handle(
  req: Request,
  deps: { db?: Db; env?: SyncEnv } = {},
): Promise<Response> {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (!hasInternalSecret(req)) return json({ error: "unauthorized" }, 401);
  const db = deps.db ?? serviceClient("svc:calendar-sync");
  const e = deps.env ?? syncEnv();
  const budget = Date.now() + 50_000;
  const conns = await db.from("oauth_connections").select(CONNECTION_COLS).in(
    "provider",
    ["google_calendar", "microsoft_calendar"],
  )
    .in("status", ["active", "error"]).order("last_synced_at", {
      ascending: true,
      nullsFirst: true,
    }).limit(200);
  if (conns.error) return json({ error: "query_failed" }, 500);
  const horizons = new Map<string, number>();
  const report = { synced: 0, errors: 0 };
  for (const c of (conns.data ?? []) as Connection[]) {
    if (Date.now() > budget) break;
    if (!horizons.has(c.facility_id)) {
      const f = await db.from("facilities").select("settings").eq(
        "id",
        c.facility_id,
      ).maybeSingle();
      horizons.set(
        c.facility_id,
        Number(
          (f.data as
            | { settings?: { tours?: { horizon_days?: number } } }
            | null)?.settings?.tours?.horizon_days,
        ) || 14,
      );
    }
    const r = await syncConnection(db, c, e, log, {
      horizonDays: horizons.get(c.facility_id),
    });
    report[r === "ok" ? "synced" : "errors"]++;
  }
  log.info("sync", report);
  return json({ ok: true, ...report });
}
