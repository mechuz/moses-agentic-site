// The model is the second net (SPEC §5): a danger message the deterministic net misses still pages when the model
// says so, in a normal turn and on every fast path that answers without the full model turn.
//   - a normal turn: the model calls emergency_page -> P1 case, on-call staff texted and called, emergency script;
//   - fast paths (a thread staff have taken over, a request for a person, a text line-inbound already answered as
//     an opt-out): the model screens the message with only emergency_page and report_allegation;
//   - a short message on a fast path is not screened; a screen that finds nothing leaves the fast path as it was;
//   - a floor-only match is audited as source "floor".
// The model and the providers are fakes (fetch is stubbed): nothing leaves the process.
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  handleTurn,
  type TurnInput,
  worthScreening,
} from "../_shared/concierge.ts";
import {
  detectAllegation,
  detectEmergency,
  detectFallCheck,
} from "../_shared/safety.ts";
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

const NURSE = "+14235550141";
const ADMIN = "+14235550142";

const facility: Facility = {
  id: "fac-net",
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
        phone: NURSE,
      },
      administrator: {
        role: "administrator",
        name: "Administrator",
        phone: ADMIN,
      },
    },
  },
} as Facility;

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
  departments: ["Front Desk", "Nursing", "Administration"],
  stages: [],
  intents: {
    emergency: "Nursing",
    clinical_question: "Nursing",
    general_question: "Front Desk",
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
    allegation_page_roles: ["administrator", "clinical_lead"],
  },
} as unknown as CarePack;

const contact: Contact = {
  id: "ct-1",
  org_id: "org-1",
  facility_id: facility.id,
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

function conversation(over: Partial<Conversation> = {}): Conversation {
  const now = new Date().toISOString();
  return {
    id: "conv-1",
    org_id: "org-1",
    facility_id: facility.id,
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
    ...over,
  };
}

type ModelReply = Record<string, unknown>;
const toolUse = (name: string, input: Record<string, unknown>): ModelReply => ({
  id: "msg_test",
  model: "test",
  stop_reason: "tool_use",
  content: [{ type: "tool_use", id: "tu_1", name, input }],
});
const saysOk: ModelReply = {
  id: "msg_test",
  model: "test",
  stop_reason: "end_turn",
  content: [{ type: "text", text: "OK" }],
};
/** A final answer in the turn's JSON shape (what the model sends after its tool results). */
const finalAnswer: ModelReply = {
  id: "msg_test",
  model: "test",
  stop_reason: "end_turn",
  content: [{
    type: "text",
    text: JSON.stringify({
      reply: "Thank you for telling us.",
      intent: "other",
      sentiment: -0.4,
      confidence: 0.9,
      language: "en",
      needs_passcode: false,
      end_conversation: false,
      summary: "Caller reported how the night aide treats her father.",
    }),
  }],
};

/**
 * Runs one turn with a fake model that answers `replies` in order (the last one repeats) and mocked Twilio.
 * Returns the database, the requests sent to the model and the provider requests.
 */
async function turn(
  text: string,
  replies: ModelReply[],
  over: Partial<TurnInput> = {},
  conv = conversation(),
) {
  const db = new FakeDb({
    contacts: [{ ...contact }],
    conversations: [{ ...conv }],
    members: [],
    device_tokens: [],
    knowledge: [],
  });
  db.defaults.cases = {
    number: 101,
    status: "new",
    created_at: new Date().toISOString(),
  };
  const { log } = testLog();
  const providers = mockProviders();
  const providerFetch = globalThis.fetch;
  const modelCalls: Record<string, unknown>[] = [];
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
    const reply = replies[Math.min(modelCalls.length - 1, replies.length - 1)];
    return Promise.resolve(
      new Response(JSON.stringify(reply), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
  }) as typeof fetch;
  try {
    const result = await handleTurn({
      db: db.client,
      log,
      facility,
      pack,
      conversation: conv,
      contact,
      channel: "sms",
      text,
      callerPhone: contact.phone!,
      externalRef: `SM-${crypto.randomUUID()}`,
      deadline: Date.now() + 11_500,
      ...over,
    });
    // Pages finish in the background after the reply; let them land before looking.
    await new Promise((r) => setTimeout(r, 50));
    return { db, result, modelCalls, providers: providers.calls };
  } finally {
    providers.restore();
  }
}

const p1Cases = (db: FakeDb) =>
  db.rows("cases").filter((c) => c.priority === "P1");
const textedTo = (calls: { url: string; body: string }[], phone: string) =>
  calls.some((c) =>
    c.url.includes("/Messages.json") &&
    new URLSearchParams(c.body).get("To") === phone
  );
const audits = (db: FakeDb, action: string) =>
  db.rows("audit_log").filter((a) => a.action === action);
const toolNames = (req: Record<string, unknown>) =>
  ((req.tools ?? []) as { name: string }[]).map((t) => t.name).sort();

/** The test texts must be ones the deterministic net misses, or the test proves nothing. */
function netMisses(text: string) {
  assertEquals(
    detectEmergency(text),
    null,
    `the net catches "${text}"; pick another text`,
  );
  assertEquals(
    detectAllegation(text),
    null,
    `the net catches "${text}" as an allegation; pick another text`,
  );
  assertEquals(
    detectFallCheck(text),
    null,
    `the net catches "${text}" as a fall; pick another text`,
  );
}

Deno.test("second net: a message the net misses, model calls emergency_page -> P1 case, staff paged, emergency script", async () => {
  const text =
    "Something is very wrong with Mom tonight, please send someone up to her room";
  netMisses(text);
  const { db, result, modelCalls, providers } = await turn(text, [
    toolUse("emergency_page", { kind: "medical", summary: "resident unwell" }),
  ]);
  assertEquals(result.action, "emergency");
  assertEquals(result.silent, false);
  assert(
    /9-1-1|911/.test(result.reply),
    "the caller hears the emergency script",
  );
  assertEquals(p1Cases(db).length, 1);
  assertEquals(p1Cases(db)[0].conversation_id, "conv-1");
  assert(textedTo(providers, NURSE), "the charge nurse is texted");
  assert(textedTo(providers, ADMIN), "the administrator is texted");
  const det = audits(db, "ai_emergency_detected");
  assertEquals(det.length, 1);
  assertEquals((det[0].detail as Record<string, unknown>).source, "model");
  // Every full turn offers the model both escalation tools.
  assert(toolNames(modelCalls[0]).includes("emergency_page"));
  assert(toolNames(modelCalls[0]).includes("report_allegation"));
});

Deno.test("second net: the model's report_allegation opens a P1 grievance and pages the administrator", async () => {
  const text =
    "please stop texting me, the aide on nights is rude to my dad and he is scared of her";
  netMisses(text);
  const { db, result, providers } = await turn(text, [
    toolUse("report_allegation", { summary: "night aide rude, dad scared" }),
    finalAnswer,
  ]);
  assertEquals(result.action, "handoff");
  const c = p1Cases(db);
  assertEquals(c.length, 1);
  assertEquals(c[0].category, "abuse_allegation");
  assertEquals(c[0].is_grievance, true);
  assert(textedTo(providers, ADMIN), "the administrator is texted");
});

Deno.test("fast path: a thread staff took over is screened; emergency_page still pages and the caller gets the script", async () => {
  const text =
    "Dad is not acting like himself at all this evening and I am scared";
  netMisses(text);
  const { db, result, modelCalls, providers } = await turn(
    text,
    [toolUse("emergency_page", {
      kind: "other",
      summary: "father not himself",
    })],
    {},
    conversation({ handled_by: "human" }),
  );
  assertEquals(modelCalls.length, 1);
  assertEquals(toolNames(modelCalls[0]), [
    "emergency_page",
    "report_allegation",
  ]);
  assertEquals(result.silent, false);
  assertEquals(result.action, "emergency");
  assertEquals(p1Cases(db).length, 1);
  assert(textedTo(providers, NURSE));
  assertEquals(
    (audits(db, "ai_emergency_detected")[0].detail as Record<string, unknown>)
      .source,
    "screen",
  );
  assertEquals(audits(db, "ai_screen:emergency_page").length, 1);
  assertEquals(audits(db, "ai_silent_staff_owned").length, 0);
});

Deno.test("fast path: a screen that finds nothing leaves a staff-owned thread silent", async () => {
  const text =
    "Can you ask the front desk to hold a package for me until Friday";
  netMisses(text);
  const { db, result, modelCalls } = await turn(
    text,
    [saysOk],
    {},
    conversation({ handled_by: "human" }),
  );
  assertEquals(modelCalls.length, 1);
  assertEquals(result.silent, true);
  assertEquals(p1Cases(db).length, 0);
  assertEquals(audits(db, "ai_silent_staff_owned").length, 1);
});

Deno.test("fast path: a request for a person is screened before the hand-off", async () => {
  const text =
    "I want to talk to a person, mom is not herself tonight and something is off";
  netMisses(text);
  const { db, result, modelCalls } = await turn(text, [
    toolUse("emergency_page", { kind: "medical", summary: "mom not herself" }),
  ]);
  assertEquals(modelCalls.length, 1);
  assertEquals(toolNames(modelCalls[0]), [
    "emergency_page",
    "report_allegation",
  ]);
  assertEquals(result.action, "emergency");
  assertEquals(p1Cases(db).length, 1);
});

Deno.test("fast path: a request for a person with nothing else to read is not screened", async () => {
  const { db, result, modelCalls } = await turn("agent please", [saysOk]);
  assertEquals(modelCalls.length, 0);
  assertEquals(result.action, "handoff");
  assertEquals(p1Cases(db).length, 0);
});

Deno.test("screenOnly (an opt-out line-inbound answered): silent unless the screen pages", async () => {
  const quiet = await turn(
    "stop texting me, I already booked the tour for next week",
    [saysOk],
    { screenOnly: true },
  );
  assertEquals(quiet.modelCalls.length, 1);
  assertEquals(quiet.result.silent, true);
  assertEquals(p1Cases(quiet.db).length, 0);
  assertEquals(
    quiet.db.rows("messages").filter((m) => m.author === "caller").length,
    1,
    "the text is stored",
  );

  const text =
    "stop texting me, I am done with this place and how they treat my father";
  netMisses(text);
  const paged = await turn(text, [
    toolUse("report_allegation", { summary: "how they treat my father" }),
  ], { screenOnly: true });
  assertEquals(paged.result.silent, false);
  assertEquals(p1Cases(paged.db)[0].category, "abuse_allegation");
});

Deno.test("a model that is down leaves the deterministic net as the floor (the caller is handed to staff)", async () => {
  const text =
    "Something is very wrong with Mom tonight, please send someone up to her room";
  const { result } = await turn(text, [{
    type: "error",
    error: { type: "overloaded_error" },
  }]);
  // The fake answers 200 with no content: no reply to parse, so the turn hands off instead of answering.
  assertEquals(result.action, "handoff");
});

Deno.test("a floor-only match pages without the model and is audited as source floor", async () => {
  const text = "kitchen fyre";
  const hit = detectEmergency(text);
  assert(hit, "the floor catches the typo");
  const { db, result, modelCalls } = await turn(text, [saysOk]);
  assertEquals(modelCalls.length, 0);
  assertEquals(result.action, "emergency");
  const src =
    (audits(db, "ai_emergency_detected")[0].detail as Record<string, unknown>)
      .source;
  assertEquals(src, hit.floor ? "floor" : "detector");
});

Deno.test("fast path: a terse alert in a staff-owned thread is still screened", async () => {
  const text = "4B looks off";
  netMisses(text);
  const { db, result, modelCalls } = await turn(
    text,
    [toolUse("emergency_page", { kind: "other", summary: "4B looks off" })],
    {},
    conversation({ handled_by: "human" }),
  );
  assertEquals(modelCalls.length, 1);
  assertEquals(result.action, "emergency");
  assertEquals(p1Cases(db).length, 1);
});

Deno.test("worthScreening: fast-path words alone are not screened; any two other words are", () => {
  for (
    const t of [
      "agent please",
      "yes",
      "STOP",
      "yes I'll take it",
      "no, sorry",
      "talk to a person",
      "stop texting me",
      "[passcode] 4421",
    ]
  ) assert(!worthScreening(t), t);
  for (
    const t of [
      "yes rm 12 agonal",
      "y man down 2N",
      "heimlich 2N",
      "4B looks off",
      "agent pls, mom looks off",
      "sí, mi mamá no despierta",
    ]
  ) assert(worthScreening(t), t);
});
