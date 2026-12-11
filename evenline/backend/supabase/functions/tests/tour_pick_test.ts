// A reply that only picks from the tour times just offered (SPEC 3.8), and an opt-out with a tour booked (SPEC 3.8.4):
//   - tourPick gives the same answer as the demo's for every case in evenline/tests/tour-picks.json;
//   - with the last reply's offer stored (messages.meta.tour_offer), "sí 2" / "si 2" / "la 2" book slot 2 with the host
//     it was offered with and never page (the "SI" shorthand reads only the start of the whole message);
//   - "1 or 2" asks which and stores the two; "the earlier one" / "either" then book; "either 1 or 2 is fine" takes
//     the first named and says so; "2 people" is a head-count, not a time; anything more than a pick is read whole;
//   - a pick with a tail ("si 2 porfa", "sí 2 :(") is the pick; a pick and then a clause ("sí 2, mi mamá se cayó ayer")
//     books the pick, keeps the message on the tour's notes and is never less urgent than the clause alone; a danger
//     beside the pick ("si 2 she is not breathing") is read by its own detector;
//   - an opt-out with a tour booked keeps the tour and gives staff the keyword and the absolute date.
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { handleTurn, type TurnInput } from "../_shared/concierge.ts";
import type { Ctx } from "../_shared/notify-core.ts";
import { alertOptOutWithTour } from "../_shared/tour-line.ts";
import { tourPick, type TourPickOpts, tourText } from "../_shared/tours.ts";
import { clinicalReply } from "../_shared/safety.ts";
import type {
  CarePack,
  Contact,
  Conversation,
  Facility,
} from "../_shared/types.ts";
import {
  daytimeZone,
  FakeDb,
  mockProviders,
  setProviderEnv,
  testLog,
} from "./fake_db.ts";

setProviderEnv();
Deno.env.set("ANTHROPIC_API_KEY", "test-key");
Deno.env.set("ANTHROPIC_MODEL", "test-model");

const CASES = JSON.parse(
  Deno.readTextFileSync(
    new URL("../../../../tests/tour-picks.json", import.meta.url),
  ),
) as {
  ats: number[];
  cases: {
    t: string;
    two?: [number, number];
    opts?: TourPickOpts;
    want: Record<string, unknown> | null;
  }[];
};

Deno.test("tourPick: the same answer as the demo for every shared case (tour-picks.json)", () => {
  assert(CASES.cases.length >= 70);
  for (const c of CASES.cases) {
    const p = tourPick(c.t, CASES.ats, c.two ?? null, c.opts) as
      | Record<string, unknown>
      | null;
    const got = p && c.want
      ? Object.fromEntries(Object.keys(c.want).map((k) => [k, p[k]]))
      : p;
    assertEquals(
      got,
      c.want,
      `${JSON.stringify(c.t)} ${JSON.stringify(c.two ?? "")} ${JSON.stringify(c.opts ?? "")}`,
    );
  }
});

const facility = (): Facility => ({
  id: "fac-tp",
  org_id: "org-1",
  name: "Harbor Pines (example)",
  care_type: "alf",
  timezone: daytimeZone(),
  phone: "+14235550100",
  address: null,
  active: true,
  settings: {
    oncall: {
      charge_nurse: {
        role: "charge_nurse",
        name: "Charge nurse",
        phone: "+14235550141",
      },
      administrator: {
        role: "administrator",
        name: "Administrator",
        phone: "+14235550142",
      },
    },
  },
} as Facility);

const pack = {
  care_type: "alf",
  name: "Assisted living",
  vocabulary: {
    term: "resident",
    term_plural: "residents",
    home: "community",
    admission: "move-in",
    family: "family",
  },
  departments: ["Front Desk", "Nursing", "Administration", "Sales"],
  stages: ["inquiry", "tour_scheduled"],
  intents: {
    emergency: "Nursing",
    clinical_question: "Nursing",
    general_question: "Front Desk",
    tour_request: "Sales",
    other: "Front Desk",
  },
  levels_of_care: [],
  payers: [],
  compliance: [],
  emergency_rules: {
    clinical_department: "Nursing",
    page_roles: ["charge_nurse", "administrator"],
    elopement_protocol: false,
    advise_911: true,
    allegation_department: "Administration",
    allegation_page_roles: ["administrator"],
  },
} as unknown as CarePack;

const contact = (language = "en"): Contact => ({
  id: "ct-tp",
  org_id: "org-1",
  facility_id: "fac-tp",
  kind: "prospect",
  name: "Robin Example",
  phone: "+14235550161",
  email: null,
  relation: null,
  resident_id: null,
  staff_role: null,
  has_passcode: false,
  consent_sms: true,
  sms_opted_out_at: null,
  consent_email: false,
  language,
  timezone: null,
} as unknown as Contact);

const conversation = (language = "en"): Conversation => {
  const now = new Date().toISOString();
  return {
    id: "conv-tp",
    org_id: "org-1",
    facility_id: "fac-tp",
    channel: "sms",
    contact_id: "ct-tp",
    started_at: now,
    ended_at: null,
    last_message_at: now,
    intent: "tour_request",
    language,
    handled_by: "ai",
    status: "open",
    external_ref: null,
    verified_at: null,
    awaiting_passcode: false,
    passcode_attempts: 0,
  } as Conversation;
};

const HOUR = 3600_000;
const T0 = Math.ceil((Date.now() + 26 * HOUR) / HOUR) * HOUR; // whole hours, more than a day ahead
const SLOTS = [T0, T0 + 3 * HOUR, T0 + 24 * HOUR];
const HOSTS = ["h1", "h2", "h1"];
const iso = (ms: number) => new Date(ms).toISOString();
/** The open times the database returns: each offered time is open with both hosts. */
const open = () =>
  SLOTS.flatMap((at) =>
    ["h1", "h2"].map((h) => ({
      starts_at: iso(at),
      ends_at: iso(at + 45 * 60_000),
      host_id: h,
      host_name: h === "h1" ? "Dana Whitfield" : "Lee Park",
    }))
  );

/** A screen that finds nothing (the second net is a model call; it answers OK). */
const OK_SCREEN = {
  id: "msg_test",
  model: "test",
  stop_reason: "end_turn",
  content: [{ type: "text", text: "OK" }],
};
/** The model's own answer to a general question (the screen reads it as nothing found too). */
const ANSWER = (lang: string) => ({
  id: "msg_test",
  model: "test",
  stop_reason: "end_turn",
  content: [{
    type: "text",
    text: JSON.stringify({
      reply: lang === "es" ? "Gracias, lo anoté." : "Thanks, I've noted that.",
      intent: "general_question",
      sentiment: 0.2,
      confidence: 0.95,
      language: lang,
      needs_passcode: false,
      end_conversation: false,
      summary: "s",
    }),
  }],
});

async function turn(
  text: string,
  o: {
    two?: [number, number] | null;
    offer?: boolean;
    lang?: string;
    mode?: "interleave" | "stale";
    /** the booked tour is a row, so its notes can be read back */
    row?: boolean;
    /** the model answers (a general question) instead of only screening */
    answer?: boolean;
  } = {},
) {
  // interleave: a reply with no offer came after it ("where do I park?"); stale: the first time has passed.
  const offer = o.offer === false ? null : {
    slots: SLOTS.map((at, i) => ({
      at: o.mode === "stale" && i === 0 ? Date.now() - 2 * HOUR : at,
      host: HOSTS[i],
    })),
    ...(o.two ? { two: o.two } : {}),
  };
  const lang = o.lang ?? "en";
  const db = new FakeDb({
    contacts: [{ ...contact(lang) }],
    conversations: [{ ...conversation(lang) }],
    members: [],
    device_tokens: [],
    knowledge: [],
    tour_hosts: [{ id: "h1", facility_id: "fac-tp", active: true }, {
      id: "h2",
      facility_id: "fac-tp",
      active: true,
    }],
    leads: [],
    tours: [],
    messages: [
      {
        id: "m0",
        conversation_id: "conv-tp",
        author: "ai",
        body: "I have ... Which works?",
        created_at: new Date(Date.now() - 60_000).toISOString(),
        meta: {
          intent: "tour_request",
          ...(offer ? { tour_offer: offer } : {}),
        },
      },
      ...(o.mode === "interleave"
        ? [{
          id: "m1",
          conversation_id: "conv-tp",
          author: "ai",
          body: "Parking is free, right by the front door.",
          created_at: new Date(Date.now() - 30_000).toISOString(),
          meta: { intent: "general_question" },
        }]
        : []),
    ],
  });
  db.defaults.cases = {
    number: 301,
    status: "new",
    created_at: new Date().toISOString(),
    sla_due_at: new Date(Date.now() + 86400000).toISOString(),
  };
  db.defaults.messages = { created_at: new Date().toISOString() };
  db.defaults.leads = { id: "lead-1" };
  db.rpcs.open_tour_slots = () => open();
  db.rpcs.book_tour_slot = (_args, d) => {
    if (o.row) d.rows("tours").push({ id: "tour-new", notes: null });
    return "tour-new";
  };
  const { log } = testLog();
  const providers = mockProviders();
  const providerFetch = globalThis.fetch;
  const modelCalls: { messages: { content: unknown }[] }[] = [];
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string"
      ? input
      : input instanceof URL
      ? input.href
      : input.url;
    if (!url.startsWith("https://api.anthropic.com/")) {
      return providerFetch(input, init);
    }
    modelCalls.push(JSON.parse(String(init?.body ?? "{}")));
    return Promise.resolve(
      new Response(JSON.stringify(o.answer ? ANSWER(lang) : OK_SCREEN), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
  }) as typeof fetch;
  try {
    const input: TurnInput = {
      db: db.client,
      log,
      facility: facility(),
      pack,
      conversation: conversation(lang),
      contact: contact(lang),
      channel: "sms",
      text,
      callerPhone: "+14235550161",
      externalRef: `SM-${crypto.randomUUID()}`,
      deadline: Date.now() + 11_500,
    };
    const result = await handleTurn(input);
    await new Promise((r) => setTimeout(r, 30));
    const booked = db.rpcCalls.filter((c) => c.name === "book_tour_slot");
    const lastAi = db.rows("messages").filter((m) => m.author === "ai").at(
      -1,
    ) as
      | { meta?: { tour_offer?: { slots?: unknown[]; two?: number[] } } }
      | undefined;
    return { db, result, booked, modelCalls, lastAi };
  } finally {
    providers.restore();
  }
}

const p1 = (r: Awaited<ReturnType<typeof turn>>) =>
  r.result.action === "emergency" ||
  r.db.rows("cases").some((c) => c.priority === 1);

Deno.test("a whole-message pick books the offered slot with its host and never pages, in EN and ES", async () => {
  for (
    const [t, lang] of [
      ["2", "en"],
      ["#2", "en"],
      ["two", "en"],
      ["yes 2", "en"],
      ["2 please", "en"],
      ["not 1, 2", "en"],
      ["the 2nd one", "en"],
      ["sí 2", "es"],
      ["si 2", "es"],
      ["SI 2", "en"],
      ["sí, 2", "es"],
      ["si 2 por favor", "es"],
      ["la 2", "es"],
      ["el segundo", "es"],
      ["sí, la 2", "es"],
      ["Sí, la 2.", "es"],
    ]
  ) {
    const r = await turn(t, { lang });
    assertEquals(r.booked.length, 1, `${t}: ${r.result.reply}`);
    assertEquals(r.booked[0].args.p_at, iso(SLOTS[1]), t);
    assertEquals(
      r.booked[0].args.p_host,
      "h2",
      `${t}: the host it was offered with`,
    );
    assert(!p1(r), `${t}: paged`);
    assertStringIncludes(
      r.result.reply,
      lang === "es" ? "con Lee" : "with Lee",
      t,
    );
  }
});

Deno.test("anything more than a pick is read whole: 'si 2 rm 214' and 'SI with plan' are P1; no offer, 'si 2' is P1", async () => {
  for (const t of ["si 2 rm 214", "SI with plan", "si 2 she has a plan"]) {
    const r = await turn(t);
    assert(p1(r), `${t}: not a P1`);
    assertEquals(r.booked.length, 0, t);
  }
  const bare = await turn("si 2", { offer: false });
  assert(p1(bare), "'si 2' with no offer is no longer the shorthand");
  assertEquals(bare.booked.length, 0);
});

Deno.test("the offer kept but not live (a reply in between): 'sí 2' is still a pick, never the SI page; a passed time leaves the rest live", async () => {
  for (const mode of ["interleave", "stale"] as const) {
    for (const t of ["sí 2", "si 2", "sí, 2", "si 2 por favor", "Sí 2:00 pm"]) {
      const r = await turn(t, { lang: "es", mode });
      assert(!p1(r), `${mode} ${t}: paged`);
      // stale: the first time has passed, the second is still ahead, so a pick of 2 books it (as in the demo, finding
      // 10); a clock time is never a pick; interleave: a reply came in between, nothing is booked from it.
      assertEquals(
        r.booked.length,
        mode === "stale" && !/:/.test(t) ? 1 : 0,
        `${mode} ${t}: ${r.result.reply}`,
      );
    }
    if (mode === "stale") {
      // the time that has passed is not booked, and is never the SI page
      const gone = await turn("sí 1", { lang: "es", mode });
      assert(!p1(gone), "stale sí 1: paged");
      assertEquals(gone.booked.length, 0, `stale sí 1: ${gone.result.reply}`);
    }
    // anything more than a pick is still read whole
    const sh = await turn("si 2 rm 214", { mode });
    assert(p1(sh), `${mode}: 'si 2 rm 214' is not a P1`);
  }
  // no offer at all: "si 2" is the shorthand, as before
  const none = await turn("si 2", { offer: false });
  assert(p1(none), "no offer: 'si 2' is the shorthand");
});

Deno.test("'1 or 2' asks which and stores the two; the next reply picks from them; 'either' takes the first named", async () => {
  const ask = await turn("1 or 3");
  assertEquals(ask.booked.length, 0);
  assert(
    /^Which one would you like: .+ \(1\) or .+ \(3\)\?$/.test(ask.result.reply),
    ask.result.reply,
  );
  assertEquals(ask.lastAi?.meta?.tour_offer?.two, [0, 2]);
  for (
    const [t, want] of [
      ["the earlier one", 0],
      ["the later one", 2],
      ["the first", 0],
      ["the second", 2],
      ["3", 2],
    ] as const
  ) {
    const r = await turn(t, { two: [0, 2] });
    assertEquals(
      r.booked[0]?.args.p_at,
      iso(SLOTS[want]),
      `${t}: ${r.result.reply}`,
    );
    assert(!/took the first/.test(r.result.reply), t);
  }
  const anyCases: [string, [number, number] | null, number][] = [
    ["either", [0, 2], 0],
    ["whichever", [2, 0], 2],
    ["either 1 or 2 is fine", null, 0],
    ["1 or 2 works", null, 0],
    ["whichever", null, 0],
    ["either 3 or 1", null, 2],
  ];
  for (const [t, two, first] of anyCases) {
    const r = await turn(t, { two });
    assertEquals(
      r.booked[0]?.args.p_at,
      iso(SLOTS[first]),
      `${t}: ${r.result.reply}`,
    );
    assert(
      r.result.reply.startsWith(tourText.tookFirst({ lang: "en" }) + " "),
      `${t}: ${r.result.reply}`,
    );
  }
  const es = await turn("uno o dos", { lang: "es" });
  assert(
    /^¿Cuál prefiere: .+ \(1\) o .+ \(2\)\?$/.test(es.result.reply),
    es.result.reply,
  );
  const cual = await turn("cualquiera", { lang: "es" });
  assert(
    cual.result.reply.startsWith(
      "Como cualquiera le funciona, tomé el primero. ",
    ),
    cual.result.reply,
  );
});

Deno.test("a position turned down is never booked; a no then a pick, a polite tail, an emoji or a wish books the position named", async () => {
  for (
    const t of [
      "not the first one",
      "not the second one",
      "not the third one",
      "not the last one",
      "not the 1st one",
      "not the first one please",
      "not the first two",
      "not 1",
      "1 doesn't work",
      "la primera no",
      "no la primera",
    ]
  ) {
    const r = await turn(t);
    assertEquals(r.booked.length, 0, `${t}: ${r.result.reply}`);
    assert(!p1(r), `${t}: paged`);
  }
  for (
    const [t, want] of [
      ["no the second one", 1],
      ["no, the second one", 1],
      ["not the first, the second", 1],
      ["2 is fine with me", 1],
      ["1 would be perfect", 0],
      ["1 please and thank you", 0],
      ["I'd like 1", 0],
      ["2 👍", 1],
      ["2 :)", 1],
      ["1 or 1", 0],
    ] as const
  ) {
    const r = await turn(t);
    assertEquals(
      r.booked[0]?.args.p_at,
      iso(SLOTS[want]),
      `${t}: ${r.result.reply}`,
    );
    assert(!p1(r), `${t}: paged`);
  }
  for (
    const [t, n] of [["2 adults and 1 kid", 3], ["2 adults, 1 child", 3], [
      "me + 1",
      2,
    ], ["me and 1 more", 2]] as const
  ) {
    const r = await turn(t);
    assertEquals(r.booked.length, 0, t);
    assert(
      r.result.reply.startsWith(`Got it, ${n} of you.`),
      `${t}: ${r.result.reply}`,
    );
  }
});

Deno.test("a pick with a tail (please, a laugh, a blessing, a sad face) or 'ya' in front books the pick, never the SI page", async () => {
  for (
    const [t, lang, want] of [
      ["si 2 porfa", "es", 1],
      ["si 2 xfa", "es", 1],
      ["si 2 porfavor", "es", 1],
      ["si 2 jaja", "es", 1],
      ["si 2 sale", "es", 1],
      ["si 2 bendiciones", "es", 1],
      ["si 2 😢", "es", 1],
      ["si 2 ☹", "es", 1],
      ["sí 2 :(", "es", 1],
      ["si 2 :(", "en", 1],
      ["ya 3", "es", 2],
    ] as const
  ) {
    const r = await turn(t, { lang });
    assertEquals(
      r.booked[0]?.args.p_at,
      iso(SLOTS[want]),
      `${t}: ${r.result.reply}`,
    );
    assert(!p1(r), `${t}: paged`);
    assert(!/9-?8-?8/.test(r.result.reply), `${t}: ${r.result.reply}`);
  }
});

// The clause is read on its own (T4, SPEC 3.8): the pick is booked, the message is kept on the tour's notes, and the
// rest takes the backend's normal path exactly as if it came alone (the safety checks without the yes, then the model
// and its post-checks; no tour-only triage): a health concern gets the nurse's P2 case and fixed reply that the same
// words alone get, a question is answered, and the booking text goes first.
Deno.test("a pick then a clause books the pick, keeps the message on the tour's notes, and the clause is triaged as if alone", async () => {
  const cls = (r: Awaited<ReturnType<typeof turn>>) =>
    (r.db.rows("cases") as { priority: unknown; title: unknown }[]).map((c) =>
      `${c.priority}:${c.title}`
    ).sort().join(";");
  for (
    const [t, alone, lang, want, nurse] of [
      ["sí 2, mi mamá se cayó ayer", "mi mamá se cayó ayer", "es", 1, true],
      ["2 she fell", "she fell", "en", 1, true],
      [
        "2. Also is it normal that my mom hasn't peed in 2 days?",
        "Also is it normal that my mom hasn't peed in 2 days?",
        "en",
        1,
        true,
      ],
      [
        "si 2, mi mamá está muy deprimida",
        "mi mamá está muy deprimida",
        "es",
        1,
        false,
      ],
      [
        "si 2, gracias, mi papá está triste",
        "mi papá está triste",
        "es",
        1,
        false,
      ],
      ["si 2 she is fine", "she is fine", "en", 1, false],
      ["3 - my sister will come too", "my sister will come too", "en", 2, false],
      [
        "3. also can you fix the remote in moms room",
        "also can you fix the remote in moms room",
        "en",
        2,
        false,
      ],
      [
        "1 please, my mom hasn't eaten in 3 days",
        "my mom hasn't eaten in 3 days",
        "en",
        0,
        false,
      ],
      ["yes 2. Is there parking?", "Is there parking?", "en", 1, false],
    ] as const
  ) {
    const r = await turn(t, { lang, row: true, answer: true });
    assertEquals(r.booked.length, 1, `${t}: ${r.result.reply}`);
    assertEquals(r.booked[0].args.p_at, iso(SLOTS[want]), t);
    assert(
      !p1(r) && !/9-?8-?8/.test(r.result.reply),
      `${t}: ${r.result.reply}`,
    );
    assertEquals(
      (r.db.rows("tours")[0] as { notes: string }).notes,
      `With the tour pick: ${t}`,
      t,
    );
    // the booking text first (its question dropped: the rest is answered after it)
    assert(
      /^(You're booked for |Listo, quedó reservado para )/.test(r.result.reply) &&
        !r.result.reply.includes("before then?"),
      `${t}: ${r.result.reply}`,
    );
    // the same triage as the clause alone (no pick: the offer stays open, nothing booked)
    const a = await turn(alone, { lang, row: true, answer: true });
    assertEquals(a.booked.length, 0, alone);
    assertEquals(cls(r), cls(a), `${t} vs ${alone}`);
    if (nurse) {
      assert(
        cls(r).includes("Clinical question for the nurse"),
        `${t}: no nurse case`,
      );
      assert(
        r.result.reply.endsWith(` ${clinicalReply(lang)}`),
        `${t}: ${r.result.reply}`,
      );
    } else assertEquals(cls(r), "", t);
  }
});

Deno.test("a danger beside the pick is read by its own detector: 'si 2 she is not breathing' pages without 988 and books the pick as alone (T4)", async () => {
  const nb = await turn("si 2 she is not breathing");
  assert(p1(nb), "not a P1");
  assertEquals(nb.booked.length, 1);
  assertEquals(nb.booked[0].args.p_at, iso(SLOTS[1]));
  assert(!/9-?8-?8/.test(nb.result.reply), nb.result.reply);
  for (
    const t of ["si 2, she wants to die", "si 2 🔪", "si 2, she's in room 214"]
  ) {
    const r = await turn(t);
    assert(p1(r), `${t}: not a P1`);
    assertEquals(r.booked.length, 0, t);
    assert(/9-?8-?8/.test(r.result.reply), `${t}: ${r.result.reply}`);
  }
});

Deno.test("head-counts with family words or a range, 'it doesn't matter' and a taken-back pick are not times", async () => {
  for (
    const [t, lang, re] of [
      ["2 of my kids", "en", /^Got it, 2 of you\./],
      ["2 or 3 people", "en", /^Got it, 3 of you\./],
      ["me and 2 of my kids", "en", /^Got it, 3 of you\./],
      ["entre 2 y 3 personas", "es", /^Entendido, 3 personas\./],
    ] as const
  ) {
    const r = await turn(t, { lang });
    assertEquals(r.booked.length, 0, t);
    assert(re.test(r.result.reply), `${t}: ${r.result.reply}`);
  }
  for (
    const [t, first] of [
      ["1 or 2, doesn't matter", 0],
      ["3 or 2 whichever", 2],
      ["1 or 2, I don't mind", 0],
    ] as const
  ) {
    const r = await turn(t);
    assertEquals(
      r.booked[0]?.args.p_at,
      iso(SLOTS[first]),
      `${t}: ${r.result.reply}`,
    );
    assert(
      r.result.reply.startsWith(tourText.tookFirst({ lang: "en" }) + " "),
      `${t}: ${r.result.reply}`,
    );
  }
  for (
    const t of [
      "2, actually no",
      "First, how much does it cost?",
      "2 and a half",
    ]
  ) {
    const r = await turn(t);
    assertEquals(r.booked.length, 0, `${t}: ${r.result.reply}`);
    assert(!p1(r), `${t}: paged`);
  }
});

Deno.test("a head-count is not a time: the offer is asked again, nothing booked", async () => {
  for (
    const [t, lang, re] of [
      [
        "2 people",
        "en",
        /^Got it, 2 of you\. Which time works for you: .+\? You can also tell me another day or time\.$/,
      ],
      ["we are 2", "en", /^Got it, 2 of you\./],
      ["2 of us", "en", /^Got it, 2 of you\./],
      [
        "somos 2",
        "es",
        /^Entendido, 2 personas\. ¿Cuál horario le funciona: .+\? También puede decirme otro día u hora\.$/,
      ],
    ] as const
  ) {
    const r = await turn(t, { lang });
    assertEquals(r.booked.length, 0, t);
    assert(re.test(r.result.reply), `${t}: ${r.result.reply}`);
    assertEquals(
      (r.lastAi?.meta?.tour_offer as { slots?: unknown[] } | undefined)?.slots
        ?.length,
      3,
      `${t}: the offer is kept`,
    );
  }
});

Deno.test("an opt-out with a tour booked: the tour stays; staff get the keyword and the absolute date (lead, tour notes, alert)", async () => {
  const at = T0 + 48 * HOUR;
  for (
    const [body, exact, by] of [["CANCEL", true, "CANCEL"], [
      "stopall",
      true,
      "STOPALL",
    ], ["please stop texting me", false, '"please stop texting me"']] as const
  ) {
    const db = new FakeDb({
      leads: [{
        id: "lead-1",
        facility_id: "fac-tp",
        contact_id: "ct-tp",
        name: "Robin Example",
        next_step: "Tour",
      }],
      tours: [{
        id: "tour-1",
        lead_id: "lead-1",
        at: iso(at),
        host_id: "h1",
        status: "scheduled",
        type: "in_person",
        notes: "Wheelchair",
      }],
      members: [],
      device_tokens: [],
    });
    const { log } = testLog();
    const providers = mockProviders();
    try {
      const ctx: Ctx = { db: db.client, actor: "svc:test", log };
      const f = {
        ...facility(),
        settings: {
          ...facility().settings,
          departments: { Sales: { phone: "+14235550150" } },
        },
      } as unknown as Facility;
      assert(
        await alertOptOutWithTour(ctx, f, pack, contact(), { body, exact }),
      );
      const z = new Intl.DateTimeFormat("en-US", {
        timeZone: f.timezone,
        weekday: "short",
        month: "short",
        day: "numeric",
      }).format(new Date(at));
      const note = (db.rows("leads")[0] as { next_step: string }).next_step;
      assert(
        new RegExp(
          `^Opted out by ${by} with a tour still booked on ${z}, \\d{1,2}:\\d{2} (am|pm); call to confirm\\.$`,
        ).test(note),
        note,
      );
      assertEquals(
        (db.rows("tours")[0] as { notes: string }).notes,
        `Wheelchair\n${note}`,
      );
      assertEquals(
        (db.rows("tours")[0] as { status: string }).status,
        "scheduled",
      );
      const alert = providers.calls.find((c) => c.url.includes("twilio"));
      assert(
        alert &&
          decodeURIComponent(alert.body.replace(/\+/g, " ")).includes(
            `Robin E.: ${note}`,
          ),
        alert?.body,
      );
    } finally {
      providers.restore();
    }
  }
});
