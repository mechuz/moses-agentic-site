// Staff call-offs (SPEC §3 Staffing, §5): no replacement is texted until the staff member's phone on file
// replies YES by text. A spoken "yes" on a call never counts.
//   - line-inbound: no voice step can reach the call-off confirmation (a voice request is never handled as SMS);
//   - the concierge logs every call-off unconfirmed and never confirms one;
//   - the engine (in-memory database, mocked Twilio): an unconfirmed call-off texts nobody; the text YES
//     confirms it and starts the first wave; NO cancels it and tells the scheduler.
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import {
  confirmCallOff,
  type Ctx,
  startCallOffOffers,
} from "../_shared/notify-core.ts";
import type { Contact, Facility } from "../_shared/types.ts";
import {
  daytimeZone,
  FakeDb,
  mockProviders,
  setProviderEnv,
  testLog,
} from "./fake_db.ts";

// ----------------------------------------------------------------------------------------- the voice path

const LINE_INBOUND = Deno.readTextFileSync(
  new URL("../line-inbound/index.ts", import.meta.url),
);
const CONCIERGE = Deno.readTextFileSync(
  new URL("../_shared/concierge.ts", import.meta.url),
);
const CONFIRMS = [
  "confirmCallOff(",
  "handleOfferReply(",
  "detectOfferReply(",
  "confirmed_at",
];

/** Top-level `function` declarations of a module: name -> source text up to the next declaration. */
function topLevelFunctions(src: string): Map<string, string> {
  const starts = [
    ...src.matchAll(/^(?:export\s+)?(?:async\s+)?function\s+(\w+)\s*\(/gm),
  ]
    .map((m) => ({ name: m[1], at: m.index! }));
  const out = new Map<string, string>();
  starts.forEach((f, i) =>
    out.set(f.name, src.slice(f.at, starts[i + 1]?.at ?? src.length))
  );
  return out;
}

/** Every local function reachable from `roots` by direct calls. */
function reachable(fns: Map<string, string>, roots: string[]): Set<string> {
  const seen = new Set<string>();
  const todo = roots.filter((r) => fns.has(r));
  while (todo.length) {
    const name = todo.pop()!;
    if (seen.has(name)) continue;
    seen.add(name);
    for (const m of fns.get(name)!.matchAll(/\b(\w+)\s*\(/g)) {
      if (fns.has(m[1]) && !seen.has(m[1])) todo.push(m[1]);
    }
  }
  return seen;
}

Deno.test("a voice request is never handled as an SMS (it always carries CallSid)", () => {
  const serve = LINE_INBOUND.slice(LINE_INBOUND.indexOf("Deno.serve("));
  assert(
    /const isSms\s*=[^;]*!params\.get\("CallSid"\)/.test(serve),
    "isSms must exclude requests with a CallSid",
  );
});

Deno.test("no voice step of line-inbound can reach the call-off confirmation", () => {
  const fns = topLevelFunctions(LINE_INBOUND);
  const serve = LINE_INBOUND.slice(
    LINE_INBOUND.indexOf("Deno.serve("),
    LINE_INBOUND.search(/^(?:async\s+)?function\s/m),
  );
  const steps = [...serve.matchAll(/return await (\w+)\(/g)].map((m) => m[1]);
  const voiceRoots = steps.filter((s) =>
    s !== "handleSms" && s !== "smsStatus"
  );
  for (const v of ["voiceStart", "voiceGather", "voiceWait"]) {
    assert(voiceRoots.includes(v), `${v} is a voice step`);
  }

  const voice = reachable(fns, voiceRoots);
  for (const name of voice) {
    for (const c of CONFIRMS) {
      assert(
        !fns.get(name)!.includes(c),
        `voice path ${name}() must not use ${c}`,
      );
    }
  }
  // The confirmation exists, and only the SMS webhook reaches it.
  const sms = reachable(fns, ["handleSms"]);
  const callers = [...fns].filter(([, body]) =>
    body.includes("confirmCallOff(")
  ).map(([name]) => name);
  assert(callers.length > 0, "confirmCallOff is called from line-inbound");
  for (const c of callers) {
    assert(sms.has(c), `${c}() is reached from handleSms`);
    assert(!voice.has(c), `${c}() is not reached from a voice step`);
  }
});

Deno.test("the concierge logs call-offs unconfirmed and never confirms one", () => {
  for (const c of ["confirmCallOff(", "handleOfferReply("]) {
    assert(!CONCIERGE.includes(c), `concierge must not call ${c}`);
  }
  const writes = [...CONCIERGE.matchAll(/confirmed_at\s*:\s*([^,}\s]+)/g)].map((
    m,
  ) => m[1]);
  assert(
    writes.length > 0,
    "log_call_off writes confirmed_at explicitly (the column defaults to now())",
  );
  assertEquals([...new Set(writes)], ["null"]);
});

// ----------------------------------------------------------------------------------------- the engine

setProviderEnv();
const TZ = daytimeZone();

const facility: Facility = {
  id: "fac-snf",
  org_id: "org-1",
  name: "Harbor Pines SNF (example)",
  care_type: "snf",
  timezone: TZ,
  phone: "+14235550100",
  address: null,
  active: true,
  settings: {
    staffing: {
      scheduler: { name: "Scheduler", phone: "+14235550130" },
      wave_size: 3,
      replacement_lists: { CNA: ["c-2", "c-3"] },
    },
  },
} as Facility;

function staff(id: string, phone: string): Contact {
  return {
    id,
    org_id: "org-1",
    facility_id: facility.id,
    kind: "staff",
    name: `CNA ${id}`,
    phone,
    email: null,
    relation: null,
    resident_id: null,
    staff_role: "CNA",
    has_passcode: false,
    consent_sms: true,
    sms_opted_out_at: null,
    consent_email: false,
    language: "en",
    timezone: null,
  };
}

const caller = staff("c-1", "+14235550131");

function setup() {
  const { log } = testLog();
  const db = new FakeDb({
    contacts: [
      { ...caller },
      { ...staff("c-2", "+14235550132") },
      { ...staff("c-3", "+14235550133") },
    ],
    call_offs: [{
      id: "co-1",
      org_id: "org-1",
      facility_id: facility.id,
      staff_contact_id: caller.id,
      shift_date: new Date().toISOString().slice(0, 10),
      shift: "night",
      role: "CNA",
      status: "open",
      confirmed_at: null, // logged from a call: waits for the text YES
      covered_by: null,
      offer_wave: 0,
      next_wave_at: null,
      scheduler_notified_at: null,
    }],
  });
  db.defaults.call_off_offers = {
    status: "pending",
    wave: null,
    sent_at: null,
  };
  const ctx: Ctx = { db: db.client, actor: "svc:test", log };
  return { db, ctx };
}

const texted = (calls: { body: string }[]) =>
  calls.map((c) => new URLSearchParams(c.body).get("To")).filter(Boolean)
    .sort();

Deno.test("an unconfirmed call-off texts no replacement", async () => {
  const { db, ctx } = setup();
  const p = mockProviders();
  try {
    assertEquals(await startCallOffOffers(ctx, facility, "co-1"), {
      offers: 0,
    });
    assertEquals(p.calls.length, 0);
    assertEquals(db.rows("call_off_offers").length, 0);
  } finally {
    p.restore();
  }
});

Deno.test("the staff member's text YES confirms the call-off and starts the first wave", async () => {
  const { db, ctx } = setup();
  const p = mockProviders();
  try {
    const reply = await confirmCallOff(ctx, facility, caller, "yes");
    assertStringIncludes(reply ?? "", "confirmed");
    const co = db.rows("call_offs")[0];
    assert(co.confirmed_at, "confirmed_at is set");
    assertEquals(co.status, "offered");
    assertEquals(texted(p.calls), ["+14235550132", "+14235550133"]);
    assert(
      p.calls.every((c) =>
        new URLSearchParams(c.body).get("Body")?.includes(
          "Reply YES to take it",
        )
      ),
    );
  } finally {
    p.restore();
  }
});

Deno.test("NO cancels the call-off, tells the scheduler and texts no replacement", async () => {
  const { db, ctx } = setup();
  const p = mockProviders();
  try {
    const reply = await confirmCallOff(ctx, facility, caller, "no");
    assertStringIncludes(reply ?? "", "your shift stands");
    const co = db.rows("call_offs")[0];
    assertEquals(co.confirmed_at, null);
    assertEquals(co.status, "uncovered");
    assertEquals(texted(p.calls), ["+14235550130"]);
    assertEquals(db.rows("call_off_offers").length, 0);
  } finally {
    p.restore();
  }
});

Deno.test("a YES from someone with no pending call-off confirms nothing", async () => {
  const { db, ctx } = setup();
  const p = mockProviders();
  try {
    assertEquals(
      await confirmCallOff(ctx, facility, staff("c-2", "+14235550132"), "yes"),
      null,
    );
    assertEquals(db.rows("call_offs")[0].confirmed_at, null);
    assertEquals(p.calls.length, 0);
  } finally {
    p.restore();
  }
});
