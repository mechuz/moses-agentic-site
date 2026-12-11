// iCalendar (SPEC 3.8): RFC 5545 output (CRLF, 75-octet UTF-8-safe folding, TEXT escaping), the prospect file and
// staff feed entries, the signed tour-ics link, and the tour-ics / tour-feed handlers (FakeDb, no network).
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import {
  buildIcs,
  feedEvent,
  icsFold,
  icsLink,
  icsText,
  icsUtc,
  prospectEvent,
  verifyIcsLink,
} from "../_shared/ics.ts";
import { sha256Hex } from "../_shared/oauth.ts";
import { handle as icsHandle } from "../tour-ics/handler.ts";
import { feedToken, handle as feedHandle } from "../tour-feed/handler.ts";
import { FakeDb } from "./fake_db.ts";

const START = Date.UTC(2026, 11, 15, 16, 0); // Tue Dec 15 2026 10:00 CST
const END = START + 45 * 60000;
const STAMP = Date.UTC(2026, 11, 9, 12, 0);
const TOUR = "6f1c2d3e-4a5b-4c6d-8e7f-0123456789ab";
const enc = new TextEncoder();

Deno.test("ICS text escaping and UTC stamps", () => {
  assertEquals(icsText("a\\b;c,d\ne\r\nf"), "a\\\\b\\;c\\,d\\ne\\nf");
  assertEquals(icsText(null), "");
  assertEquals(icsUtc(START), "20261215T160000Z");
});

Deno.test("ICS folding: 75 octets per line, continuation starts with a space, never splits a UTF-8 character", () => {
  const long = "DESCRIPTION:" + "x".repeat(200);
  const lines = icsFold(long).split("\r\n");
  assert(lines.length > 1);
  for (const l of lines) {
    assert(enc.encode(l).length <= 75, String(enc.encode(l).length));
  }
  assert(lines.slice(1).every((l) => l.startsWith(" ")));
  assertEquals(lines.map((l, i) => (i ? l.slice(1) : l)).join(""), long);
  const es = "SUMMARY:" +
    "Visita en la residencia: mañana, café y señales ".repeat(4) + "😀✓";
  const f = icsFold(es).split("\r\n");
  for (const l of f) {
    assert(enc.encode(l).length <= 75);
    assert(!l.includes("�"));
  }
  assertEquals(
    f.map((l, i) => (i ? l.slice(1) : l)).join(""),
    es,
    "unfolds to the original",
  );
  assertEquals(icsFold("SHORT:1"), "SHORT:1");
});

Deno.test("prospect confirmation file: PUBLISH, stable UID, SEQUENCE, CRLF, the SPEC wording", () => {
  const ev = prospectEvent({
    uid: `tour-${TOUR}@mosesagentic.com`,
    sequence: 2,
    dtstamp: STAMP,
    start: START,
    end: END,
    noun: "tour",
    facility: "Riverbend Gardens",
    address: "100 Demo Way, Springfield",
    hostFirst: "Ana",
    linePhone: "+14235550100",
  });
  const ics = buildIcs([ev], { method: "PUBLISH" });
  assert(ics.endsWith("\r\n"));
  assert(!/[^\r]\n/.test(ics), "every line ends in CRLF");
  const lines = ics.split("\r\n");
  assertEquals(lines.slice(0, 5), [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Moses Agentic//Family Concierge//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
  ]);
  for (
    const l of [
      `UID:tour-${TOUR}@mosesagentic.com`,
      "SEQUENCE:2",
      "DTSTAMP:20261209T120000Z",
      "DTSTART:20261215T160000Z",
      "DTEND:20261215T164500Z",
      "SUMMARY:Tour at Riverbend Gardens",
      "LOCATION:100 Demo Way\\, Springfield",
      "DESCRIPTION:Hosted by Ana. To change or cancel\\, text +14235550100.",
      "STATUS:CONFIRMED",
    ]
  ) assert(lines.includes(l), l);
  assert(
    !ics.includes("REFRESH-INTERVAL"),
    "no feed hints in a single-event file",
  );
  assertStringIncludes(
    buildIcs([{ ...ev, status: "cancelled" }]),
    "STATUS:CANCELLED",
  );
});

Deno.test("staff feed entries: 'Tour: Pat D.', building or Virtual tour, console link, refresh hints, no METHOD", () => {
  const ics = buildIcs([
    feedEvent({
      uid: "tour-a@mosesagentic.com",
      start: START,
      end: END,
      leadLabel: "Pat D.",
      facility: "Riverbend Gardens",
      consoleUrl: "https://console.example.com/app/",
    }),
    feedEvent({
      uid: "tour-b@mosesagentic.com",
      start: START,
      end: END,
      leadLabel: "Lee K.",
      facility: "Riverbend Gardens",
      virtual: true,
      consoleUrl: "https://console.example.com/app",
      cancelled: true,
    }),
  ], { calname: "Tours · Riverbend Gardens · Family Concierge", feed: true });
  const lines = ics.replace(/\r\n /g, "").split("\r\n");
  assert(lines.includes("SUMMARY:Tour: Pat D."));
  assert(lines.includes("LOCATION:Riverbend Gardens"));
  assert(lines.includes("LOCATION:Virtual tour"));
  assert(
    lines.includes(
      "DESCRIPTION:Booked by Family Concierge. Details: https://console.example.com/app/#/tours",
    ),
  );
  assert(lines.includes("REFRESH-INTERVAL;VALUE=DURATION:PT1H"));
  assert(lines.includes("X-PUBLISHED-TTL:PT1H"));
  assert(
    lines.includes("X-WR-CALNAME:Tours · Riverbend Gardens · Family Concierge"),
  );
  assert(lines.includes("STATUS:CANCELLED"));
  assert(!ics.includes("METHOD:"), "never METHOD in a subscription feed");
  assert(!/\+1\d{10}|555-01/.test(ics), "no phone numbers in the staff feed");
});

Deno.test("signed tour-ics link: verifies, expires 7 days after the tour, rejects tampering", async () => {
  const secret = "test-ics-secret";
  const link = await icsLink(
    "https://functions.example.test/functions/v1/",
    TOUR,
    START,
    secret,
  );
  assert(
    link.startsWith(
      `https://functions.example.test/functions/v1/tour-ics?id=${TOUR}&exp=`,
    ),
  );
  const u = new URL(link);
  const exp = Number(u.searchParams.get("exp"));
  assertEquals(exp, Math.floor(START / 1000) + 7 * 86400);
  assertEquals(await verifyIcsLink(u, secret, exp - 1), TOUR);
  assertEquals(await verifyIcsLink(u, secret, exp + 1), null, "expired");
  assertEquals(await verifyIcsLink(u, "other-secret", exp - 1), null);
  const bad = new URL(link);
  bad.searchParams.set("exp", String(exp + 86400));
  assertEquals(
    await verifyIcsLink(bad, secret, exp - 1),
    null,
    "a later exp breaks the signature",
  );
  const other = new URL(
    link.replace(TOUR, "6f1c2d3e-4a5b-4c6d-8e7f-0123456789ac"),
  );
  assertEquals(await verifyIcsLink(other, secret, exp - 1), null);
  // the signature is compared exactly as icsLink writes it (lower-case hex), and no secret means no valid link
  const upper = new URL(link);
  upper.searchParams.set(
    "sig",
    (upper.searchParams.get("sig") ?? "").toUpperCase(),
  );
  assertEquals(
    await verifyIcsLink(upper, secret, exp - 1),
    null,
    "upper-case sig",
  );
  assertEquals(await verifyIcsLink(u, "", exp - 1), null, "empty secret");
});

Deno.test("tour-ics handler: 403 for a bad link, the event file for a good one", async () => {
  const secret = "test-ics-secret";
  const db = new FakeDb({
    tours: [{
      id: TOUR,
      facility_id: "f1",
      host_id: "h1",
      at: new Date(START).toISOString(),
      duration_minutes: 45,
      type: "in_person",
      status: "scheduled",
      ical_uid: `tour-${TOUR}@mosesagentic.com`,
      ical_sequence: 1,
      updated_at: new Date(STAMP).toISOString(),
    }],
    facilities: [{
      id: "f1",
      name: "Riverbend Gardens",
      phone: "+14235550100",
      address: null,
    }],
    tour_hosts: [{ id: "h1", name: "Ana Reyes" }],
  });
  const link = await icsLink(
    "https://functions.example.test/functions/v1",
    TOUR,
    START,
    secret,
  );
  const now = Math.floor(STAMP / 1000);
  const ok = await icsHandle(new Request(link), { db: db.client, secret, now });
  assertEquals(ok.status, 200);
  assertStringIncludes(ok.headers.get("content-type") ?? "", "text/calendar");
  const body = await ok.text();
  assertStringIncludes(body, "SEQUENCE:1\r\n");
  assertStringIncludes(
    body,
    "DESCRIPTION:Hosted by Ana. To change or cancel\\, text +14235550100.",
  );
  assertEquals(
    (await icsHandle(new Request(link.replace(/sig=../, "sig=00")), {
      db: db.client,
      secret,
      now,
    })).status,
    403,
  );
  assertEquals(
    (await icsHandle(new Request(link), {
      db: db.client,
      secret,
      now: now + 60 * 86400,
    })).status,
    403,
  );
  assertEquals(
    (await icsHandle(new Request(link, { method: "POST" }), {
      db: db.client,
      secret,
      now,
    })).status,
    405,
  );
});

Deno.test("tour-feed handler: token from the path or query; unknown or revoked tokens 404", async () => {
  const token = "A".repeat(40);
  assertEquals(
    feedToken(
      new URL(`https://x.example.test/functions/v1/tour-feed/${token}.ics`),
    ),
    token,
  );
  assertEquals(
    feedToken(
      new URL(`https://x.example.test/functions/v1/tour-feed?token=${token}`),
    ),
    token,
  );
  assertEquals(
    feedToken(
      new URL("https://x.example.test/functions/v1/tour-feed/short.ics"),
    ),
    null,
  );
  const hash = await sha256Hex(token);
  const db = new FakeDb({
    calendar_feeds: [{
      id: "c1",
      token_hash: hash,
      scope: "building",
      revoked_at: null,
    }],
  });
  db.rpcs.tour_feed_events = (args) => {
    assertEquals(args.p_token_hash, hash);
    return [{
      tour_id: TOUR,
      ical_uid: `tour-${TOUR}@mosesagentic.com`,
      ical_sequence: 0,
      starts_at: new Date(START).toISOString(),
      ends_at: new Date(END).toISOString(),
      status: "scheduled",
      tour_type: "in_person",
      lead_label: "Pat D.",
      facility_id: "f1",
      facility_name: "Riverbend Gardens",
      updated_at: new Date(STAMP).toISOString(),
    }];
  };
  const r = await feedHandle(
    new Request(`https://x.example.test/functions/v1/tour-feed/${token}.ics`),
    { db: db.client, consoleUrl: "https://console.example.com" },
  );
  assertEquals(r.status, 200);
  const body = await r.text();
  assertStringIncludes(body, "SUMMARY:Tour: Pat D.");
  assertStringIncludes(
    body,
    "X-WR-CALNAME:Tours · Riverbend Gardens · Family Concierge",
  );
  assertEquals(
    (await feedHandle(
      new Request(
        `https://x.example.test/functions/v1/tour-feed/${"B".repeat(40)}.ics`,
      ),
      { db: db.client },
    )).status,
    404,
  );
  db.rows("calendar_feeds")[0].revoked_at = new Date().toISOString();
  assertEquals(
    (await feedHandle(
      new Request(`https://x.example.test/functions/v1/tour-feed/${token}.ics`),
      { db: db.client },
    )).status,
    404,
  );
});
