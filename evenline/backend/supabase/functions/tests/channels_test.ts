// Pure rules behind line-chat, broadcast-send, the voice/SMS texts, manual escalation and push targeting.
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import {
  CHAT_LIMITS,
  chatCors,
  cleanChatText,
  clientIp,
  MAX_CHAT_CHARS,
  sha256Hex,
  validClientMsgId,
  validSessionToken,
} from "../_shared/chat.ts";
import {
  audienceKinds,
  broadcastChannels,
  phiFindings,
  smsBroadcastText,
} from "../_shared/broadcast.ts";
import {
  isHospicePack,
  notice911,
  smsHelpText,
  smsStartConfirmation,
  smsStopConfirmation,
  textNotice,
  twilioHandlesKeyword,
  twilioHandlesOptIn,
  voiceGreeting,
} from "../_shared/line-text.ts";
import {
  fairShare,
  manualEscalationLevel,
  MAX_REPAGES,
  nextEscalationAt,
  type PushMember,
  wantsPush,
} from "../_shared/notify-core.ts";
import {
  aiDisclosure,
  CONFIDENCE_FLOOR,
  handoffPhrase,
  isHospice,
  SENTIMENT_FLOOR,
} from "../_shared/concierge.ts";
import { detectHumanRequest } from "../_shared/safety.ts";
import type { CarePack, Facility } from "../_shared/types.ts";

const facility: Facility = {
  id: "f1",
  org_id: "o1",
  name: "Cedar Glen Health & Rehab",
  care_type: "snf",
  timezone: "America/Chicago",
  phone: "+16155550177",
  address: "100 Example Rd, Nashville, TN 37000",
  active: true,
  settings: {
    oncall: {
      ladder: [{ role: "charge_nurse", phone: "+16155550111" }, {
        role: "don",
        phone: "+16155550113",
      }, { role: "administrator", phone: "+16155550112" }],
    },
  },
};

// ----------------------------------------------------------------------------- web chat

Deno.test("chat: session tokens and client message ids", () => {
  assert(validSessionToken(crypto.randomUUID()));
  assert(validSessionToken("A".repeat(22)));
  assert(!validSessionToken("short"));
  assert(!validSessionToken("has spaces in it but is long enough"));
  assert(!validSessionToken("x".repeat(129)));
  assert(!validSessionToken(42));
  assert(validClientMsgId("m-1"));
  assert(!validClientMsgId(""));
  assert(!validClientMsgId("../../etc"));
});

Deno.test("chat: text is cleaned and capped", () => {
  assertEquals(cleanChatText("  hello\u0000   there\u0007 "), "hello there");
  assertEquals(cleanChatText("line one\nline two"), "line one\nline two");
  assertEquals(
    cleanChatText("x".repeat(MAX_CHAT_CHARS + 50)).length,
    MAX_CHAT_CHARS,
  );
  assertEquals(cleanChatText(undefined), "");
});

Deno.test("chat: CORS only for allowed origins", () => {
  const allowed = ["https://www.cedarglen.example.com"];
  assertEquals(
    chatCors(
      "https://www.cedarglen.example.com",
      allowed,
    )["Access-Control-Allow-Origin"],
    "https://www.cedarglen.example.com",
  );
  assertEquals(
    chatCors("https://WWW.CEDARGLEN.example.com", allowed)["Vary"],
    "Origin",
  );
  assertEquals(chatCors("https://evil.example.net", allowed), {});
  assertEquals(chatCors(null, allowed), {});
});

Deno.test("chat: client IP, hashing and limits", async () => {
  assertEquals(
    clientIp(new Headers({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" })),
    "203.0.113.7",
  );
  assertEquals(clientIp(new Headers()), "unknown");
  assertEquals(
    await sha256Hex("abc"),
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  );
  assert(CHAT_LIMITS.session.limit < CHAT_LIMITS.ip.limit);
  assert(
    CHAT_LIMITS.session.total > 0,
    "anonymous sessions have a lifetime cap",
  );
});

// ----------------------------------------------------------------------------- broadcasts

Deno.test("broadcast: channels from the request, the row, or the legacy column", () => {
  assertEquals(
    broadcastChannels(["sms", "app"], { channel: "sms", channels: null }),
    ["sms", "push"],
  );
  assertEquals(
    broadcastChannels(undefined, {
      channel: "sms",
      channels: ["email", "push"],
    }),
    ["email", "push"],
  );
  assertEquals(broadcastChannels(undefined, { channel: "app", channels: [] }), [
    "push",
  ]);
  assertEquals(
    broadcastChannels(["fax"], { channel: "sms", channels: null }),
    null,
  );
  assertEquals(broadcastChannels([], { channel: "sms", channels: null }), null);
  assertEquals(
    broadcastChannels(undefined, { channel: "voice", channels: null }),
    null,
  );
  assertEquals(audienceKinds("everyone"), ["family", "resident", "staff"]);
  assertEquals(audienceKinds("families"), ["family"]);
});

Deno.test("broadcast: SMS text carries the opt-out footer and fits one long message", () => {
  const en = smsBroadcastText(facility, {
    title: "Flu clinic Friday",
    body: "Shots 9 to 12 in the activity room.",
  });
  assertEquals(
    en,
    "Cedar Glen Health & Rehab: Flu clinic Friday. Shots 9 to 12 in the activity room. Reply STOP to opt out.",
  );
  assert(
    smsBroadcastText(facility, {
      title: "Clínica",
      body: "Vacunas el viernes.",
    }, "es").endsWith("Responda STOP para cancelar."),
  );
  const long = smsBroadcastText(facility, {
    title: "Notice",
    body: "word ".repeat(400),
  });
  assert(long.length <= 1200 && long.endsWith("Reply STOP to opt out."));
});

Deno.test("broadcast: PHI check finds resident names and identifiers, never echoes them", () => {
  const residents = ["Marguerite Ellison", "Harold Brandtley"];
  assertEquals(
    phiFindings("Please welcome Marguerite Ellison to West Wing!", residents),
    ["resident_name"],
  );
  assertEquals(
    phiFindings("Happy birthday to Marguerite E. today", residents),
    ["resident_name"],
  );
  assertEquals(
    phiFindings("Harold J. Brandtley is back from the hospital", residents),
    ["resident_name"],
  );
  assertEquals(
    phiFindings("Born on 3/14/1941, our oldest resident", residents),
    ["date_of_birth"],
  );
  assertEquals(
    phiFindings("Bring your Medicare number to the open house", residents),
    ["record_number"],
  );
  assertEquals(
    phiFindings("Family open house Saturday 10 to 12 in the garden", residents),
    [],
  );
  assertEquals(
    phiFindings("Margaret from the front desk says hi", residents),
    [],
  );
});

// ----------------------------------------------------------------------------- voice / SMS texts

Deno.test("voice greeting always discloses the AI and the 9-1-1 line, even with a custom greeting", () => {
  const custom = {
    ...facility,
    settings: {
      ...facility.settings,
      ai: { greeting: "Are you calling about a resident or a tour?" },
    },
  };
  for (const f of [facility, custom]) {
    const g = voiceGreeting(f, "en");
    assertStringIncludes(g, "automated AI assistant");
    assertStringIncludes(g, "9-1-1");
  }
  assertStringIncludes(voiceGreeting(custom, "en"), "resident or a tour?");
  assertStringIncludes(
    voiceGreeting(facility, "es"),
    "inteligencia artificial",
  );
  assertStringIncludes(voiceGreeting(facility, "es"), "9-1-1");
});

Deno.test("911 notice (SPEC 3.2): the voice greeting starts with it, EN and ES; hospice adds its addendum second", () => {
  const snf = {
    care_type: "snf",
    emergency_rules: { advise_911: true },
  } as never;
  const hospice = {
    care_type: "hospice",
    emergency_rules: { advise_911: false },
  } as never;
  const en = voiceGreeting(facility, "en", snf);
  assert(
    en.startsWith(
      "If this is an emergency, hang up and call 9-1-1. Thank you for calling ",
    ),
    en,
  );
  assert(
    en.endsWith(
      "This is the virtual concierge, an automated AI assistant. How can I help you today?",
    ),
    en,
  );
  const es = voiceGreeting(facility, "es", snf);
  assert(
    es.startsWith(
      "Si es una emergencia, cuelgue y llame al 9-1-1. Gracias por llamar a ",
    ),
    es,
  );
  assert(es.endsWith("¿En qué le puedo ayudar?"), es);
  const h = voiceGreeting(facility, "en", hospice);
  assert(
    h.startsWith(
      "If this is an emergency, hang up and call 9-1-1. For a change in condition or a death at home, stay on the line and I'll page the hospice nurse. Thank you for calling",
    ),
    h,
  );
  assertStringIncludes(
    voiceGreeting(facility, "es", hospice),
    "Si es una emergencia, cuelgue y llame al 9-1-1. Si hay un cambio de salud o un fallecimiento en casa, quédese en la línea y avisaré a la enfermera de hospicio.",
  );
  // a custom greeting replaces only the question
  const custom = {
    ...facility,
    settings: {
      ...facility.settings,
      ai: { greeting: "Calling about a resident or a tour?" },
    },
  };
  const c = voiceGreeting(custom, "en", snf);
  assert(c.startsWith("If this is an emergency, hang up and call 9-1-1."), c);
  assert(
    c.endsWith("automated AI assistant. Calling about a resident or a tour?"),
    c,
  );
  assert(isHospicePack(hospice) && !isHospicePack(snf));
  assert(
    isHospicePack(
      { care_type: "home", emergency_rules: { advise_911: false } } as never,
    ),
    "advise_911 false counts as hospice",
  );
});

Deno.test("911 notice on text: standing sentence, hospice addendum, HELP and START carry it", () => {
  assertEquals(notice911("en"), "If this is an emergency, call 911.");
  assertEquals(notice911("es"), "Si es una emergencia, llame al 911.");
  const hospice = {
    care_type: "hospice",
    emergency_rules: { advise_911: false },
  } as never;
  assertEquals(
    textNotice("en", hospice, { phone: "+14235550100" }),
    "If this is an emergency, call 911. For a change in condition or a death at home, call the hospice nurse first, 24/7: +14235550100.",
  );
  assertEquals(
    textNotice("es", hospice, { phone: "+14235550100" }),
    "Si es una emergencia, llame al 911. Si hay un cambio de salud o un fallecimiento en casa, llame primero a la enfermera de hospicio, las 24 horas: +14235550100.",
  );
  assertEquals(
    textNotice(
      "en",
      { care_type: "alf", emergency_rules: { advise_911: true } } as never,
      { phone: null },
    ),
    "If this is an emergency, call 911.",
  );
  assertStringIncludes(
    smsHelpText(facility, false),
    "If this is an emergency, call 911.",
  );
  assertStringIncludes(
    smsHelpText(facility, true),
    "Si es una emergencia, llame al 911.",
  );
  assert(!smsHelpText(facility, false).includes("For emergencies call 911"));
  assertEquals(
    smsStartConfirmation(facility, false),
    `You're resubscribed to ${facility.name} texts. If this is an emergency, call 911. Reply STOP to opt out or HELP for help.`,
  );
  assertEquals(
    smsStartConfirmation(facility, true),
    `Volvió a suscribirse a los mensajes de ${facility.name}. Si es una emergencia, llame al 911. Responda STOP para no recibir más mensajes o AYUDA para ayuda.`,
  );
  for (const k of ["START", "unstop", "Yes."]) assert(twilioHandlesOptIn(k), k);
  for (const k of ["INICIAR", "subscribe", "opt in"]) {
    assert(!twilioHandlesOptIn(k), k);
  }
});

Deno.test("SMS keywords: Twilio answers exact STOP words; we confirm everything else", () => {
  for (const k of ["STOP", "stop", "Stop.", "unsubscribe", "QUIT!"]) {
    assert(twilioHandlesKeyword(k), k);
  }
  for (const k of ["Please stop texting me", "PARAR", "no more messages"]) {
    assert(!twilioHandlesKeyword(k), k);
  }
  assertStringIncludes(smsHelpText(facility, false), "Reply STOP");
  assertStringIncludes(smsHelpText(facility, false), "911");
  assertStringIncludes(smsHelpText(facility, true), "PARAR");
  assertStringIncludes(smsStopConfirmation(facility, false), "START");
  assertStringIncludes(smsStopConfirmation(facility, true), "INICIAR");
  // SPEC 3.2: STOP confirmations carry the standing 911 sentence (same as the demo's optOut()).
  assertStringIncludes(
    smsStopConfirmation(facility, false),
    "If this is an emergency, call 911.",
  );
  assertStringIncludes(
    smsStopConfirmation(facility, true),
    "Si es una emergencia, llame al 911.",
  );
  // SPEC 3.8: a booked tour stays booked, and the prospect is told so (the label is worked out at STOP time).
  assertStringIncludes(
    smsStopConfirmation(facility, false, "tomorrow 10:00 am"),
    "Your tour (tomorrow 10:00 am) is still booked; call us if you'd like to cancel it.",
  );
  assertStringIncludes(
    smsStopConfirmation(facility, true, "mañana 10:00 a. m."),
    "Su visita (mañana 10:00 a. m.) sigue reservada; llámenos si quiere cancelarla.",
  );
  assert(!smsStopConfirmation(facility, false, null).includes("tour"));
});

Deno.test("text channels disclose the AI and say how to reach a person", () => {
  const en = aiDisclosure(facility, "en");
  assertStringIncludes(en, "AI");
  assert(
    detectHumanRequest("agent"),
    "the word the disclosure suggests is understood",
  );
  assertStringIncludes(aiDisclosure(facility, "es"), "IA");
  assert(detectHumanRequest("agente"));
  assertStringIncludes(handoffPhrase("chat", "en"), "reply here");
  assertStringIncludes(handoffPhrase("sms", "en"), "911");
  assertEquals([CONFIDENCE_FLOOR, SENTIMENT_FLOOR], [0.7, -0.6]);
});

Deno.test("hospice rules apply to hospice packs and to any pack that does not advise 911", () => {
  const pack = (care_type: string, advise_911: boolean) =>
    ({ care_type, emergency_rules: { advise_911 } }) as unknown as CarePack;
  assert(isHospice(pack("hospice", true)));
  assert(isHospice(pack("home", false)));
  assert(!isHospice(pack("snf", true)));
});

// ----------------------------------------------------------------------------- escalation and push

Deno.test("manual escalation only goes up, within the ladder (+ re-pages for P1/P2)", () => {
  assertEquals(manualEscalationLevel(undefined, 0, 3, "P3"), { level: 1 });
  assertEquals(manualEscalationLevel(3, 1, 3, "P3"), { level: 3 });
  assertEquals(manualEscalationLevel(1, 2, 3, "P2"), {
    error: "level_not_higher",
  });
  assertEquals(manualEscalationLevel(2, 2, 3, "P2"), {
    error: "level_not_higher",
  });
  assertEquals(manualEscalationLevel(4, 0, 3, "P3"), {
    error: "level_out_of_range",
  });
  assertEquals(manualEscalationLevel(3 + MAX_REPAGES, 0, 3, "P1"), {
    level: 3 + MAX_REPAGES,
  });
  assertEquals(manualEscalationLevel(4 + MAX_REPAGES, 0, 3, "P1"), {
    error: "level_out_of_range",
  });
  assertEquals(manualEscalationLevel("two", 0, 3, "P1"), {
    error: "level_out_of_range",
  });
  assertEquals(manualEscalationLevel(1.5, 0, 3, "P1"), {
    error: "level_out_of_range",
  });
});

Deno.test("next escalation time: one step per rung, null once the ladder is used up", () => {
  const from = new Date("2026-12-06T12:00:00Z");
  assertEquals(
    nextEscalationAt(facility, { priority: "P3" }, 1, from),
    "2026-12-06T13:00:00.000Z",
  );
  assertEquals(nextEscalationAt(facility, { priority: "P3" }, 3, from), null);
  assertEquals(
    nextEscalationAt(facility, { priority: "P1" }, 3, from),
    "2026-12-06T12:05:00.000Z",
  );
  assertEquals(
    nextEscalationAt(facility, { priority: "P1" }, 3 + MAX_REPAGES, from),
    null,
  );
});

Deno.test("fair share: no single building fills the sweeper's batch", () => {
  const rows = [..."aaaaab"].map((facility_id, i) => ({ facility_id, i }));
  assertEquals(fairShare(rows, 2).map((r) => r.i), [0, 1, 5]);
});

Deno.test("push targeting: P1 always on, preferences respected, families only get family messages", () => {
  const m = (
    role: string,
    prefs: PushMember["notification_prefs"] = null,
    facility_ids = ["f1"],
  ): PushMember => ({
    user_id: "u",
    role,
    facility_ids,
    departments: [],
    phone: null,
    notification_prefs: prefs,
  });
  assert(wantsPush(m("director"), facility, "new_cases"));
  assert(
    !wantsPush(
      m("director", { new_cases: { push: false } }),
      facility,
      "new_cases",
    ),
  );
  assert(wantsPush(m("director", { p1: { push: false } }), facility, "p1"));
  assert(!wantsPush(m("staff", null, ["other"]), facility, "new_cases"));
  assert(wantsPush(m("owner", null, []), facility, "sla_breaches"));
  assert(!wantsPush(m("family"), facility, "p1"));
  assert(wantsPush(m("family"), facility, "broadcasts"));
  assert(
    !wantsPush(
      m("family", { broadcasts: { push: false } }),
      facility,
      "broadcasts",
    ),
  );
});
