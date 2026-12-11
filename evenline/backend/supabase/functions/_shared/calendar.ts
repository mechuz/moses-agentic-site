// Free/busy from tour hosts' own calendars (SPEC 6.4.7). Only busy times are read (never titles, attendees or
// notes): Google freeBusy, Microsoft getSchedule (work or school accounts) or calendarView with showAs (personal
// accounts, or when getSchedule answers 4xx). Errors mark the connection 'error' with a short reason and keep the
// busy blocks already stored. Never logs tokens.
import type { Db } from "./db.ts";
import type { Logger } from "./log.ts";
import {
  decryptSecret,
  encryptSecret,
  OAuthError,
  type Provider,
  refreshAccessToken,
} from "./oauth.ts";

export interface Block {
  start: string;
  end: string;
}
export interface Connection {
  id: string;
  facility_id: string;
  host_id: string | null;
  provider: Provider;
  account_email: string | null;
  account_kind: "work" | "personal" | null;
  calendar_id: string | null;
  status: string;
}
export const CONNECTION_COLS =
  "id, facility_id, host_id, provider, account_email, account_kind, calendar_id, status";

export class ProviderError extends Error {
  constructor(public status: number, public reason: string) {
    super(reason);
  }
}

/** Busy for tour booking: busy, out of office and tentative (free and working elsewhere are not). */
const BUSY_SHOW_AS = new Set(["busy", "oof", "tentative"]);

/** Google: POST calendar/v3/freeBusy for one calendar; errors[] in the answer is an error. */
export async function googleBusy(
  token: string,
  calendarId: string,
  from: Date,
  to: Date,
): Promise<Block[]> {
  const id = calendarId || "primary";
  const res = await globalThis.fetch(
    "https://www.googleapis.com/calendar/v3/freeBusy",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        timeMin: from.toISOString(),
        timeMax: to.toISOString(),
        items: [{ id }],
      }),
    },
  );
  if (!res.ok) {
    throw new ProviderError(res.status, `google freeBusy ${res.status}`);
  }
  const j = await res.json() as {
    calendars?: Record<
      string,
      { busy?: Block[]; errors?: { reason?: string }[] }
    >;
  };
  const cal = j.calendars?.[id];
  if (!cal || cal.errors?.length) {
    throw new ProviderError(
      200,
      `google freeBusy: ${cal?.errors?.[0]?.reason ?? "calendar not found"}`,
    );
  }
  return (cal.busy ?? []).map((b) => ({
    start: new Date(b.start).toISOString(),
    end: new Date(b.end).toISOString(),
  }));
}

const graphUtc = (s: string) =>
  new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : s + "Z").toISOString();

/** Microsoft work/school: POST me/calendar/getSchedule (15-minute view); busy = busy, oof or tentative items. */
export async function msSchedule(
  token: string,
  email: string,
  from: Date,
  to: Date,
): Promise<Block[]> {
  const res = await globalThis.fetch(
    "https://graph.microsoft.com/v1.0/me/calendar/getSchedule",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Prefer: 'outlook.timezone="UTC"',
      },
      body: JSON.stringify({
        schedules: [email],
        startTime: {
          dateTime: from.toISOString().slice(0, 19),
          timeZone: "UTC",
        },
        endTime: { dateTime: to.toISOString().slice(0, 19), timeZone: "UTC" },
        availabilityViewInterval: 15,
      }),
    },
  );
  if (!res.ok) {
    throw new ProviderError(res.status, `graph getSchedule ${res.status}`);
  }
  const j = await res.json() as {
    value?: {
      error?: { message?: string };
      scheduleItems?: {
        status?: string;
        start: { dateTime: string };
        end: { dateTime: string };
      }[];
    }[];
  };
  const v = j.value?.[0];
  if (!v || v.error) {
    throw new ProviderError(400, "graph getSchedule: schedule unavailable");
  }
  return (v.scheduleItems ?? []).filter((i) =>
    BUSY_SHOW_AS.has(String(i.status ?? "").toLowerCase())
  )
    .map((i) => ({
      start: graphUtc(i.start.dateTime),
      end: graphUtc(i.end.dateTime),
    }));
}

/** Microsoft personal (or getSchedule refused): GET me/calendar/calendarView, following @odata.nextLink. */
export async function msCalendarView(
  token: string,
  from: Date,
  to: Date,
): Promise<Block[]> {
  const q = new URLSearchParams({
    startDateTime: from.toISOString(),
    endDateTime: to.toISOString(),
    $select: "start,end,showAs",
    $top: "200",
  });
  let url: string | undefined =
    `https://graph.microsoft.com/v1.0/me/calendar/calendarView?${q.toString()}`;
  const out: Block[] = [];
  for (let page = 0; url && page < 20; page++) {
    const res: Response = await globalThis.fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Prefer: 'outlook.timezone="UTC"',
      },
    });
    if (!res.ok) {
      throw new ProviderError(res.status, `graph calendarView ${res.status}`);
    }
    const j = await res.json() as {
      value?: {
        showAs?: string;
        start: { dateTime: string };
        end: { dateTime: string };
      }[];
      "@odata.nextLink"?: string;
    };
    for (const e of j.value ?? []) {
      if (BUSY_SHOW_AS.has(String(e.showAs ?? "").toLowerCase())) {
        out.push({
          start: graphUtc(e.start.dateTime),
          end: graphUtc(e.end.dateTime),
        });
      }
    }
    url = j["@odata.nextLink"];
  }
  return out;
}

/** Busy blocks for one connection; Microsoft falls back to calendarView and reports the account kind it used. */
export async function readBusy(
  c: Connection,
  token: string,
  from: Date,
  to: Date,
): Promise<{ blocks: Block[]; kind?: "work" | "personal" }> {
  if (c.provider === "google_calendar") {
    return {
      blocks: await googleBusy(token, c.calendar_id ?? "primary", from, to),
    };
  }
  if (c.provider !== "microsoft_calendar") {
    throw new ProviderError(400, "not a calendar connection");
  }
  if (c.account_kind !== "personal" && c.account_email) {
    try {
      return {
        blocks: await msSchedule(token, c.account_email, from, to),
        kind: "work",
      };
    } catch (e) {
      if (!(e instanceof ProviderError) || e.status < 400 || e.status >= 500) {
        throw e;
      }
    }
  }
  return { blocks: await msCalendarView(token, from, to), kind: "personal" };
}

export interface SyncEnv {
  googleClientId: string;
  googleClientSecret: string;
  msClientId: string;
  msClientSecret: string;
  tokenKey: string;
}

/** A fresh access token from the stored (encrypted) refresh token; a rotated refresh token is stored again. */
export async function accessToken(
  db: Db,
  c: Pick<Connection, "id" | "provider">,
  env: SyncEnv,
): Promise<string> {
  const s = await db.from("oauth_secrets").select("ciphertext, iv").eq(
    "connection_id",
    c.id,
  ).maybeSingle();
  if (s.error || !s.data) {
    throw new ProviderError(
      401,
      "no stored authorization: reconnect the calendar",
    );
  }
  const refreshToken = await decryptSecret(
    s.data as { ciphertext: string; iv: string },
    env.tokenKey,
  );
  const ms = c.provider === "microsoft_calendar";
  const t = await refreshAccessToken({
    provider: c.provider,
    refreshToken,
    clientId: ms ? env.msClientId : env.googleClientId,
    clientSecret: ms ? env.msClientSecret : env.googleClientSecret,
  });
  if (t.refresh_token && t.refresh_token !== refreshToken) {
    await db.from("oauth_secrets").update({
      ...(await encryptSecret(t.refresh_token, env.tokenKey)),
      updated_at: new Date().toISOString(),
    })
      .eq("connection_id", c.id);
  }
  await db.from("oauth_connections").update({
    access_expires_at: new Date(Date.now() + (t.expires_in ?? 3600) * 1000)
      .toISOString(),
  }).eq("id", c.id);
  return t.access_token;
}

/** Sync one calendar connection: refresh, read busy for now .. now + horizon, replace the stored blocks. */
export async function syncConnection(
  db: Db,
  c: Connection,
  env: SyncEnv,
  log: Logger,
  o: { now?: Date; horizonDays?: number } = {},
): Promise<"ok" | "error"> {
  const from = o.now ?? new Date();
  const to = new Date(
    from.getTime() + Math.min(60, Math.max(1, o.horizonDays ?? 14)) * 86400000,
  );
  try {
    const token = await accessToken(db, c, env);
    const r = await readBusy(c, token, from, to);
    const rpc = await db.rpc("replace_calendar_busy", {
      p_connection: c.id,
      p_from: from.toISOString(),
      p_to: to.toISOString(),
      p_blocks: r.blocks,
    });
    if (rpc.error) throw new ProviderError(500, "could not store busy times");
    if (r.kind && r.kind !== c.account_kind) {
      await db.from("oauth_connections").update({ account_kind: r.kind }).eq(
        "id",
        c.id,
      );
    }
    return "ok";
  } catch (e) {
    const reason = e instanceof ProviderError
      ? e.reason
      : e instanceof OAuthError
      ? `authorization failed (${e.code}): reconnect the calendar`
      : "sync failed";
    log.warn("calendar_sync_failed", {
      connection_id: c.id,
      provider: c.provider,
      reason,
    });
    await db.from("oauth_connections").update({
      status: "error",
      last_error: reason.slice(0, 300),
    }).eq("id", c.id);
    return "error";
  }
}

/**
 * Live check right before a booking: is the host free on their calendar for [start, end]? true / false, or null
 * when the check could not run (the booking then goes ahead on the cached blocks, and the failure is logged).
 */
export async function liveFree(
  db: Db,
  c: Connection,
  env: SyncEnv,
  start: Date,
  end: Date,
  log: Logger,
): Promise<boolean | null> {
  try {
    const token = await accessToken(db, c, env);
    const r = await readBusy(c, token, start, end);
    return !r.blocks.some((b) =>
      Date.parse(b.start) < end.getTime() && Date.parse(b.end) > start.getTime()
    );
  } catch (e) {
    log.warn("live_freebusy_failed", {
      connection_id: c.id,
      reason: e instanceof Error ? e.message.slice(0, 120) : "error",
    });
    return null;
  }
}
