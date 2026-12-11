// Tour hosts' calendars (SPEC 6.4.7) with a mocked globalThis.fetch: least-privilege scopes and consent URLs, the
// signed OAuth state, refresh-token encryption, Google freeBusy, Microsoft getSchedule / calendarView (pagination,
// work -> personal fallback), token refresh and rotation, error paths, and that no token text reaches the logs.
import {
  assert,
  assertEquals,
  assertRejects,
  assertStringIncludes,
} from "jsr:@std/assert@1";
import {
  accessToken,
  type Connection,
  googleBusy,
  liveFree,
  msCalendarView,
  msSchedule,
  ProviderError,
  readBusy,
  syncConnection,
  type SyncEnv,
} from "../_shared/calendar.ts";
import {
  consentUrl,
  decryptSecret,
  encryptSecret,
  exchangeCode,
  GOOGLE_TOKEN,
  MS_TOKEN,
  OAuthError,
  refreshAccessToken,
  SCOPES,
  signState,
  verifyState,
} from "../_shared/oauth.ts";
import { handle as syncHandle } from "../calendar-sync/handler.ts";
import { handle as oauthHandle } from "../calendar-oauth/handler.ts";
import { FakeDb, testLog } from "./fake_db.ts";
import {
  captureConsole,
  jsonRes,
  mockFetch,
  TEST_TOKEN_KEY,
} from "./mock_fetch.ts";

const ENV: SyncEnv = {
  googleClientId: "g-client",
  googleClientSecret: "g-secret-xyz",
  msClientId: "m-client",
  msClientSecret: "m-secret-xyz",
  tokenKey: TEST_TOKEN_KEY,
};
const FROM = new Date("2026-12-14T14:00:00Z");
const TO = new Date("2026-12-28T14:00:00Z");
const REFRESH = "1//refresh-token-SECRET-abc";
const ACCESS = "ya29.access-token-SECRET-def";
const HOST = "11111111-2222-4333-8444-555555555555";
const FAC = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

const conn = (o: Partial<Connection> = {}): Connection => ({
  id: "c1",
  facility_id: FAC,
  host_id: HOST,
  provider: "google_calendar",
  account_email: "ana.reyes@example.com",
  account_kind: null,
  calendar_id: null,
  status: "active",
  ...o,
});

async function dbWithSecret(c: Connection = conn()) {
  return new FakeDb({
    oauth_connections: [{ ...c, last_error: null, access_expires_at: null }],
    oauth_secrets: [{
      connection_id: c.id,
      ...(await encryptSecret(REFRESH, TEST_TOKEN_KEY)),
    }],
  });
}

Deno.test("scopes are least privilege, and the consent URLs ask for nothing else", () => {
  assertEquals(SCOPES.google_calendar, [
    "https://www.googleapis.com/auth/calendar.freebusy",
  ]);
  assertEquals(SCOPES.microsoft_calendar, [
    "offline_access",
    "Calendars.ReadBasic",
  ]);
  assertEquals(SCOPES.google_business, [
    "https://www.googleapis.com/auth/business.manage",
  ]);
  const g = new URL(
    consentUrl({
      provider: "google_calendar",
      clientId: "g-client",
      redirectUri: "https://fx.example.test/cb",
      state: "S",
      loginHint: "ana.reyes@example.com",
    }),
  );
  assertEquals(
    g.origin + g.pathname,
    "https://accounts.google.com/o/oauth2/v2/auth",
  );
  assertEquals(
    g.searchParams.get("scope"),
    "https://www.googleapis.com/auth/calendar.freebusy",
  );
  assertEquals(g.searchParams.get("access_type"), "offline");
  assertEquals(g.searchParams.get("prompt"), "consent");
  assertEquals(g.searchParams.get("include_granted_scopes"), "false");
  assertEquals(g.searchParams.get("login_hint"), "ana.reyes@example.com");
  assertEquals(g.searchParams.get("response_type"), "code");
  const m = new URL(
    consentUrl({
      provider: "microsoft_calendar",
      clientId: "m-client",
      redirectUri: "https://fx.example.test/cb",
      state: "S",
    }),
  );
  assertEquals(
    m.origin + m.pathname,
    "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
  );
  assertEquals(
    m.searchParams.get("scope"),
    "offline_access Calendars.ReadBasic",
  );
  assertEquals(m.searchParams.get("response_mode"), "query");
  for (const u of [g, m]) {
    assert(
      !/calendar\.readonly|Calendars\.Read(?!Basic)|\.events|ReadWrite/i.test(
        u.searchParams.get("scope") ?? "",
      ),
    );
  }
});

Deno.test("OAuth state: signed, expires, rejects tampering and unknown providers", async () => {
  const secret = "state-secret-0123456789abcdef0123";
  const s = await signState({
    user: "u1",
    host: HOST,
    provider: "google_calendar",
    exp: 2000,
  }, secret);
  assertEquals((await verifyState(s, secret, 1999))?.host, HOST);
  assertEquals(await verifyState(s, secret, 2001), null, "expired");
  assertEquals(await verifyState(s, "other-secret", 1999), null);
  const [body, sig] = s.split(".");
  assertEquals(await verifyState(`${body}x.${sig}`, secret, 1999), null);
  assertEquals(await verifyState("garbage", secret, 1), null);
  assertEquals(
    await verifyState(s, "", 1999),
    null,
    "no secret: nothing verifies",
  );
  const bad = await signState({
    user: "u1",
    host: HOST,
    provider: "dropbox" as never,
    exp: 2000,
  }, secret);
  assertEquals(await verifyState(bad, secret, 1), null);
});

Deno.test("refresh tokens are encrypted at rest (AES-GCM, fresh IV each time)", async () => {
  const a = await encryptSecret(REFRESH, TEST_TOKEN_KEY);
  const b = await encryptSecret(REFRESH, TEST_TOKEN_KEY);
  assert(
    !a.ciphertext.includes("SECRET") && a.iv !== b.iv &&
      a.ciphertext !== b.ciphertext,
  );
  assertEquals(await decryptSecret(a, TEST_TOKEN_KEY), REFRESH);
  await assertRejects(() => encryptSecret("x", btoa("short")));
  await assertRejects(() =>
    decryptSecret(a, btoa(String.fromCharCode(...Array(32).fill(9))))
  );
});

Deno.test("token endpoint: refresh and code exchange post the right form; errors never carry the body", async () => {
  const f = mockFetch([
    [
      (s) => s.url === GOOGLE_TOKEN,
      () =>
        jsonRes({
          access_token: ACCESS,
          expires_in: 3599,
          scope: SCOPES.google_calendar[0],
        }),
    ],
    [
      (s) => s.url === MS_TOKEN,
      () =>
        jsonRes({
          error: "invalid_grant",
          error_description: `bad token ${REFRESH}`,
        }, 400),
    ],
  ]);
  try {
    const t = await refreshAccessToken({
      provider: "google_calendar",
      refreshToken: REFRESH,
      clientId: "g-client",
      clientSecret: "g-secret-xyz",
    });
    assertEquals(t.access_token, ACCESS);
    const s = f.seen[0];
    assertEquals(s.method, "POST");
    assertEquals(
      s.headers.get("content-type"),
      "application/x-www-form-urlencoded",
    );
    const form = new URLSearchParams(s.body);
    assertEquals([
      form.get("grant_type"),
      form.get("refresh_token"),
      form.get("client_id"),
      form.get("client_secret"),
    ], [
      "refresh_token",
      REFRESH,
      "g-client",
      "g-secret-xyz",
    ]);
    assertEquals(form.get("scope"), null, "Google keeps the granted scope");
    const e = await assertRejects(
      () =>
        refreshAccessToken({
          provider: "microsoft_calendar",
          refreshToken: REFRESH,
          clientId: "m",
          clientSecret: "s",
        }),
      OAuthError,
    );
    assertEquals([e.status, e.code], [400, "invalid_grant"]);
    assert(
      !e.message.includes("SECRET"),
      "the error never echoes the response body",
    );
    assertEquals(
      new URLSearchParams(f.seen[1].body).get("scope"),
      "offline_access Calendars.ReadBasic",
    );
    await assertRejects(
      () =>
        exchangeCode({
          provider: "microsoft_calendar",
          code: "c",
          redirectUri: "r",
          clientId: "m",
          clientSecret: "s",
        }),
      OAuthError,
    );
    assertEquals(
      new URLSearchParams(f.seen[2].body).get("grant_type"),
      "authorization_code",
    );
  } finally {
    f.restore();
  }
});

Deno.test("Google freeBusy: POST, bearer token, one calendar, busy blocks in UTC; errors throw", async () => {
  const f = mockFetch([
    [
      (s) =>
        s.url === "https://www.googleapis.com/calendar/v3/freeBusy" &&
        s.method === "POST",
      (s) => {
        const b = JSON.parse(s.body);
        const id = b.items[0].id;
        if (id === "missing@example.com") {
          return jsonRes({
            calendars: { [id]: { errors: [{ reason: "notFound" }] } },
          });
        }
        if (id === "denied@example.com") {
          return jsonRes({ error: { code: 403 } }, 403);
        }
        return jsonRes({
          calendars: {
            [id]: {
              busy: [{
                start: "2026-12-15T15:30:00Z",
                end: "2026-12-15T16:30:00Z",
              }],
            },
          },
        });
      },
    ],
  ]);
  try {
    assertEquals(await googleBusy(ACCESS, "primary", FROM, TO), [{
      start: "2026-12-15T15:30:00.000Z",
      end: "2026-12-15T16:30:00.000Z",
    }]);
    const s = f.seen[0];
    assertEquals(s.headers.get("authorization"), `Bearer ${ACCESS}`);
    assertEquals(JSON.parse(s.body), {
      timeMin: FROM.toISOString(),
      timeMax: TO.toISOString(),
      items: [{ id: "primary" }],
    });
    const nf = await assertRejects(
      () => googleBusy(ACCESS, "missing@example.com", FROM, TO),
      ProviderError,
    );
    assertEquals(nf.reason, "google freeBusy: notFound");
    const d = await assertRejects(
      () => googleBusy(ACCESS, "denied@example.com", FROM, TO),
      ProviderError,
    );
    assertEquals(d.status, 403);
  } finally {
    f.restore();
  }
});

Deno.test("Microsoft getSchedule: busy, oof and tentative count; free and working elsewhere do not", async () => {
  const f = mockFetch([
    [
      (s) =>
        s.url === "https://graph.microsoft.com/v1.0/me/calendar/getSchedule",
      () =>
        jsonRes({
          value: [{
            scheduleItems: [
              {
                status: "busy",
                start: { dateTime: "2026-12-15T15:00:00.0000000" },
                end: { dateTime: "2026-12-15T16:00:00.0000000" },
              },
              {
                status: "oof",
                start: { dateTime: "2026-12-16T00:00:00" },
                end: { dateTime: "2026-12-17T00:00:00" },
              },
              {
                status: "tentative",
                start: { dateTime: "2026-12-18T17:00:00Z" },
                end: { dateTime: "2026-12-18T18:00:00Z" },
              },
              {
                status: "free",
                start: { dateTime: "2026-12-19T17:00:00" },
                end: { dateTime: "2026-12-19T18:00:00" },
              },
              {
                status: "workingElsewhere",
                start: { dateTime: "2026-12-20T17:00:00" },
                end: { dateTime: "2026-12-20T18:00:00" },
              },
            ],
          }],
        }),
    ],
  ]);
  try {
    const b = await msSchedule(ACCESS, "ana.reyes@example.com", FROM, TO);
    assertEquals(b, [
      { start: "2026-12-15T15:00:00.000Z", end: "2026-12-15T16:00:00.000Z" },
      { start: "2026-12-16T00:00:00.000Z", end: "2026-12-17T00:00:00.000Z" },
      { start: "2026-12-18T17:00:00.000Z", end: "2026-12-18T18:00:00.000Z" },
    ]);
    const s = f.seen[0];
    assertEquals(s.method, "POST");
    assertEquals(s.headers.get("authorization"), `Bearer ${ACCESS}`);
    assertEquals(s.headers.get("prefer"), 'outlook.timezone="UTC"');
    const body = JSON.parse(s.body);
    assertEquals(body.schedules, ["ana.reyes@example.com"]);
    assertEquals(body.availabilityViewInterval, 15);
    assertEquals(body.startTime, {
      dateTime: "2026-12-14T14:00:00",
      timeZone: "UTC",
    });
  } finally {
    f.restore();
  }
});

Deno.test("Microsoft calendarView: only start/end/showAs are read, pages are followed", async () => {
  const next =
    "https://graph.microsoft.com/v1.0/me/calendar/calendarView?$skiptoken=PAGE2";
  const f = mockFetch([
    [
      (s) => s.url === next,
      () =>
        jsonRes({
          value: [{
            showAs: "busy",
            start: { dateTime: "2026-12-16T15:00:00" },
            end: { dateTime: "2026-12-16T15:30:00" },
          }],
        }),
    ],
    [
      (s) =>
        s.url.startsWith(
          "https://graph.microsoft.com/v1.0/me/calendar/calendarView?",
        ),
      () =>
        jsonRes({
          value: [
            {
              showAs: "Busy",
              start: { dateTime: "2026-12-15T15:00:00" },
              end: { dateTime: "2026-12-15T16:00:00" },
            },
            {
              showAs: "free",
              start: { dateTime: "2026-12-15T17:00:00" },
              end: { dateTime: "2026-12-15T18:00:00" },
            },
          ],
          "@odata.nextLink": next,
        }),
    ],
  ]);
  try {
    const b = await msCalendarView(ACCESS, FROM, TO);
    assertEquals(b.map((x) => x.start), [
      "2026-12-15T15:00:00.000Z",
      "2026-12-16T15:00:00.000Z",
    ]);
    assertEquals(f.seen.length, 2);
    const q = new URL(f.seen[0].url).searchParams;
    assertEquals(
      q.get("$select"),
      "start,end,showAs",
      "never subject, attendees or body",
    );
    assertEquals(q.get("startDateTime"), FROM.toISOString());
    assert(
      f.seen.every((s) =>
        s.method === "GET" &&
        s.headers.get("authorization") === `Bearer ${ACCESS}`
      ),
    );
  } finally {
    f.restore();
  }
});

Deno.test("readBusy: a work account that getSchedule refuses (4xx) falls back to calendarView as personal; 5xx throws", async () => {
  let scheduleStatus = 403;
  const f = mockFetch([
    [
      (s) => s.url.endsWith("/getSchedule"),
      () => jsonRes({ error: {} }, scheduleStatus),
    ],
    [(s) => s.url.includes("/calendarView?"), () => jsonRes({ value: [] })],
  ]);
  try {
    const r = await readBusy(
      conn({ provider: "microsoft_calendar", account_kind: "work" }),
      ACCESS,
      FROM,
      TO,
    );
    assertEquals(r, { blocks: [], kind: "personal" });
    const p = await readBusy(
      conn({ provider: "microsoft_calendar", account_kind: "personal" }),
      ACCESS,
      FROM,
      TO,
    );
    assertEquals(p.kind, "personal");
    assertEquals(
      f.seen.filter((s) => s.url.endsWith("/getSchedule")).length,
      1,
      "personal accounts skip getSchedule",
    );
    scheduleStatus = 503;
    await assertRejects(
      () =>
        readBusy(
          conn({ provider: "microsoft_calendar", account_kind: "work" }),
          ACCESS,
          FROM,
          TO,
        ),
      ProviderError,
    );
    await assertRejects(
      () => readBusy(conn({ provider: "google_business" }), ACCESS, FROM, TO),
      ProviderError,
    );
  } finally {
    f.restore();
  }
});

Deno.test("sync: refresh (rotated token re-encrypted), read busy, replace blocks; no token text in logs", async () => {
  const db = await dbWithSecret();
  db.rpcs.replace_calendar_busy = () => 1;
  const f = mockFetch([
    [
      (s) => s.url === GOOGLE_TOKEN,
      () =>
        jsonRes({
          access_token: ACCESS,
          refresh_token: "1//rotated-SECRET-ghi",
          expires_in: 3600,
        }),
    ],
    [
      (s) => s.url.endsWith("/freeBusy"),
      () =>
        jsonRes({
          calendars: {
            primary: {
              busy: [{
                start: "2026-12-15T15:00:00Z",
                end: "2026-12-15T16:00:00Z",
              }],
            },
          },
        }),
    ],
  ]);
  const out = captureConsole();
  const t = testLog();
  try {
    assertEquals(
      await syncConnection(db.client, conn(), ENV, t.log, {
        now: FROM,
        horizonDays: 14,
      }),
      "ok",
    );
  } finally {
    out.restore();
    f.restore();
  }
  assertEquals(f.seen[1].headers.get("authorization"), `Bearer ${ACCESS}`);
  const call = db.rpcCalls.find((c) => c.name === "replace_calendar_busy")!;
  assertEquals(call.args.p_connection, "c1");
  assertEquals(call.args.p_from, FROM.toISOString());
  assertEquals(call.args.p_to, TO.toISOString());
  assertEquals(call.args.p_blocks, [{
    start: "2026-12-15T15:00:00.000Z",
    end: "2026-12-15T16:00:00.000Z",
  }]);
  const sec = db.rows("oauth_secrets")[0] as { ciphertext: string; iv: string };
  assertEquals(
    await decryptSecret(sec, TEST_TOKEN_KEY),
    "1//rotated-SECRET-ghi",
  );
  assert(
    db.rows("oauth_connections")[0].access_expires_at,
    "expiry recorded, the access token itself is never stored",
  );
  assert(!JSON.stringify(db.rows("oauth_connections")).includes("SECRET"));
  assert(!out.lines.join("\n").includes("SECRET"));
});

Deno.test("sync errors: revoked grant marks the connection 'error', keeps the blocks, logs no token text", async () => {
  const db = await dbWithSecret();
  db.rpcs.replace_calendar_busy = () => 1;
  const f = mockFetch([[
    (s) => s.url === GOOGLE_TOKEN,
    () => jsonRes({ error: "invalid_grant", error_description: REFRESH }, 400),
  ]]);
  const out = captureConsole();
  const events: unknown[] = [];
  const log = {
    debug: () => {},
    info: () => {},
    warn: (e: string, x?: unknown) => void events.push([e, x]),
    error: (e: string, x?: unknown) => void events.push([e, x]),
  };
  try {
    assertEquals(
      await syncConnection(db.client, conn(), ENV, log, { now: FROM }),
      "error",
    );
  } finally {
    out.restore();
    f.restore();
  }
  const c = db.rows("oauth_connections")[0];
  assertEquals(c.status, "error");
  assertEquals(
    c.last_error,
    "authorization failed (invalid_grant): reconnect the calendar",
  );
  assertEquals(db.rpcCalls.length, 0, "stored blocks are kept");
  assert(
    !JSON.stringify(events).includes("SECRET") &&
      !out.lines.join("\n").includes("SECRET"),
  );
  // no stored secret at all
  const empty = new FakeDb({ oauth_connections: [{ ...conn(), id: "c2" }] });
  assertEquals(
    await syncConnection(empty.client, conn({ id: "c2" }), ENV, log),
    "error",
  );
  assertEquals(
    empty.rows("oauth_connections")[0].last_error,
    "no stored authorization: reconnect the calendar",
  );
});

Deno.test("live check before booking: free, busy, or unknown when the provider fails", async () => {
  const db = await dbWithSecret();
  let mode: "free" | "busy" | "down" = "busy";
  const f = mockFetch([
    [(s) => s.url === GOOGLE_TOKEN, () => jsonRes({ access_token: ACCESS })],
    [
      (s) => s.url.endsWith("/freeBusy"),
      () =>
        mode === "down" ? jsonRes({}, 500) : jsonRes({
          calendars: {
            primary: {
              busy: mode === "busy"
                ? [{
                  start: "2026-12-15T16:30:00Z",
                  end: "2026-12-15T17:00:00Z",
                }]
                : [],
            },
          },
        }),
    ],
  ]);
  const t = testLog();
  try {
    const s = new Date("2026-12-15T16:00:00Z");
    const e = new Date("2026-12-15T16:45:00Z");
    assertEquals(await liveFree(db.client, conn(), ENV, s, e, t.log), false);
    mode = "free";
    assertEquals(await liveFree(db.client, conn(), ENV, s, e, t.log), true);
    mode = "down";
    assertEquals(await liveFree(db.client, conn(), ENV, s, e, t.log), null);
    assertEquals(t.events.at(-1)?.event, "live_freebusy_failed");
    assertEquals(await accessToken(db.client, conn(), ENV), ACCESS);
  } finally {
    f.restore();
  }
});

Deno.test("calendar-sync handler: internal secret required; syncs each connection", async () => {
  const secret = "internal-secret-0123456789abcdef-xyz";
  Deno.env.set("EVENLINE_INTERNAL_SECRET", secret);
  const db = await dbWithSecret();
  db.rows("facilities").push({
    id: FAC,
    settings: { tours: { horizon_days: 7 } },
  });
  db.rpcs.replace_calendar_busy = () => 0;
  const f = mockFetch([
    [(s) => s.url === GOOGLE_TOKEN, () => jsonRes({ access_token: ACCESS })],
    [
      (s) => s.url.endsWith("/freeBusy"),
      () => jsonRes({ calendars: { primary: { busy: [] } } }),
    ],
  ]);
  const out = captureConsole();
  try {
    assertEquals(
      (await syncHandle(
        new Request("https://fx.example.test/calendar-sync", {
          method: "POST",
        }),
        { db: db.client, env: ENV },
      )).status,
      401,
    );
    const r = await syncHandle(
      new Request("https://fx.example.test/calendar-sync", {
        method: "POST",
        headers: { "x-evenline-secret": secret },
      }),
      { db: db.client, env: ENV },
    );
    assertEquals(await r.json(), { ok: true, synced: 1, errors: 0 });
    const call = db.rpcCalls.find((c) => c.name === "replace_calendar_busy")!;
    assertEquals(
      (Date.parse(String(call.args.p_to)) -
        Date.parse(String(call.args.p_from))) / 86400000,
      7,
      "the building's horizon",
    );
  } finally {
    out.restore();
    f.restore();
  }
  assert(!out.lines.join("\n").includes("SECRET"));
});

Deno.test("calendar-oauth: start needs a member and the host or a manager; callback stores only an encrypted refresh token", async () => {
  Deno.env.set("OAUTH_STATE_SECRET", "state-secret-0123456789abcdef0123");
  Deno.env.set("GOOGLE_CLIENT_ID", "g-client");
  Deno.env.set("GOOGLE_CLIENT_SECRET", "g-secret-xyz");
  Deno.env.set("MS_CLIENT_ID", "m-client");
  Deno.env.set("MS_CLIENT_SECRET", "m-secret-xyz");
  Deno.env.set("CALENDAR_TOKEN_KEY", TEST_TOKEN_KEY);
  Deno.env.set("PUBLIC_FUNCTIONS_URL", "https://fx.example.test/functions/v1");
  Deno.env.delete("EVENLINE_CONSOLE_URL");
  const memberDb = new FakeDb({
    tour_hosts: [{
      id: HOST,
      facility_id: FAC,
      user_id: "u-ana",
      email: "ana.reyes@example.com",
    }],
  });
  memberDb.rpcs.is_facility_manager = () => false;
  const users: Record<string, string> = { good: "u-other", ana: "u-ana" };
  const whoami = (jwt: string) =>
    Promise.resolve(
      users[jwt] ? { userId: users[jwt], client: memberDb.client } : null,
    );
  const start = (jwt: string | null, body: unknown) =>
    oauthHandle(
      new Request(
        "https://fx.example.test/functions/v1/calendar-oauth?action=start",
        {
          method: "POST",
          headers: jwt
            ? {
              authorization: `Bearer ${jwt}`,
              "content-type": "application/json",
            }
            : {},
          body: JSON.stringify(body),
        },
      ),
      { whoami },
    );
  assertEquals((await start(null, {})).status, 401);
  assertEquals((await start("bad", {})).status, 401);
  assertEquals(
    (await start("good", { provider: "google_calendar", host_id: "nope" }))
      .status,
    400,
  );
  assertEquals(
    (await start("good", { provider: "google_calendar", host_id: HOST }))
      .status,
    403,
    "not the host and not a manager",
  );
  assertEquals(
    (await start("ana", {
      provider: "microsoft_calendar",
      host_id: HOST,
      account_kind: "personal",
    })).status,
    200,
    "the host connects their own",
  );
  memberDb.rpcs.is_facility_manager = () => true;
  const ok = await start("good", {
    provider: "google_calendar",
    host_id: HOST,
  });
  assertEquals(ok.status, 200);
  const { url, scopes } = await ok.json();
  assertEquals(scopes, ["https://www.googleapis.com/auth/calendar.freebusy"]);
  const consent = new URL(url);
  assertEquals(
    consent.searchParams.get("redirect_uri"),
    "https://fx.example.test/functions/v1/calendar-oauth?action=callback",
  );
  const state = consent.searchParams.get("state")!;

  const db = new FakeDb({
    tour_hosts: [{
      id: HOST,
      facility_id: FAC,
      email: "ana.reyes@example.com",
    }],
  });
  const f = mockFetch([[(s) => s.url === GOOGLE_TOKEN, (s) => {
    const form = new URLSearchParams(s.body);
    assertEquals([form.get("grant_type"), form.get("code")], [
      "authorization_code",
      "the-code",
    ]);
    return jsonRes({
      access_token: ACCESS,
      refresh_token: REFRESH,
      expires_in: 3600,
      scope: SCOPES.google_calendar[0],
    });
  }]]);
  const out = captureConsole();
  try {
    const bad = await oauthHandle(
      new Request(
        `https://fx.example.test/functions/v1/calendar-oauth?action=callback&code=x&state=${state}x`,
      ),
      { db: db.client },
    );
    assertEquals(bad.status, 400);
    const cb = await oauthHandle(
      new Request(
        `https://fx.example.test/functions/v1/calendar-oauth?action=callback&code=the-code&state=${
          encodeURIComponent(state)
        }`,
      ),
      { db: db.client },
    );
    assertEquals(cb.status, 200);
    assertStringIncludes(await cb.text(), "Connected.");
  } finally {
    out.restore();
    f.restore();
  }
  const c = db.rows("oauth_connections")[0];
  assertEquals([
    c.provider,
    c.host_id,
    c.facility_id,
    c.status,
    c.account_email,
  ], ["google_calendar", HOST, FAC, "active", "ana.reyes@example.com"]);
  const sec = db.rows("oauth_secrets")[0] as {
    ciphertext: string;
    iv: string;
    connection_id: string;
  };
  assertEquals(sec.connection_id, c.id);
  assertEquals(await decryptSecret(sec, TEST_TOKEN_KEY), REFRESH);
  assert(
    !JSON.stringify(db.tables.get("oauth_connections")).includes("SECRET"),
  );
  assert(
    !out.lines.join("\n").includes("SECRET") &&
      !out.lines.join("\n").includes("the-code"),
  );
});
