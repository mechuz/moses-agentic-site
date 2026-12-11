// Google Business Profile reviews (SPEC 6.4.7, note 8) with a mocked globalThis.fetch: list (URL, bearer token,
// pagination, stop at the last sync), the reply PUT (body, 4096-byte limit, moderation), error paths, the inbox
// upsert (drafts, one alert per new 1-3 star review), and the reviews-sync / reviews-reply handlers. Nothing here
// can hide or delete a review, and no token text reaches the logs.
import {
  assert,
  assertEquals,
  assertRejects,
  assertStringIncludes,
} from "jsr:@std/assert@1";
import type { SyncEnv } from "../_shared/calendar.ts";
import {
  GBP_BASE,
  GbpError,
  type GbpReview,
  guessLang,
  listReviews,
  putReply,
  reviewAlertText,
  upsertReviews,
} from "../_shared/gbp.ts";
import { encryptSecret, GOOGLE_TOKEN } from "../_shared/oauth.ts";
import type { Ctx } from "../_shared/notify-core.ts";
import type { Facility } from "../_shared/types.ts";
import { handle as syncHandle } from "../reviews-sync/handler.ts";
import { handle as replyHandle } from "../reviews-reply/handler.ts";
import { daytimeZone, FakeDb, setProviderEnv, testLog } from "./fake_db.ts";
import {
  captureConsole,
  jsonRes,
  mockFetch,
  type Seen,
  TEST_TOKEN_KEY,
} from "./mock_fetch.ts";

setProviderEnv();
const ACCESS = "ya29.gbp-access-SECRET-1";
const REFRESH = "1//gbp-refresh-SECRET-2";
const ENV: SyncEnv = {
  googleClientId: "g",
  googleClientSecret: "gs",
  msClientId: "m",
  msClientSecret: "ms",
  tokenKey: TEST_TOKEN_KEY,
};
const LOC = `${GBP_BASE}/accounts/1234567890/locations/987654321`;
const FAC = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const REVIEW_ID = "11111111-2222-4333-8444-555555555555";

const review = (
  id: string,
  stars: string,
  updated: string,
  extra: Partial<GbpReview> = {},
): GbpReview => ({
  reviewId: id,
  reviewer: { displayName: "Sam Example" },
  starRating: stars,
  comment: "The staff were slow to answer.",
  createTime: updated,
  updateTime: updated,
  ...extra,
});

function facility(): Facility {
  return {
    id: FAC,
    org_id: "org-1",
    name: "Riverbend Gardens (example)",
    care_type: "alf",
    timezone: daytimeZone(),
    phone: "+14235550100",
    address: null,
    active: true,
    settings: {
      reputation: {
        google: { account_id: "1234567890", location_id: "987654321" },
      },
      oncall: {
        administrator: {
          role: "administrator",
          name: "Administrator",
          phone: "+14235550112",
          email: "administrator@example.com",
        },
      },
    },
  } as Facility;
}

const isList = (s: Seen) =>
  s.method === "GET" && s.url.startsWith(`${LOC}/reviews?`);
const auth = (s: Seen) => s.headers.get("authorization") === `Bearer ${ACCESS}`;

Deno.test("listReviews: bearer token, newest-updated first, 50 a page, follows nextPageToken", async () => {
  const f = mockFetch([[isList, (s) => {
    assert(auth(s));
    const q = new URL(s.url).searchParams;
    assertEquals([q.get("pageSize"), q.get("orderBy")], [
      "50",
      "updateTime desc",
    ]);
    if (q.get("pageToken") === "P2") {
      return jsonRes({
        reviews: [review("r3", "FIVE", "2026-12-01T00:00:00Z")],
      });
    }
    return jsonRes({
      reviews: [
        review("r1", "ONE", "2026-12-08T00:00:00Z"),
        review("r2", "FOUR", "2026-12-05T00:00:00Z"),
      ],
      nextPageToken: "P2",
    });
  }]]);
  try {
    const all = await listReviews(ACCESS, "1234567890", "987654321");
    assertEquals(all.map((r) => r.reviewId), ["r1", "r2", "r3"]);
    assertEquals(f.seen.length, 2);
    assertStringIncludes(
      f.seen[0].url,
      "orderBy=updateTime%20desc",
      "spaces as %20, not +",
    );
    // since the last sync: stops at the first older review, no further pages
    f.seen.length = 0;
    const recent = await listReviews(
      ACCESS,
      "1234567890",
      "987654321",
      new Date("2026-12-06T00:00:00Z"),
    );
    assertEquals(recent.map((r) => r.reviewId), ["r1"]);
    assertEquals(f.seen.length, 1);
    // page cap
    f.seen.length = 0;
    await listReviews(ACCESS, "1234567890", "987654321", null, 1);
    assertEquals(f.seen.length, 1);
  } finally {
    f.restore();
  }
});

Deno.test("listReviews / putReply errors throw GbpError with the status only", async () => {
  const f = mockFetch([
    [
      isList,
      () =>
        jsonRes({
          error: { status: "PERMISSION_DENIED", message: `token ${ACCESS}` },
        }, 403),
    ],
    [(s) => s.method === "PUT", () => jsonRes({ error: { code: 429 } }, 429)],
  ]);
  try {
    const e = await assertRejects(
      () => listReviews(ACCESS, "1234567890", "987654321"),
      GbpError,
    );
    assertEquals([e.status, e.reason], [403, "reviews list 403"]);
    assert(!e.message.includes("SECRET"));
    const p = await assertRejects(
      () => putReply(ACCESS, "1234567890", "987654321", "r1", "Thank you."),
      GbpError,
    );
    assertEquals(p.status, 429);
  } finally {
    f.restore();
  }
});

Deno.test("putReply: PUT .../reviews/{id}/reply { comment }; over 4096 bytes is refused before calling Google", async () => {
  const f = mockFetch([[
    (s) => s.method === "PUT" && s.url === `${LOC}/reviews/r%2F1/reply`,
    (s) => {
      assert(auth(s));
      assertEquals(s.headers.get("content-type"), "application/json");
      assertEquals(JSON.parse(s.body), {
        comment: "Thank you for sharing this.",
      });
      return jsonRes({
        comment: "Thank you for sharing this.",
        updateTime: "2026-12-09T10:00:00Z",
        reviewReplyState: "PENDING_MODERATION",
      });
    },
  ]]);
  try {
    const out = await putReply(
      ACCESS,
      "1234567890",
      "987654321",
      "r/1",
      "Thank you for sharing this.",
    );
    assertEquals(out, {
      comment: "Thank you for sharing this.",
      updateTime: "2026-12-09T10:00:00Z",
      moderation: "pending",
      violation: null,
    });
    const big = "é".repeat(2049); // 4098 bytes
    const e = await assertRejects(
      () => putReply(ACCESS, "1234567890", "987654321", "r/1", big),
      GbpError,
    );
    assertEquals(e.status, 413);
    assertEquals(f.seen.length, 1, "the long reply never reached Google");
  } finally {
    f.restore();
  }
});

Deno.test("language guess and alert text", () => {
  assertEquals(
    guessLang("El personal fue muy amable con mi mamá, gracias"),
    "es",
  );
  assertEquals(guessLang("The staff were very kind to my mom"), "en");
  assertEquals(guessLang(null), "en");
  assertEquals(
    reviewAlertText(
      { name: "Riverbend Gardens" },
      2,
      "https://console.example.com/#/reputation",
    ),
    "Riverbend Gardens: new 2-star Google review. A draft reply is waiting for approval: https://console.example.com/#/reputation",
  );
});

Deno.test("upsertReviews: low stars get a draft awaiting approval and ONE alert; replies already on Google are kept", async () => {
  const db = new FakeDb({ members: [] });
  const f = mockFetch([[
    (s) => /twilio|brevo/.test(s.url),
    () => jsonRes({ sid: "SM1", messageId: "<m1@test>" }, 201),
  ]]);
  const t = testLog();
  const ctx: Ctx = { db: db.client, actor: "svc:test", log: t.log };
  try {
    const reviews = [
      review("low", "TWO", "2026-12-08T00:00:00Z"),
      review("high", "FIVE", "2026-12-07T00:00:00Z", {
        comment: "Wonderful team",
      }),
      review("answered", "ONE", "2026-12-06T00:00:00Z", {
        reviewReply: {
          comment: "We'd like to talk.",
          updateTime: "2026-12-06T02:00:00Z",
        },
      }),
      review("anon", "THREE", "2026-12-05T00:00:00Z", {
        reviewer: { isAnonymous: true },
        comment: "Muy lento el servicio, no es bueno",
      }),
      review("nostars", "STAR_RATING_UNSPECIFIED", "2026-12-04T00:00:00Z"),
    ];
    const r1 = await upsertReviews(
      ctx,
      facility(),
      reviews,
      "executive director",
    );
    assertEquals(r1, { inserted: 4, updated: 0, alerted: 2 });
    const rows = db.rows("reviews");
    const by = (id: string) => rows.find((x) => x.external_id === id)!;
    assertEquals([by("low").reply_status, by("low").rating], [
      "pending_approval",
      2,
    ]);
    assertStringIncludes(
      String(by("low").ai_draft),
      "Please call our executive director at +14235550100.",
    );
    assertEquals(by("high").reply_status, "drafted");
    assertEquals([by("answered").reply_status, by("answered").reply], [
      "posted",
      "We'd like to talk.",
    ]);
    assertEquals([by("anon").author, by("anon").lang], ["A Google user", "es"]);
    assertStringIncludes(
      String(by("anon").ai_draft),
      "Por favor llame a nuestra dirección",
    );
    const sms = f.seen.filter((s) => s.url.includes("twilio"));
    assertEquals(sms.length, 2, "one SMS per new low review");
    assertStringIncludes(
      decodeURIComponent(sms[0].body.replace(/\+/g, " ")),
      "new 2-star Google review",
    );
    // the second sync updates and never alerts again
    const r2 = await upsertReviews(
      ctx,
      facility(),
      reviews.slice(0, 2),
      "executive director",
    );
    assertEquals(r2, { inserted: 0, updated: 2, alerted: 0 });
    assertEquals(f.seen.filter((s) => s.url.includes("twilio")).length, 2);
    assert(
      !f.seen.some((s) => s.url.startsWith(GBP_BASE)),
      "storing reviews never calls Google",
    );
  } finally {
    f.restore();
  }
});

async function connectedDb(
  extra: Record<string, Record<string, unknown>[]> = {},
) {
  return new FakeDb({
    facilities: [{ ...facility() }],
    members: [],
    oauth_connections: [{
      id: "gb1",
      facility_id: FAC,
      provider: "google_business",
      status: "active",
      last_synced_at: "2026-12-07T00:00:00Z",
    }],
    oauth_secrets: [{
      connection_id: "gb1",
      ...(await encryptSecret(REFRESH, TEST_TOKEN_KEY)),
    }],
    ...extra,
  });
}

Deno.test("reviews-sync: internal secret, refresh token, reads since the last sync less a day, marks errors", async () => {
  const secret = "internal-secret-0123456789abcdef-xyz";
  Deno.env.set("EVENLINE_INTERNAL_SECRET", secret);
  const db = await connectedDb();
  let listStatus = 200;
  const f = mockFetch([
    [(s) => s.url === GOOGLE_TOKEN, (s) => {
      assertEquals(new URLSearchParams(s.body).get("refresh_token"), REFRESH);
      return jsonRes({ access_token: ACCESS });
    }],
    [isList, (s) => {
      assert(auth(s));
      return listStatus === 200
        ? jsonRes({
          reviews: [
            review("r1", "FOUR", "2026-12-08T00:00:00Z"),
            review("old", "ONE", "2026-12-01T00:00:00Z"),
          ],
        })
        : jsonRes({}, listStatus);
    }],
  ]);
  const out = captureConsole();
  const pack = () =>
    Promise.resolve(
      {
        emergency_rules: { administrator_title: "Executive Director" },
      } as never,
    );
  const req = (h: Record<string, string> = {}) =>
    new Request("https://fx.example.test/reviews-sync", {
      method: "POST",
      headers: h,
    });
  try {
    assertEquals(
      (await syncHandle(req(), { db: db.client, env: ENV, pack })).status,
      401,
    );
    const ok = await (await syncHandle(req({ "x-evenline-secret": secret }), {
      db: db.client,
      env: ENV,
      pack,
    })).json();
    assertEquals(ok, {
      ok: true,
      facilities: 1,
      inserted: 1,
      updated: 0,
      alerted: 0,
      errors: 0,
    });
    assertEquals(
      db.rows("reviews").map((r) => r.external_id),
      ["r1"],
      "stopped at the review older than the last sync less a day",
    );
    assert(
      db.rows("oauth_connections")[0].last_synced_at !== "2026-12-07T00:00:00Z",
    );
    listStatus = 403;
    const bad = await (await syncHandle(req({ "x-evenline-secret": secret }), {
      db: db.client,
      env: ENV,
      pack,
    })).json();
    assertEquals(bad.errors, 1);
    assertEquals(db.rows("oauth_connections")[0].status, "error");
    assertEquals(
      db.rows("oauth_connections")[0].last_error,
      "Reviews could not be read: reconnect the Business Profile if this continues.",
    );
  } finally {
    out.restore();
    f.restore();
  }
  assert(!out.lines.join("\n").includes("SECRET"));
});

Deno.test("reviews-reply: only an approved, safe reply from a manager is posted", async () => {
  const base = {
    id: REVIEW_ID,
    facility_id: FAC,
    source: "google",
    external_id: "g-review-1",
    reply:
      "Thank you for sharing this. Please call our executive director at +14235550100. — Riverbend Gardens",
    reply_status: "approved",
    approved_by: "u-admin",
  };
  const memberDb = new FakeDb({ reviews: [{ ...base }] });
  memberDb.rpcs.is_facility_manager = () => true;
  const db = await connectedDb({
    reviews: [{ ...base }],
    residents: [{ facility_id: FAC, name: "Margaret Holloway" }],
    contacts: [{ facility_id: FAC, kind: "family", name: "Dana Example" }],
  });
  const whoami = (jwt: string) =>
    Promise.resolve(
      jwt === "mgr" ? { userId: "u-admin", client: memberDb.client } : null,
    );
  const f = mockFetch([
    [(s) => s.url === GOOGLE_TOKEN, () => jsonRes({ access_token: ACCESS })],
    [
      (s) => s.method === "PUT" && s.url === `${LOC}/reviews/g-review-1/reply`,
      (s) => {
        assert(auth(s));
        assertEquals(
          JSON.parse(s.body).comment,
          memberDb.rows("reviews")[0].reply,
        );
        return jsonRes({ comment: "x", updateTime: "2026-12-09T10:00:00Z" });
      },
    ],
  ]);
  const post = (jwt: string | null, id = REVIEW_ID) =>
    replyHandle(
      new Request("https://fx.example.test/reviews-reply", {
        method: "POST",
        headers: jwt ? { authorization: `Bearer ${jwt}` } : {},
        body: JSON.stringify({ review_id: id }),
      }),
      { db: db.client, env: ENV, whoami },
    );
  const out = captureConsole();
  try {
    assertEquals((await post(null)).status, 401);
    assertEquals((await post("mgr", "not-a-uuid")).status, 400);
    const r = memberDb.rows("reviews")[0];
    r.reply_status = "pending_approval";
    assertEquals((await post("mgr")).status, 409, "not approved yet");
    r.reply_status = "approved";
    r.reply =
      "We're so sorry your mother's medication in room 12 was late on 12/3. Call +44 20 555 0150. — Margaret Holloway's team";
    const unsafe = await post("mgr");
    assertEquals(unsafe.status, 422);
    const { problems } = await unsafe.json();
    assertEquals(problems.length, 6);
    assertEquals(f.seen.length, 0, "an unsafe reply never reaches Google");
    r.reply = base.reply;
    memberDb.rpcs.is_facility_manager = () => false;
    assertEquals((await post("mgr")).status, 403);
    memberDb.rpcs.is_facility_manager = () => true;
    const ok = await post("mgr");
    assertEquals(ok.status, 200);
    assertEquals(await ok.json(), { ok: true, moderation: null });
    assertEquals(db.rows("reviews")[0].reply_status, "posted");
    assertEquals(
      db.rows("reviews")[0].google_update_time,
      "2026-12-09T10:00:00Z",
    );
  } finally {
    out.restore();
    f.restore();
  }
  assert(!out.lines.join("\n").includes("SECRET"));
});
