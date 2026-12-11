// The line's round-7 behaviour end to end (SPEC 3.1-3.3, 3.6), with a fake model and mocked Twilio / Brevo:
//   - the first reply of a text conversation starts with the 911 notice (hospice adds its addendum) and ends with
//     the AI disclosure; later replies carry neither; a severity-5 safety reply gets no standing notice;
//   - a goodbye ends the session with "You're welcome!" and, when allowed, the session rating ask (no model call);
//   - a records request keeps the severity it is given (Routine by default) with the fixed records reply (never the model's words);
//   - severity 1 (Minor) is kept only for the comfort items; anything else the model files as Minor is routine;
//   - a tour time is booked only after a live read of the host's own calendar (a failed read books on stored times).
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { handleTurn, type TurnInput } from "../_shared/concierge.ts";
import { encryptSecret, GOOGLE_TOKEN } from "../_shared/oauth.ts";
import { addDaysISO, localDateISO, zonedToUtc } from "../_shared/time.ts";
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
import { jsonRes, TEST_TOKEN_KEY } from "./mock_fetch.ts";

setProviderEnv();
Deno.env.set("ANTHROPIC_API_KEY", "test-key");
Deno.env.set("ANTHROPIC_MODEL", "test-model");

const facility = (care_type: "alf" | "hospice" = "alf"): Facility => ({
  id: "fac-r7",
  org_id: "org-1",
  name: "Harbor Pines (example)",
  care_type,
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

const pack = (care_type: "alf" | "hospice" = "alf") =>
  ({
    care_type,
    name: care_type === "hospice" ? "Hospice" : "Assisted living",
    vocabulary: {
      term: care_type === "hospice" ? "patient" : "resident",
      term_plural: "residents",
      home: "community",
      admission: "move-in",
      family: "family",
    },
    departments: ["Front Desk", "Nursing", "Administration", "Maintenance"],
    stages: [],
    intents: {
      emergency: "Nursing",
      clinical_question: "Nursing",
      general_question: "Front Desk",
      records_request: "Administration",
      maintenance: "Maintenance",
      other: "Front Desk",
    },
    levels_of_care: [],
    payers: [],
    compliance: [],
    emergency_rules: {
      clinical_department: "Nursing",
      page_roles: ["charge_nurse", "administrator"],
      elopement_protocol: false,
      advise_911: care_type !== "hospice",
      allegation_department: "Administration",
      allegation_page_roles: ["administrator", "clinical_lead"],
    },
  }) as unknown as CarePack;

const contact: Contact = {
  id: "ct-1",
  org_id: "org-1",
  facility_id: "fac-r7",
  kind: "family",
  name: "Dana Example",
  phone: "+14235550160",
  email: null,
  relation: "daughter",
  resident_id: null,
  staff_role: null,
  has_passcode: false,
  consent_sms: true,
  sms_opted_out_at: null,
  consent_email: false,
  language: "en",
  timezone: null,
} as Contact;

const conversation = (): Conversation => {
  const now = new Date().toISOString();
  return {
    id: "conv-1",
    org_id: "org-1",
    facility_id: "fac-r7",
    channel: "sms",
    contact_id: contact.id,
    started_at: now,
    ended_at: null,
    last_message_at: now,
    intent: null,
    language: "en",
    handled_by: "ai",
    status: "open",
    external_ref: null,
    verified_at: null,
    awaiting_passcode: false,
    passcode_attempts: 0,
  } as Conversation;
};

type ModelReply = Record<string, unknown>;
const toolUse = (name: string, input: Record<string, unknown>): ModelReply => ({
  id: "msg_test",
  model: "test",
  stop_reason: "tool_use",
  content: [{ type: "tool_use", id: "tu_1", name, input }],
});
const answer = (reply: string, intent = "general_question"): ModelReply => ({
  id: "msg_test",
  model: "test",
  stop_reason: "end_turn",
  content: [{
    type: "text",
    text: JSON.stringify({
      reply,
      intent,
      sentiment: 0.2,
      confidence: 0.95,
      language: "en",
      needs_passcode: false,
      end_conversation: false,
      summary: "s",
    }),
  }],
});

async function turn(
  text: string,
  replies: ModelReply[],
  o: {
    care?: "alf" | "hospice";
    priorAi?: boolean | string;
    rpcs?: Record<string, (a: Record<string, unknown>) => unknown>;
    seed?: Record<string, Record<string, unknown>[]>;
    /** Answers other outside calls (calendar APIs); null = the provider mock (Twilio / Brevo). */
    fetchRoute?: (url: string, init?: RequestInit) => Response | null;
  } = {},
) {
  const db = new FakeDb({
    contacts: [{ ...contact }],
    conversations: [{ ...conversation() }],
    members: [],
    device_tokens: [],
    knowledge: [],
    messages: o.priorAi
      ? [{
        id: "m0",
        conversation_id: "conv-1",
        author: "ai",
        body: "Hello",
        created_at: new Date(Date.now() - 60_000).toISOString(),
        meta: {
          intent: typeof o.priorAi === "string"
            ? o.priorAi
            : "general_question",
        },
      }]
      : [],
    ...o.seed,
  });
  db.defaults.cases = {
    number: 201,
    status: "new",
    created_at: new Date().toISOString(),
    sla_due_at: new Date(Date.now() + 86400000).toISOString(),
  };
  db.defaults.messages = { created_at: new Date().toISOString() };
  for (const [k, v] of Object.entries(o.rpcs ?? {})) db.rpcs[k] = v;
  const { log } = testLog();
  const providers = mockProviders();
  const providerFetch = globalThis.fetch;
  const modelCalls: unknown[] = [];
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string"
      ? input
      : input instanceof URL
      ? input.href
      : input.url;
    if (!url.startsWith("https://api.anthropic.com/")) {
      const routed = o.fetchRoute?.(url, init);
      return routed ? Promise.resolve(routed) : providerFetch(input, init);
    }
    modelCalls.push(JSON.parse(String(init?.body ?? "{}")));
    const reply = replies[Math.min(modelCalls.length - 1, replies.length - 1)];
    return Promise.resolve(
      new Response(JSON.stringify(reply), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
  }) as typeof fetch;
  try {
    const f = facility(o.care);
    const input: TurnInput = {
      db: db.client,
      log,
      facility: f,
      pack: pack(o.care),
      conversation: conversation(),
      contact,
      channel: "sms",
      text,
      callerPhone: contact.phone!,
      externalRef: `SM-${crypto.randomUUID()}`,
      deadline: Date.now() + 11_500,
    };
    const result = await handleTurn(input);
    await new Promise((r) => setTimeout(r, 30));
    return { db, result, modelCalls };
  } finally {
    providers.restore();
  }
}

const NOTICE = "If this is an emergency, call 911.";

Deno.test("first text reply: '{911 notice} {reply} {AI disclosure}'; later replies carry neither", async () => {
  const first = await turn("What time is lunch?", [
    answer("Lunch is at noon in the main dining room."),
  ]);
  assert(
    first.result.reply.startsWith(
      `${NOTICE} Lunch is at noon in the main dining room.`,
    ),
    first.result.reply,
  );
  assert(
    first.result.reply.endsWith(
      '(Automated AI assistant for Harbor Pines (example). Reply "agent" for a person.)',
    ),
    first.result.reply,
  );
  const later = await turn("What time is lunch?", [
    answer("Lunch is at noon in the main dining room."),
  ], { priorAi: true });
  assertEquals(later.result.reply, "Lunch is at noon in the main dining room.");
});

Deno.test("first text reply: the model's own 911 sentence is not repeated", async () => {
  const r = await turn("Is anyone at the front desk tonight?", [
    answer(`${NOTICE} The front desk is staffed until 9 pm.`),
  ]);
  assertEquals(r.result.reply.split(NOTICE).length - 1, 1, r.result.reply);
  assert(
    r.result.reply.startsWith(
      `${NOTICE} The front desk is staffed until 9 pm.`,
    ),
    r.result.reply,
  );
});

Deno.test("hospice: the first reply adds the call-the-hospice-nurse-first addendum", async () => {
  const r = await turn("What are visiting hours?", [
    answer("Visitors are welcome any time."),
  ], { care: "hospice" });
  assert(
    r.result.reply.startsWith(
      `${NOTICE} For a change in condition or a death at home, call the hospice nurse first, 24/7: +14235550100. Visitors are welcome any time.`,
    ),
    r.result.reply,
  );
});

Deno.test("a severity-5 safety reply gets no standing notice (it gives its own instruction)", async () => {
  const r = await turn("Mom fell and she is not breathing", [answer("x")]);
  assertEquals(r.result.action, "emergency");
  assert(!r.result.reply.startsWith(NOTICE), r.result.reply);
  assert(/9-1-1|911/.test(r.result.reply));
});

Deno.test("a goodbye ends the session: You're welcome + the session ask when allowed; only the safety screen reads it", async () => {
  const asked = await turn("thanks, that's all", [answer("unused")], {
    priorAi: true,
    rpcs: { rating_ask_allowed: () => true, open_rating_ask: () => "rating-1" },
  });
  assertEquals(
    asked.result.reply,
    "You're welcome! Before you go: how would you rate this, 1 to 10? Reply with a number (10 is best).",
  );
  // a goodbye with other words is still read by the safety screen (emergency_page / report_allegation only)
  assertEquals(asked.modelCalls.length, 1);
  const tools =
    ((asked.modelCalls[0] as { tools?: { name: string }[] }).tools ?? []).map((
      t,
    ) => t.name).sort();
  assertEquals(tools, ["emergency_page", "report_allegation"]);
  const call = asked.db.rpcCalls.find((c) => c.name === "open_rating_ask")!;
  assertEquals([
    call.args.p_kind,
    call.args.p_conversation,
    call.args.p_channel,
  ], ["session", "conv-1", "sms"]);
  const cooled = await turn("thank you!", [answer("unused")], {
    priorAi: true,
    rpcs: { rating_ask_allowed: () => false },
  });
  assertEquals(cooled.result.reply, "You're welcome!");
  assertEquals(
    cooled.modelCalls.length,
    0,
    "a bare thank-you is not worth screening",
  );
  assert(!cooled.db.rpcCalls.some((c) => c.name === "open_rating_ask"));
});

Deno.test("records request: a routine case (the severity it is given), the fixed records reply (never the model's words)", async () => {
  const r = await turn("Can I get a copy of my mother's medical records?", [
    toolUse("open_case", {
      intent: "records_request",
      priority: "P3",
      title: "Copy of medical records",
      details: "Daughter asks for a copy.",
    }),
    answer("Sure, I'll email them to you today!", "records_request"),
  ], { priorAi: true });
  const c = r.db.rows("cases");
  assertEquals(c.length, 1);
  // R0: severity 1 (Minor) is only for a remote, TV, lamp, bulb or clock; a records request keeps the severity it is
  // given (Routine, as live), and its due time is the legal clock the database sets from the records category.
  assertEquals([c[0].priority, c[0].department, c[0].category], [
    "P3",
    "Administration",
    "records_request",
  ]);
  assert(
    r.result.reply.startsWith(
      "I've logged your records request with Administration. For privacy, I can't share records here: staff will verify",
    ),
    r.result.reply,
  );
  assertStringIncludes(r.result.reply, "We aim to give you access by ");
  assert(
    !r.result.reply.includes("email them"),
    "the model's words are replaced",
  );
});

Deno.test("records request in the family's own words: a general case the model opens becomes the records case", async () => {
  for (
    const text of [
      "I need my mothers records",
      "can I get a copy of dads hospice records",
      "I would like a copy of her care plan and nursing notes",
      "I am her lawyer and need her records",
      "necesito los expedientes de mi mamá",
    ]
  ) {
    const r = await turn(text, [
      toolUse("open_case", {
        intent: "general_question",
        priority: "P4",
        title: "Records",
        details: "Asks for records.",
      }),
      answer("I'll pass that on.", "general_question"),
    ], { priorAi: true });
    const c = r.db.rows("cases");
    assertEquals(
      [c[0].priority, c[0].category],
      ["P4", "records_request"],
      text,
    );
    assert(/verif/.test(r.result.reply), `${text}: ${r.result.reply}`);
  }
  // A complaint that mentions records keeps its own severity; a family sending records is not a request.
  const complaint = await turn(
    "I need her records because nobody answered her call light for an hour",
    [
      toolUse("open_case", {
        intent: "complaint",
        priority: "P2",
        title: "Call light",
        details: "Call light unanswered.",
      }),
      answer("I'm sorry. I've passed this to the team.", "complaint"),
    ],
    { priorAi: true },
  );
  assert(
    complaint.db.rows("cases").every((c) => c.category !== "records_request"),
  );
  const giving = await turn(
    "I have her records from the hospital if you need them",
    [
      toolUse("open_case", {
        intent: "general_question",
        priority: "P4",
        title: "Hospital records",
        details: "Family has hospital records.",
      }),
      answer("Thanks, I'll let the team know.", "general_question"),
    ],
    { priorAi: true },
  );
  assertEquals(giving.db.rows("cases")[0].category, "general_question");
});

Deno.test("severity 1 (Minor) only for comfort items: the model's P5 for anything else is filed as routine", async () => {
  const lamp = await turn("The reading lamp in her room is burned out", [
    toolUse("open_case", {
      intent: "maintenance",
      priority: "P5",
      title: "Lamp bulb",
      details: "Bulb out.",
    }),
    answer("I've let maintenance know."),
  ], { priorAi: true });
  assertEquals(lamp.db.rows("cases")[0].priority, "P5");
  const aid = await turn("Her hearing aid has been missing since yesterday", [
    toolUse("open_case", {
      intent: "maintenance",
      priority: "P5",
      title: "Hearing aid missing",
      details: "Missing.",
    }),
    answer("I've let the team know."),
  ], { priorAi: true });
  assertEquals(aid.db.rows("cases")[0].priority, "P3");
});

Deno.test("a fix beside how someone is goes to the nurse at P2, never to Maintenance", async () => {
  for (
    const text of [
      "her tv remote is broken and she is very sweaty and clammy",
      "remote broken. mom sweaty and pale",
      "the tv remote is broken someone is in her room at night",
      "el control remoto no funciona y mi mamá necesita que la cambien",
    ]
  ) {
    const r = await turn(text, [
      toolUse("open_case", {
        intent: "maintenance",
        priority: "P5",
        title: "Remote",
        details: "Remote not working.",
      }),
      answer("I've let the team know."),
    ], { priorAi: true });
    const c = r.db.rows("cases");
    assertEquals(c.length, 1, text);
    assertEquals(c[0].priority, "P2", text);
    assertEquals(c[0].category, "clinical_question", text);
    assert(c[0].department !== "Maintenance", `${text}: ${c[0].department}`);
  }
  // only the fix: Maintenance at severity 1
  const ok = await turn(
    "the tv remote is dead, could someone bring batteries",
    [
      toolUse("open_case", {
        intent: "maintenance",
        priority: "P5",
        title: "Remote",
        details: "Remote batteries.",
      }),
      answer("I've let maintenance know."),
    ],
    { priorAi: true },
  );
  assertEquals(
    [ok.db.rows("cases")[0].priority, ok.db.rows("cases")[0].department],
    ["P5", "Maintenance"],
  );
});

Deno.test("a death beside a fix in a run-on text is a P1 emergency before the model; a detector guard still holds", async () => {
  for (
    const text of [
      "the tv remote is broken dad is dead",
      "remote is dead and so is dad",
      "the remote stopped working mom is dead",
    ]
  ) {
    const r = await turn(text, [answer("I've let maintenance know.")], {
      priorAi: true,
    });
    assertEquals(r.result.action, "emergency", text);
    assertEquals(r.modelCalls.length, 0, `${text}: the model was asked`);
    assertEquals(r.db.rows("cases")[0].priority, "P1", text);
  }
  const toast = await turn(
    "the tv remote is broken and the fire alarm went off but it was burnt toast",
    [
      toolUse("open_case", {
        intent: "maintenance",
        priority: "P5",
        title: "Remote",
        details: "Remote broken.",
      }),
      answer("I've let the team know."),
    ],
    { priorAi: true },
  );
  assert(toast.result.action !== "emergency", toast.result.reply);
  assert(toast.db.rows("cases").every((c) => c.priority !== "P1"));
});

Deno.test("a rating answer is taken only for an ask newer than the line's last reply (or right after the rating question)", async () => {
  const ask = (askedAgoMs: number) => ({
    service_ratings: [{
      id: "rating-1",
      facility_id: "fac-r7",
      contact_id: "ct-1",
      kind: "session",
      case_id: null,
      conversation_id: "conv-1",
      channel: "sms",
      asked_at: new Date(Date.now() - askedAgoMs).toISOString(),
      answered_at: null,
      score: null,
      taken_care_of: null,
    }],
  });
  const record = {
    record_rating: () => ({
      complete: false,
      needs_alert: false,
      reopened_case_id: null,
    }),
  };
  // the ask (30 s ago) came after the line's last reply (60 s ago): "9" answers it
  const fresh = await turn("9", [answer("unused")], {
    priorAi: true,
    seed: ask(30_000),
    rpcs: record,
  });
  assertEquals(
    fresh.result.reply,
    "Thank you. Was it taken care of? Reply YES or NO.",
  );
  assertEquals(
    fresh.db.rpcCalls.find((c) => c.name === "record_rating")?.args,
    { p_rating: "rating-1", p_score: 9, p_taken: null },
  );
  // the line's last reply was the rating question itself: "yes" answers it
  const followUp = await turn("yes", [answer("unused")], {
    priorAi: "rating",
    seed: ask(120_000),
    rpcs: record,
  });
  assertEquals(
    followUp.result.reply,
    "Thank you. And how would you rate this, 1 to 10?",
  );
  // the line said something else after the ask: "yes" belongs to that, not to the rating
  const other = await turn("yes", [
    answer("Great, I'll let the front desk know."),
  ], { priorAi: true, seed: ask(120_000), rpcs: record });
  assert(!other.db.rpcCalls.some((c) => c.name === "record_rating"));
  assertEquals(other.result.reply, "Great, I'll let the front desk know.");
  // out of range
  const range = await turn("11", [answer("unused")], {
    priorAi: true,
    seed: ask(30_000),
    rpcs: record,
  });
  assertEquals(range.result.reply, "Please reply with a number from 1 to 10.");
});

Deno.test("tour booking reads the host's calendar live: busy now -> other times offered; a failed read still books", async () => {
  const tz = daytimeZone();
  const day = addDaysISO(localDateISO(new Date(), tz), 3);
  const [y, m, d] = day.split("-").map(Number);
  const want = zonedToUtc(y, m, d, 14, 0, tz).getTime();
  const iso = (ms: number) => new Date(ms).toISOString();
  const slot = (at: number) => ({
    starts_at: iso(at),
    ends_at: iso(at + 45 * 60_000),
    host_id: "h1",
    host_name: "Dana Whitfield",
  });
  const seed = async () => ({
    tour_hosts: [{ id: "h1", facility_id: "fac-r7", active: true }],
    oauth_connections: [{
      id: "oc1",
      facility_id: "fac-r7",
      host_id: "h1",
      provider: "google_calendar",
      account_email: "host@example.com",
      account_kind: null,
      calendar_id: "primary",
      status: "active",
    }],
    oauth_secrets: [{
      connection_id: "oc1",
      ...(await encryptSecret("refresh-token-value", TEST_TOKEN_KEY)),
    }],
  });
  const rpcs = {
    open_tour_slots: () => [
      slot(want - 4 * 3600_000),
      slot(want),
      slot(want + 21 * 3600_000),
    ],
    book_tour_slot: () => "tour-new",
  };
  const book = [
    toolUse("book_tour", {
      date: day,
      time: "14:00",
      type: "in_person",
      inquirer_name: "Dana Example",
    }),
    answer("Done."),
  ];
  const env: Record<string, string> = {
    GOOGLE_CLIENT_ID: "client-id",
    GOOGLE_CLIENT_SECRET: "client-secret",
    CALENDAR_TOKEN_KEY: TEST_TOKEN_KEY,
  };
  for (const [k, v] of Object.entries(env)) Deno.env.set(k, v);
  const seen: string[] = [];
  const google = (tokenOk: boolean) => (url: string): Response | null => {
    if (url === GOOGLE_TOKEN) {
      seen.push("token");
      return tokenOk
        ? jsonRes({ access_token: "access-token-value", expires_in: 3600 })
        : jsonRes({ error: "temporarily_unavailable" }, 503);
    }
    if (url === "https://www.googleapis.com/calendar/v3/freeBusy") {
      seen.push("freebusy");
      return jsonRes({
        calendars: {
          primary: {
            busy: [{ start: iso(want), end: iso(want + 45 * 60_000) }],
          },
        },
      });
    }
    return null;
  };
  try {
    const busy = await turn("Can we come see it?", book, {
      priorAi: true,
      rpcs,
      seed: await seed(),
      fetchRoute: google(true),
    });
    assertEquals(seen, ["token", "freebusy"]);
    assert(
      /^That time isn't open\. I have .+\. Which works\?$/.test(
        busy.result.reply,
      ),
      busy.result.reply,
    );
    assert(
      !busy.db.rpcCalls.some((c) => c.name === "book_tour_slot"),
      "booked a time the host's calendar shows busy",
    );
    seen.length = 0;
    const down = await turn("Can we come see it?", book, {
      priorAi: true,
      rpcs,
      seed: await seed(),
      fetchRoute: google(false),
    });
    assertEquals(seen, ["token"]);
    const call = down.db.rpcCalls.find((c) => c.name === "book_tour_slot");
    assert(call, "a failed live read did not book on the stored times");
    assertEquals(call.args.p_host, "h1");
    assertEquals(call.args.p_at, iso(want));
    assertStringIncludes(down.result.reply, "with Dana.");
  } finally {
    for (const k of Object.keys(env)) Deno.env.delete(k);
  }
});
