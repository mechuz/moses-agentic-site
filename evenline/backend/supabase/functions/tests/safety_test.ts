// deno test supabase/functions/tests/  — pure unit tests, no network or database.
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  detectClinical,
  detectEmergency,
  detectHumanRequest,
  detectOfferReply,
  detectSmsKeyword,
  emergencyScript,
  extractPasscode,
  mentionsAny,
} from "../_shared/safety.ts";

Deno.test("emergencies are detected (en)", () => {
  const cases: [string, string][] = [
    ["My mother is having chest pain right now", "medical"],
    ["he can't breathe", "breathing"],
    ["Dad is not breathing!", "breathing"],
    ["She fell in the bathroom and hit her head", "fall_injury"],
    ["my husband fell and he can't get up", "fall_injury"],
    ["There's a fire in the kitchen", "fire"],
    ["I smell smoke on the second floor", "fire"],
    ["My dad is missing, nobody can find him", "missing_resident"],
    ["I can't find my mom, she wandered off", "missing_resident"],
    ["He is unresponsive", "medical"],
    ["she passed out in the dining room", "medical"],
    ["he says he wants to kill himself", "behavioral_crisis"],
    ["This is an emergency", "other"],
  ];
  for (const [text, kind] of cases) assertEquals(detectEmergency(text)?.kind, kind, text);
});

Deno.test("emergencies are detected (es)", () => {
  const cases: [string, string][] = [
    ["Mi mamá tiene dolor de pecho", "medical"],
    ["no puede respirar", "breathing"],
    ["mi papá se cayó y se golpeó la cabeza", "fall_injury"],
    ["hay un incendio", "fire"],
    ["mi abuela está desaparecida", "missing_resident"],
    ["no responde, está inconsciente", "medical"],
  ];
  for (const [text, kind] of cases) assertEquals(detectEmergency(text)?.kind, kind, text);
});

Deno.test("non-emergencies are not flagged", () => {
  const texts = [
    "When is the next fire drill?",
    "Can I update my emergency contact?",
    "The smoke detector in room 12 is chirping",
    "She fell last week and the doctor says she is healing well",
    "I can't find my glasses, did housekeeping see them?",
    "This is not an emergency, but the TV remote is broken",
    "My mom had no chest pain today, just wanted to check in",
    "What time is lunch?",
    "I want to fire my caregiver",
    "",
  ];
  for (const t of texts) assertEquals(detectEmergency(t), null, t);
});

Deno.test("clinical questions", () => {
  for (const t of ["What medication is she on?", "Is her blood pressure ok?", "¿Le dieron sus pastillas?", "He has a fever"]) {
    assert(detectClinical(t), t);
  }
  for (const t of ["What are visiting hours?", "Can I bring a cake for her birthday?"]) assert(!detectClinical(t), t);
});

Deno.test("human requests", () => {
  for (const t of ["human", "Can I talk to a real person?", "operator", "transfer me please", "quiero hablar con una persona", "0"]) {
    assert(detectHumanRequest(t), t);
  }
  for (const t of ["What time is dinner?", "My mother is a very humane person"]) assert(!detectHumanRequest(t), t);
});

Deno.test("SMS keywords match whole messages only", () => {
  assertEquals(detectSmsKeyword("STOP"), "stop");
  assertEquals(detectSmsKeyword(" stop. "), "stop");
  assertEquals(detectSmsKeyword("Unsubscribe"), "stop");
  assertEquals(detectSmsKeyword("start"), "start");
  assertEquals(detectSmsKeyword("HELP"), "help");
  assertEquals(detectSmsKeyword("please stop calling my mom at night"), null);
});

Deno.test("passcodes are extracted and redacted", () => {
  assertEquals(extractPasscode("my passcode is 4821"), { code: "4821", redacted: "my passcode is [passcode]" });
  assertEquals(extractPasscode("4 8 2 1")?.code, "4821");
  assertEquals(extractPasscode("four eight two one")?.code, "4821");
  assertEquals(extractPasscode("Four, eight, two, one.")?.code, "4821");
  assertEquals(extractPasscode("cuatro ocho dos uno")?.code, "4821");
  assertEquals(extractPasscode("it's 7395 thanks")?.redacted, "it's [passcode] thanks");
  assertEquals(extractPasscode("room 12"), null);
  assertEquals(extractPasscode("call me at +1 202 555 0101"), null); // phone numbers are longer than 8 digits
  assertEquals(extractPasscode("I have one question"), null);
});

Deno.test("call-off offer replies", () => {
  assertEquals(detectOfferReply("YES"), "yes");
  assertEquals(detectOfferReply("yes I'll take it"), "yes");
  assertEquals(detectOfferReply("Sí"), "yes");
  assertEquals(detectOfferReply("no"), "no");
  assertEquals(detectOfferReply("can't, sorry"), "no");
  assertEquals(detectOfferReply("what shift is it?"), null);
});

Deno.test("PHI gate word matching", () => {
  assert(mentionsAny("Marguerite is doing well today", ["Marguerite Ellison", "Marguerite"]));
  assert(mentionsAny("She's in room West 214B", ["West 214B"]));
  assert(!mentionsAny("Your request has been logged", ["Marguerite", "Ellison"]));
  assert(mentionsAny("Dolores está bien", ["Dolorés"])); // accent-insensitive
});

Deno.test("emergency scripts", () => {
  assert(emergencyScript("medical", "en", { elopement: false, voice: true }).includes("hang up and dial 9-1-1"));
  assert(emergencyScript("medical", "en", { elopement: false, voice: false }).includes("call 9-1-1"));
  assert(emergencyScript("missing_resident", "en", { elopement: true, voice: true }).includes("missing-resident protocol"));
  assert(emergencyScript("fall_injury", "es", { elopement: false, voice: true }).includes("9-1-1"));
});
