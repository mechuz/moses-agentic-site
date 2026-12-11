// tour-feed: GET /functions/v1/tour-feed/{token}.ics (or ?token=) — a calendar subscription (Google Calendar,
// Outlook, Apple Calendar) of the tours a team member hosts ("mine") or of every tour in their buildings
// ("building"). The token is shown once in the console; only its sha256 is stored. Unknown or revoked tokens get
// the same 404 with no detail. Entries carry "Tour: Pat D." and the building only: no phone numbers, no health
// details, no notes. verify_jwt is off (calendar apps cannot send a JWT); the token is the credential.
import { type Db, serviceClient } from "../_shared/db.ts";
import { optEnv } from "../_shared/env.ts";
import { buildIcs, feedEvent } from "../_shared/ics.ts";
import { logger } from "../_shared/log.ts";
import { sha256Hex } from "../_shared/oauth.ts";

const log = logger("tour-feed");
const TOKEN = /^[A-Za-z0-9_-]{32,128}$/;

export function feedToken(url: URL): string | null {
  const q = url.searchParams.get("token");
  if (q) return TOKEN.test(q) ? q : null;
  const m = url.pathname.match(/\/([A-Za-z0-9_-]{32,128})\.ics$/);
  return m ? m[1] : null;
}

const notFound = () =>
  new Response("Not found\n", {
    status: 404,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });

interface FeedRow {
  tour_id: string;
  ical_uid: string;
  ical_sequence: number;
  starts_at: string;
  ends_at: string;
  status: string;
  tour_type: string;
  lead_label: string;
  facility_id: string;
  facility_name: string;
  updated_at: string;
}

export async function handle(
  req: Request,
  deps: { db?: Db; consoleUrl?: string } = {},
): Promise<Response> {
  if (req.method !== "GET" && req.method !== "HEAD") {
    return new Response("Method not allowed\n", { status: 405 });
  }
  const token = feedToken(new URL(req.url));
  if (!token) return notFound();
  const db = deps.db ?? serviceClient("svc:tour-feed");
  const hash = await sha256Hex(token);
  const feed = await db.from("calendar_feeds").select("id, scope, revoked_at")
    .eq("token_hash", hash).maybeSingle();
  if (
    feed.error || !feed.data ||
    (feed.data as { revoked_at: string | null }).revoked_at
  ) return notFound();
  const r = await db.rpc("tour_feed_events", { p_token_hash: hash });
  if (r.error) {
    log.error("feed_query_failed", { code: r.error.code });
    return new Response("Try again later\n", {
      status: 503,
      headers: { "Retry-After": "300" },
    });
  }
  const rows = (r.data ?? []) as FeedRow[];
  const consoleUrl = deps.consoleUrl ?? optEnv("EVENLINE_CONSOLE_URL") ??
    "https://mosesagentic.com/concierge/app";
  const names = [...new Set(rows.map((x) => x.facility_name))];
  const scope = (feed.data as { scope: string }).scope;
  const ics = buildIcs(
    rows.map((x) =>
      feedEvent({
        uid: x.ical_uid,
        sequence: x.ical_sequence,
        dtstamp: Date.parse(x.updated_at),
        start: Date.parse(x.starts_at),
        end: Date.parse(x.ends_at),
        leadLabel: x.lead_label,
        facility: x.facility_name,
        virtual: x.tour_type === "virtual",
        consoleUrl,
        cancelled: x.status === "cancelled",
      })
    ),
    {
      calname: `Tours${scope === "mine" ? " (mine)" : ""}${
        names.length === 1 ? ` · ${names[0]}` : ""
      } · Family Concierge`,
      feed: true,
    },
  );
  return new Response(req.method === "HEAD" ? null : ics, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Cache-Control": "private, max-age=300",
    },
  });
}
