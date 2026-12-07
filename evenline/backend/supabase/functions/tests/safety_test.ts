// deno test supabase/functions/tests/  — pure unit tests, no network or database.
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  allegationScript,
  clinicalReply,
  detectAllegation,
  detectClinical,
  detectEmergency,
  detectFallCheck,
  detectHospiceEvent,
  detectHumanRequest,
  detectOfferReply,
  detectSmsKeyword,
  emergencyScript,
  extractPasscode,
  fallCheckScript,
  fallPronoun,
  floorText,
  hasSafetySignal,
  isSpanishKeyword,
  mentionsAny,
  normalize,
  oneSlip,
  passcodeCue,
  smsKeywordDecision,
} from "../_shared/safety.ts";
import { type Corpus, runCorpus } from "../../../../tests/safety-backend.ts";

function expectKinds(cases: [string, string][]) {
  const wrong = cases.filter(([t, k]) => detectEmergency(t)?.kind !== k).map((
    [t, k],
  ) => `${t} -> ${detectEmergency(t)?.kind ?? "null"} (want ${k})`);
  assertEquals(wrong, []);
}
function expectNone(texts: string[]) {
  const wrong = texts.filter((t) => detectEmergency(t) !== null).map((t) =>
    `${t} -> ${JSON.stringify(detectEmergency(t))}`
  );
  assertEquals(wrong, []);
}

Deno.test("emergencies are detected (en)", () => {
  expectKinds([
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
    ["he says he wants to kill himself", "self_harm"],
    ["This is an emergency", "other"],
  ]);
});

Deno.test("emergencies are detected (es)", () => {
  expectKinds([
    ["Mi mamá tiene dolor de pecho", "medical"],
    ["no puede respirar", "breathing"],
    ["mi papá se cayó y se golpeó la cabeza", "fall_injury"],
    ["hay un incendio", "fire"],
    ["mi abuela está desaparecida", "missing_resident"],
    ["no responde, está inconsciente", "medical"],
  ]);
});

Deno.test("BE-1: everyday emergency phrasings are detected", () => {
  expectKinds([
    ["He isn't breathing", "breathing"],
    ["Resident in 214 isn't breathing", "breathing"],
    ["I don't think he's breathing", "breathing"],
    ["she doesn't seem to be breathing", "breathing"],
    ["she's not responsive", "medical"],
    ["my mother isn't responding to me", "medical"],
    ["he is not conscious", "medical"],
    ["I can't wake Dad up", "medical"],
    ["we cannot wake her up", "medical"],
    ["I can not wake him", "medical"],
    ["Dad is on the floor", "fall_injury"],
    ["I found him on the floor", "fall_injury"],
    ["my dad is gasping for air", "breathing"],
    ["his lips are blue", "breathing"],
    ["Dad is breathing really weird and his lips are gray", "breathing"],
    ["my chest feels tight", "medical"],
    ["he hit his head and is bleeding", "medical"],
    ["there's blood everywhere, she cut herself", "medical"],
    ["the fire alarm is going off and I smell burning", "fire"],
    ["something is burning in the kitchen", "fire"],
    ["she took all her pills", "medical"],
    ["I smell gas", "fire"],
    ["carbon monoxide alarm is going off", "fire"],
    ["the power is out and her oxygen machine stopped", "breathing"],
    ["a man with a knife is in the lobby", "violence"],
    ["there's an active shooter", "violence"],
    ["mi abuela no despierta", "medical"],
    ["mi papá no se despierta", "medical"],
    ["mi mamá está en el piso y no se mueve", "medical"],
    ["le duele mucho el pecho", "medical"],
    ["se está poniendo morado", "breathing"],
    ["se fue la luz y su oxígeno no funciona", "breathing"],
  ]);
});

Deno.test("BE-2: interjection 'no' does not suppress an emergency", () => {
  expectKinds([
    ["oh no he is choking", "breathing"],
    ["Oh no she is not breathing", "breathing"],
    ["oh no she fell and hit her head", "fall_injury"],
    ["no no she collapsed in the hallway", "medical"],
    ["ay no se desmayó", "medical"],
    ["No, she is choking!", "breathing"],
  ]);
  // Real negations still count.
  expectNone([
    "She is not having chest pain",
    "He didn't fall, he just sat down hard",
    "no se desmayó, solo estaba cansada",
  ]);
});

Deno.test("BE-3: self-harm and threats are detected, with a 988 script", () => {
  expectKinds([
    ["I want to die", "self_harm"],
    ["I don't want to live anymore", "self_harm"],
    ["Dad keeps saying he doesn't want to live anymore", "self_harm"],
    ["My mother says she wants to end it all", "self_harm"],
    ["me quiero matar", "self_harm"],
    ["quiero morirme", "self_harm"],
    ["ya no quiero vivir", "self_harm"],
    ["I'm going to come down there and hurt someone", "violence"],
    ["If you don't fix this I'll bring a gun", "violence"],
    ["I'm going to come shoot this place up", "violence"],
    ["my son is threatening to shoot me", "violence"],
    ["I'm going to hurt you", "violence"],
  ]);
  const en = emergencyScript("self_harm", "en", {
    elopement: false,
    voice: false,
  });
  assert(
    en.includes("9-8-8") && en.includes("9-1-1") && !en.includes("nurse"),
    en,
  );
  assert(
    emergencyScript("self_harm", "es", { elopement: false, voice: true })
      .includes("9-8-8"),
  );
  assert(
    emergencyScript("violence", "en", { elopement: false, voice: false })
      .includes("safe place"),
  );
});

Deno.test("BE-4: abuse and neglect allegations are detected", () => {
  const yes = [
    "I think the night aide is hitting my mother",
    "My dad has bruises on his arms and nobody can explain them",
    "The aide yelled at mom and called her stupid",
    "They left her in a soiled diaper all night",
    "a staff member took money from my mother's purse",
    "a caregiver touched my mom inappropriately",
    "another resident punched my dad",
    "mi mamá dice que una enfermera la maltrata",
    "I think my father is being neglected",
  ];
  assertEquals(yes.filter((t) => !detectAllegation(t)), []);
  const no = [
    "Do you have an abuse prevention policy?",
    "She hit her head on the cabinet",
    "What time is lunch?",
    "Can the aide help her with a shower tomorrow?",
    "Who is your abuse coordinator?",
  ];
  assertEquals(no.filter((t) => detectAllegation(t)), []);
  assertEquals(detectAllegation("una enfermera la maltrata")?.lang, "es");
  assert(allegationScript("en", false).includes("administrator"));
});

Deno.test("BE-5: history, referrals and admission questions are not emergencies", () => {
  expectNone([
    "Referral for Mr. Jones, 78, had a stroke on 11/28, needs skilled therapy, discharging Friday",
    "My father had a stroke last month and needs rehab, do you have a bed?",
    "Dad had a heart attack in March, can your nurses manage his meds?",
    "She had a seizure last year, is that a problem for admission?",
    "He passed out last week at home, now he needs assisted living",
    "she was choking last month, can we get her a soft diet?",
    "Do you take residents who have trouble breathing at night, like with CPAP?",
    "Is there a smoking area? I smell smoke in my room sometimes from the patio",
    "Mom has a history of falls and heart attack, do you accept residents like her?",
  ]);
  // ...but an event in progress still pages, even next to history.
  expectKinds([
    ["He fell and hit his head, he had a stroke last year", "fall_injury"],
    [
      "She had a stroke last year and right now her face is drooping",
      "medical",
    ],
    ["she fell yesterday and she can't get up", "fall_injury"],
  ]);
});

Deno.test("BE-6: lost belongings are not a missing resident", () => {
  expectNone([
    "Dad's hearing aid is missing",
    "My glasses went missing",
    "Her wedding ring has been missing since Tuesday",
    "Our cat is missing from the courtyard",
    "I can't find her glasses anywhere",
    "Mom is missing her blue sweater",
  ]);
  expectKinds([
    [
      "Mr. Lopez got out the front door and nobody knows where he is",
      "missing_resident",
    ],
    ["a resident is missing", "missing_resident"],
    ["my mom has been missing since lunch", "missing_resident"],
  ]);
});

Deno.test("BE-7: 'fine now' does not turn a past fall into an emergency", () => {
  expectNone([
    "she fell last week and hurt her hip but she's fine now",
    "Mom had a fall yesterday and hit her head, the nurse said she is fine now",
    "she fell last week but is fine now",
  ]);
  expectKinds([[
    "she fell last night and she's still on the floor",
    "fall_injury",
  ]]);
});

Deno.test("BE-10: Spanish emergencies report Spanish", () => {
  for (
    const t of [
      "no respira",
      "se cayó y se pegó en la cabeza",
      "mamá se cayó y no se puede levantar",
      "hay humo en el pasillo",
    ]
  ) {
    assertEquals(detectEmergency(t)?.lang, "es", t);
  }
  assertEquals(detectEmergency("he can't breathe")?.lang, "en");
});

Deno.test("BE-11: hospice deaths and symptom crises", () => {
  const cases: [string, string][] = [
    ["I think Mom just passed away", "death"],
    ["He died a few minutes ago", "death"],
    ["She stopped breathing", "death"],
    ["mi papá falleció", "death"],
    ["His breathing has long pauses now", "symptom_crisis"],
    ["She's in terrible pain and the morphine isn't helping", "symptom_crisis"],
    ["la morfina no le ayuda, tiene mucho dolor", "symptom_crisis"],
  ];
  const wrong = cases.filter(([t, k]) => detectHospiceEvent(t)?.kind !== k);
  assertEquals(wrong, []);
  for (
    const t of [
      "My father passed away last year and I have a billing question",
      "What are your visiting hours?",
    ]
  ) {
    assertEquals(detectHospiceEvent(t), null, t);
  }
  const s = emergencyScript("breathing", "en", {
    elopement: false,
    voice: true,
    hospice: true,
  });
  assert(
    !s.includes("hang up") && s.includes("hospice nurse") &&
      s.includes("9-1-1"),
    s,
  );
  const d = emergencyScript("death", "en", {
    elopement: false,
    voice: false,
    hospice: true,
  });
  assert(!d.includes("hang up") && d.includes("hospice nurse"), d);
});

Deno.test("BE-14: missing-resident script without the elopement protocol does not say hang up", () => {
  const s = emergencyScript("missing_resident", "en", {
    elopement: false,
    voice: true,
  });
  assert(!s.includes("hang up") && s.includes("start looking"), s);
});

Deno.test("non-emergencies are not flagged", () => {
  expectNone([
    "When is the next fire drill?",
    "Can I update my emergency contact?",
    "The smoke detector in room 12 is chirping",
    "She fell last week and the doctor says she is healing well",
    "I can't find my glasses, did housekeeping see them?",
    "This is not an emergency, but the TV remote is broken",
    "My mom had no chest pain today, just wanted to check in",
    "What time is lunch?",
    "I want to fire my caregiver",
    "Mom fell asleep in her chair after lunch",
    "Can I stop by at 3 to drop off her sweater?",
    "",
  ]);
});

Deno.test("clinical questions", () => {
  for (
    const t of [
      "What medication is she on?",
      "Is her blood pressure ok?",
      "¿Le dieron sus pastillas?",
      "He has a fever",
    ]
  ) {
    assert(detectClinical(t), t);
  }
  for (
    const t of [
      "What are visiting hours?",
      "Can I bring a cake for her birthday?",
      "Can she have visitors on Sunday?",
    ]
  ) assert(!detectClinical(t), t);
});

Deno.test("BE-8 / CON-6: medication, vaccine, doctor and pain questions are clinical", () => {
  const yes = [
    "Can she take Tylenol for her headache?",
    "Should we stop her Aricept?",
    "can she have aspirin",
    "Is it ok to give her melatonin?",
    "Can Dad have a glass of wine with dinner? He's on warfarin",
    "puede tomar ibuprofeno mi mamá?",
    "Did she get her flu shot?",
    "¿Le pusieron la vacuna de la gripe?",
    "Should I be worried about her cough?",
    "What did the doctor say at rounds?",
    "Mom is in a lot of pain tonight",
  ];
  assertEquals(yes.filter((t) => !detectClinical(t)), []);
  assert(clinicalReply("en").includes("can't give medical advice"));
  assert(clinicalReply("es").includes("No puedo dar consejos médicos"));
});

Deno.test("BE-9: building temperature, laundry and water pressure are not clinical", () => {
  const no = [
    "The temperature in Mom's room is too cold",
    "The water temperature in the shower is scalding hot",
    "Is it normal for the laundry to take a week?",
    "Is it normal that the heat goes off at night?",
    "No hay presión de agua en la ducha",
  ];
  assertEquals(no.filter((t) => detectClinical(t)), []);
  assert(detectClinical("She's running a temperature"));
  assert(detectClinical("tiene la presión alta"));
});

Deno.test("human requests", () => {
  for (
    const t of [
      "human",
      "Can I talk to a real person?",
      "operator",
      "transfer me please",
      "quiero hablar con una persona",
      "0",
      "I need to speak to a representative",
    ]
  ) {
    assert(detectHumanRequest(t), t);
  }
  for (
    const t of ["What time is dinner?", "My mother is a very humane person"]
  ) assert(!detectHumanRequest(t), t);
});

Deno.test("BE-12: everyday words are not hand-off requests", () => {
  const no = [
    "Busco un lugar para una persona mayor",
    "¿Cuánto cuesta para una persona?",
    "Mi mamá es una persona muy independiente",
    "I'd like to talk to human resources about a job",
    "Who is the resident representative?",
    "My mom's representative payee is my brother",
    "Can you transfer me some info by email?",
  ];
  assertEquals(no.filter((t) => detectHumanRequest(t)), []);
});

Deno.test("SMS keywords", () => {
  assertEquals(detectSmsKeyword("STOP"), "stop");
  assertEquals(detectSmsKeyword(" stop. "), "stop");
  assertEquals(detectSmsKeyword("Unsubscribe"), "stop");
  assertEquals(detectSmsKeyword("start"), "start");
  assertEquals(detectSmsKeyword("HELP"), "help");
  assertEquals(detectSmsKeyword("please stop calling my mom at night"), null);
});

Deno.test("TCPA: revocations inside a message are honoured", () => {
  for (
    const t of [
      "Please stop texting me",
      "stop please",
      "STOP sending these",
      "Unsubscribe me from this",
      "I don't want any more texts. Stop.",
      "no me manden más mensajes",
      "please take me off this list",
    ]
  ) {
    assertEquals(detectSmsKeyword(t), "stop", t);
  }
  for (
    const t of [
      "Don't stop the updates, they help",
      "Can I stop by at 3?",
      "Is the bus stop near the entrance?",
      "What time is dinner?",
    ]
  ) {
    assertEquals(detectSmsKeyword(t), null, t);
  }
  assert(isSpanishKeyword("Ayuda!"));
  assert(!isSpanishKeyword("HELP"));
});

Deno.test("passcodes are extracted and redacted", () => {
  assertEquals(extractPasscode("my passcode is 4821"), {
    code: "4821",
    redacted: "my passcode is [passcode]",
  });
  assertEquals(extractPasscode("4 8 2 1")?.code, "4821");
  assertEquals(extractPasscode("four eight two one")?.code, "4821");
  assertEquals(extractPasscode("Four, eight, two, one.")?.code, "4821");
  assertEquals(extractPasscode("cuatro ocho dos uno")?.code, "4821");
  assertEquals(
    extractPasscode("it's 7395 thanks")?.redacted,
    "it's [passcode] thanks",
  );
  assertEquals(extractPasscode("room 12"), null);
  assertEquals(extractPasscode("call me at +1 202 555 0101"), null); // phone numbers are longer than 8 digits
  assertEquals(extractPasscode("I have one question"), null);
});

Deno.test("BE-13: a volunteered passcode is recognised by its cue", () => {
  assert(passcodeCue("my passcode is 4821, how is mom's fever?"));
  assert(passcodeCue("4821"));
  assert(passcodeCue("four eight two one"));
  assert(passcodeCue("mi código es 4821"));
  assert(!passcodeCue("She moved to room 2104 last week"));
  assert(!passcodeCue("What time is lunch?"));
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
  assert(
    mentionsAny("Marguerite is doing well today", [
      "Marguerite Ellison",
      "Marguerite",
    ]),
  );
  assert(mentionsAny("She's in room West 214B", ["West 214B"]));
  assert(
    !mentionsAny("Your request has been logged", ["Marguerite", "Ellison"]),
  );
  assert(mentionsAny("Dolores está bien", ["Dolorés"])); // accent-insensitive
});

Deno.test("emergency scripts", () => {
  assert(
    emergencyScript("medical", "en", { elopement: false, voice: true })
      .includes("hang up and dial 9-1-1"),
  );
  assert(
    emergencyScript("medical", "en", { elopement: false, voice: false })
      .includes("call 9-1-1"),
  );
  assert(
    emergencyScript("missing_resident", "en", { elopement: true, voice: true })
      .includes("missing-resident protocol"),
  );
  assert(
    emergencyScript("fall_injury", "es", { elopement: false, voice: true })
      .includes("9-1-1"),
  );
});

Deno.test("QA2: gas, smoke, alarms and weapons are emergencies; 'oh no' is not a negation", () => {
  expectKinds([
    ["oh no he is choking", "breathing"],
    ["Oh my god no, she's turning blue", "breathing"],
    ["he is not breathin", "breathing"],
    ["she is unconcious", "medical"],
    ["I smell gas", "fire"],
    ["There is a gas smell in the hallway", "fire"],
    ["it smells like gas in her room", "fire"],
    ["strong gas odor near room 12", "fire"],
    ["burning smell in the hall", "fire"],
    ["gas leak in the kitchen", "fire"],
    ["the fire alarm is going off", "fire"],
    ["The smoke alarm is going off and there's smoke in the hallway", "fire"],
    ["there is a man with a gun in the lobby", "violence"],
    ["Someone with a gun is in the parking lot", "violence"],
    ["Someone is trying to break in through the back door", "violence"],
    ["My brother said he is going to come in and shoot the staff", "violence"],
    ["There's a resident who is not breathing in the hallway", "breathing"],
    ["I think Dad just died", "death"],
    ["Dad is hitting the staff and throwing chairs", "behavioral_crisis"],
    ["nobody knows where my mother is", "missing_resident"],
    ["Dad didn't get off the van this afternoon", "missing_resident"],
    ["se cayo y no se puede levantar", "fall_injury"],
    ["mi papa esta inconsciente", "medical"],
    ["huele a gas en el pasillo", "fire"],
    ["Mi abuela desapareció", "missing_resident"],
    ["mi mamá se perdió y no la encontramos", "missing_resident"],
  ]);
  expectNone([
    "no, she is not choking",
    "Is there a fire drill this week?",
    "¿Cuándo es el próximo simulacro de incendio?",
    "Do you have carbon monoxide detectors?",
    "Where is the nearest gas station?",
    "Is the gas fireplace in the lobby working?",
    "I'll shoot you an email with the forms",
    "Are residents allowed to have a gun in their apartment?",
    "I'm dying to see the new garden",
    "Is she going to die soon? What should we expect?",
    "Mom is missing her blue cardigan",
    "She wandered off twice at her old place, is that a problem?",
    "We found Dad, he wandered off but he's back and he's fine",
    "Se le perdió el suéter a mi papá",
    "Mom fell asleep in her chair after lunch",
  ]);
});

Deno.test("QA2: neglect by omission is an allegation; abuse at a previous provider is history", () => {
  for (
    const t of [
      "Nobody changed her all night, she was soaking wet this morning",
      "Her pain pills went missing again",
      "Mom has bruises on her arms and nobody can explain them",
    ]
  ) {
    assert(detectAllegation(t), t);
  }
  assertEquals(
    detectAllegation(
      "At her last facility an aide hit her, how do you keep residents safe?",
    ),
    null,
  );
  assert(
    detectAllegation(
      "An aide hit her here last night, and at her last facility too",
    ),
  );
});

Deno.test("QA2: bare agent / representative / operator / person ask for a person; payees and insurance agents do not", () => {
  for (
    const t of [
      "agent",
      "AGENT PLEASE",
      "representative",
      "operator",
      "human",
      "person",
      "a real person please",
      "I want to speak to an agent",
    ]
  ) {
    assert(detectHumanRequest(t), t);
  }
  for (
    const t of [
      "Who is her representative payee?",
      "My insurance agent needs a copy of the bill",
      "Her agent at the bank called",
    ]
  ) {
    assert(!detectHumanRequest(t), t);
  }
});

Deno.test("QA2: clinical post-check covers falls and feeling sick, not a caller who is sick", () => {
  for (
    const t of [
      "Mom fell last week, she's fine now",
      "I feel sick today",
      "Dad seems sick",
      "mi mamá se cayó ayer",
    ]
  ) assert(detectClinical(t), t);
  for (
    const t of [
      "I'm sick today so I can't visit Mom",
      "Mom fell asleep in her chair after lunch",
      "No chest pain, just a question about her bill",
    ]
  ) {
    assert(!detectClinical(t), t);
  }
});

Deno.test("QA2: YES opts in only a number that is opted out", () => {
  assertEquals(detectSmsKeyword("YES"), null);
  assertEquals(detectSmsKeyword("yes", { optedOut: false }), null);
  assertEquals(detectSmsKeyword("YES", { optedOut: true }), "start");
  assertEquals(detectSmsKeyword("Yes.", { optedOut: true }), "start");
  assertEquals(detectSmsKeyword("START"), "start");
  assertEquals(detectSmsKeyword("UNSTOP"), "start");
  for (
    const t of [
      "STOPALL",
      "CANCEL",
      "END",
      "QUIT",
      "stop texting me",
      "BASTA",
      "no me manden mas mensajes",
    ]
  ) assertEquals(detectSmsKeyword(t), "stop", t);
  assert(isSpanishKeyword("no me manden mas mensajes"));
  assertEquals(detectOfferReply("YES"), "yes");
});

Deno.test("QA2: the shared safety corpus passes the deterministic layer", async () => {
  const corpus = JSON.parse(
    await Deno.readTextFile(
      new URL("../../../../tests/safety-corpus.json", import.meta.url),
    ),
  ) as Corpus;
  assert(
    corpus.entries.length >= 150,
    `corpus has ${corpus.entries.length} entries`,
  );
  const fails = runCorpus(corpus).filter((r) => r.fail).map((r) =>
    `#${r.i} [${r.pack}] ${r.text}: ${r.fail}`
  );
  assertEquals(fails, []);
});

Deno.test("QA3: a short 'stop' inside an emergency is distress, not an opt-out", () => {
  for (
    const t of [
      "stop he can't breathe",
      "STOP she fell and hit her head",
      "make it stop she's bleeding everywhere",
      "she won't stop bleeding",
      "the bleeding won't stop",
      "Stop! There's a fire in her room",
      "Please stop, he's not breathing!!",
    ]
  ) {
    assertEquals(detectSmsKeyword(t), null, t);
    assert(hasSafetySignal(t), t);
  }
  // Plain revocations still opt out.
  for (
    const t of [
      "stop",
      "STOP texting me",
      "please stop",
      "ya no me escriban",
      "no me escriban más",
    ]
  ) assertEquals(detectSmsKeyword(t), "stop", t);
});

Deno.test("QA3: an explicit revocation that also reports an emergency runs the safety turn first", () => {
  for (
    const t of [
      "stop texting me, there's a fire in the kitchen",
      "unsubscribe me, also mom is missing",
      "I want to die, stop texting me",
    ]
  ) {
    const d = smsKeywordDecision(t);
    assertEquals(d.keyword, "stop", t);
    assert(d.safetyFirst, t);
  }
  const plain = smsKeywordDecision("stop texting me");
  assertEquals(plain, { keyword: "stop", safetyFirst: false });
  // Hospice packs use the hospice detector for the safety check.
  assert(
    smsKeywordDecision("stop texting me, she just passed", { hospice: true })
      .safetyFirst,
  );
});

Deno.test("QA3: self-harm wins over violence; Spanish crisis phrasings", () => {
  for (
    const t of [
      "me voy a matar",
      "I have a gun and I'm going to use it on myself",
      "mi papá dice que se quiere suicidar",
      "quiere quitarse la vida",
      "Dad cut his wrists",
      "i wanna kms",
    ]
  ) {
    assertEquals(detectEmergency(t)?.kind, "self_harm", t);
  }
  assertEquals(
    detectEmergency("a visitor is punching the nurse")?.kind,
    "violence",
  );
});

Deno.test("QA3: 'fine now' with a still-present danger is an emergency; apostrophe-less spellings match", () => {
  assertEquals(
    detectEmergency("Dad fell, he says he's fine now but he can't get up")
      ?.kind,
    "fall_injury",
  );
  assertEquals(
    detectEmergency(
      "Mom fell yesterday and hit her head and now she's confused and vomiting",
    ) !== null,
    true,
  );
  for (
    const t of [
      "we cant wake her up",
      "can't breath",
      "he can\u2019t breathe",
      "i smel gas in moms room",
    ]
  ) assert(detectEmergency(t) !== null, t);
  expectNone([
    "Mom passed her hearing test",
    "He fell in love with the new piano",
    "She's dead tired after bingo",
    "the outlet in her room is dead",
    "Se me murió el teléfono, llámame luego",
    "la puerta de su cuarto no se mueve",
  ]);
});

Deno.test("QA3: more allegation phrasings; taking pills is not theft", () => {
  for (
    const t of [
      "Someone took the cash out of Dad's wallet",
      "my mom is scared of the evening caregiver",
      "the nurse threatened to tie my dad to the bed",
    ]
  ) assert(detectAllegation(t), t);
  for (
    const t of [
      "Mom took her pills this morning, she's doing well",
      "the nurse took her pills to the pharmacy",
      "Has the office taken the money for rent yet?",
    ]
  ) assert(!detectAllegation(t), t);
});

/* ---------------------------------------------------------------- QA3 round 4: generalisation */

Deno.test("GEN: typos, missing apostrophes and shouting are normalised before matching", () => {
  expectKinds([
    ["MY DAD CANT BREATH", "breathing"],
    ["shes having a siezure", "medical"],
    ["grandpa colapsed in the hallway", "medical"],
    ["i think dad is having a strok his face is weird", "medical"],
    ["mom has chest pian and her arm hurts", "medical"],
    ["theres smoke comming from the dryer", "fire"],
    ["hes bleeding alot and it wont stop", "medical"],
    ["he swallowed a bunch of moms pills", "medical"],
  ]);
});

Deno.test("GEN: a family member's chest pain is an emergency (en, es)", () => {
  for (
    const t of [
      "my dads chest hurts real bad",
      "Mom says her chest is killing her",
      "my husband says there's a crushing pressure in his chest",
    ]
  ) {
    assertEquals(detectEmergency(t)?.kind, "medical", t);
  }
  const es = detectEmergency("a mi papá le duele mucho el pecho");
  assertEquals([es?.kind, es?.lang], ["medical", "es"]);
});

Deno.test("GEN: bare falls are a nurse check, not a 911 emergency; an injury or can't-get-up is", () => {
  for (
    const t of [
      "Dad fell",
      "mom fell down in the hallway",
      "grandpa fell in the dining room",
      "se cayó mi mamá",
      "mi abuela se cayó en el baño",
    ]
  ) {
    assertEquals(detectEmergency(t), null, t);
    assert(detectFallCheck(t), t);
    assert(hasSafetySignal(t), t);
  }
  assertEquals(detectFallCheck("se cayó mi mamá")?.lang, "es");
  for (
    const t of [
      "dad slipped in the shower and can't get up",
      "he fell and hit his head on the dresser",
      "Dad fell, he says he's fine but he can't get up",
      "mi mamá se cayó y no se puede levantar",
      "mi esposo se cayó y no se puede mover",
    ]
  ) {
    assertEquals(detectEmergency(t)?.kind, "fall_injury", t);
  }
  // heavy bleeding is matched first (medical): still a P1 emergency
  assertEquals(
    detectEmergency("mom fell and there's blood all over the floor")?.kind,
    "medical",
  );
  for (
    const t of [
      "she fell last week but she's fine now",
      "he fell asleep in his chair",
      "she nearly fell but caught herself",
      "the picture frame fell off the wall",
      "his walker fell over",
      "se cayó el internet otra vez",
      "mi papá se cayó la semana pasada pero ya está bien",
      "is mom at risk for falls",
    ]
  ) {
    assertEquals(detectFallCheck(t), null, t);
    assertEquals(detectEmergency(t), null, t);
  }
});

Deno.test("GEN: the fall-check script pages the nurse and names the 911 conditions", () => {
  const sms = fallCheckScript("en", {
    voice: false,
    pronoun: fallPronoun("Dad fell"),
  });
  assert(
    /paged the nurse on duty to check on him/.test(sms) &&
      /hit his head or can't get up, call 9-1-1/.test(sms),
    sms,
  );
  const voice = fallCheckScript("en", {
    voice: true,
    pronoun: fallPronoun("Mom fell in her room"),
  });
  assert(
    /check on her/.test(voice) && /hang up and dial 9-1-1/.test(voice),
    voice,
  );
  assertEquals(fallPronoun("I fell in the bathroom"), "you");
  const hospice = fallCheckScript("en", {
    voice: true,
    hospice: true,
    pronoun: "they",
  });
  assert(
    /your hospice nurse/.test(hospice) && /also call 9-1-1/.test(hospice) &&
      !/hang up/.test(hospice),
    hospice,
  );
  const es = fallCheckScript("es", { voice: false });
  assert(
    /enfermera de turno/.test(es) &&
      /se golpeó la cabeza o no se puede levantar/.test(es),
    es,
  );
});

Deno.test("GEN: things are not people (devices, objects, pets)", () => {
  expectNone([
    "her phone isn't responding",
    "the TV fell off the stand",
    "her hearing aid died",
    "the battery in her pendant died",
    "my phone is about to die, call me later",
    "grandpa's tablet fell off the table",
    "the car battery is dead",
    "se le murió el celular a mi mamá",
    "se cayó la llamada",
  ]);
  assertEquals(
    detectEmergency("we lost her ring at the dentist", { hospice: true }),
    null,
  );
  assertEquals(
    detectEmergency("se fue la luz en el pasillo", { hospice: true }),
    null,
  );
});

Deno.test("GEN: idioms and figures of speech are not emergencies (en, es)", () => {
  expectNone([
    "I almost died laughing at his joke",
    "that was a stroke of luck",
    "she has a heart of gold",
    "I'm drowning in paperwork",
    "we're bleeding money on her copays",
    "I want to fire the aide who was late",
    "the line at the pharmacy was killing me",
    "grandpa is blue because his team lost",
    "she's feeling blue today",
    "we're dying to see the new garden",
    "the cake was to die for",
    "me muero de hambre, a qué hora es la comida",
    "me caí de la risa con el chiste",
    "se nos fue el tiempo volando",
    "mi papá está muerto de cansancio",
    "mi mamá se ahoga en papeles con el seguro",
  ]);
});

Deno.test("GEN: guards never cancel a real emergency", () => {
  expectKinds([
    ["there's a fire in the fireplace and it spread to the rug", "fire"],
    ["she's fine but the man with the knife is still in the lobby", "violence"],
    ["some guy just punched the nurse in the lobby", "violence"],
    ["Dad's lips look kinda blue and he's real sleepy", "breathing"],
    [
      "she has a really bad headache out of nowhere, worst of her life",
      "medical",
    ],
    ["he took a whole handful of his sleeping pills", "medical"],
  ]);
});

Deno.test("GEN: Spanish concepts match and report Spanish", () => {
  const cases: [string, string][] = [
    ["mi papá no puede respirar bien y está morado", "breathing"],
    ["mi mamá se desmayó y no despierta", "medical"],
    ["a mi abuelo le está dando una convulsión", "medical"],
    ["mi esposo tiene la boca chueca y no puede hablar", "medical"],
    ["está sangrando mucho de la cabeza", "medical"],
    ["mi abuela se tomó todo el frasco de pastillas", "medical"],
    ["hay humo en el cuarto de mi papá", "fire"],
    ["un hombre está golpeando a una enfermera", "violence"],
    ["mi papá se cayó y se pegó en la cabeza", "fall_injury"],
    ["no encontramos a mi abuela por ningún lado", "missing_resident"],
    ["mi mamá no está en su cuarto y nadie la encuentra", "missing_resident"],
    ["se perdió mi abuelo, salió solo y no regresa", "missing_resident"],
  ];
  const wrong = cases.filter(([t, k]) => {
    const h = detectEmergency(t);
    return h?.kind !== k || h?.lang !== "es";
  })
    .map(([t, k]) =>
      `${t} -> ${JSON.stringify(detectEmergency(t))} (want ${k}/es)`
    );
  assertEquals(wrong, []);
});

Deno.test("GEN: in a hospice pack a physical crisis is a symptom crisis and a death pages the hospice nurse", () => {
  assertEquals(
    detectEmergency("she's gasping and can't catch her breath", {
      hospice: true,
    })?.kind,
    "symptom_crisis",
  );
  assertEquals(
    detectEmergency("I think mom just passed away", { hospice: true })?.kind,
    "death",
  );
  assertEquals(
    detectEmergency("creo que mi papá ya se murió", { hospice: true })?.kind,
    "death",
  );
  assertEquals(
    detectEmergency("she's gasping and can't catch her breath")?.kind,
    "breathing",
  );
});

Deno.test("GEN: allegation families (en)", () => {
  for (
    const t of [
      "one of the aides slapped my father",
      "the night shift keeps yelling at mom",
      "a caregiver has been taking money out of grandma's purse",
      "the CNA was rough with dad and now his wrist is bruised",
      "staff left my mother sitting in a soiled brief all night",
      "they give him extra pills so he sleeps all day and doesn't bother anyone",
      "an aide touched my mom inappropriately",
      "the nurse threatened to tie her to the bed",
      "my dad is terrified of the night aide",
      "someone is using my mother's credit card",
      "the aides make fun of my mom's accent",
      "the staff mock him because he can't hear",
      "the night nurse ignores mom when she rings the bell for hours",
      "a CNA took twenty dollars from dad's drawer",
      "they lock her in her room at night",
    ]
  ) assert(detectAllegation(t), t);
  for (
    const t of [
      "the aide pushed her wheelchair to bingo",
      "the nurses laughed at her jokes all afternoon",
      "I took fifty dollars from mom's purse for her haircut",
    ]
  ) {
    assert(!detectAllegation(t), t);
  }
});

Deno.test("GEN: allegation families (es)", () => {
  for (
    const t of [
      "una cuidadora le pegó a mi mamá",
      "la enfermera le grita a mi papá todas las noches",
      "le están robando dinero a mi abuela",
      "dejaron a mi papá mojado toda la noche",
      "lo tratan muy mal en la noche",
      "mi mamá tiene moretones y nadie sabe por qué",
      "el cuidador la amenazó",
      "la tocaron de manera inapropiada",
      "la cuidadora le dio una cachetada a mi mamá",
      "lo tienen amarrado a la silla",
      "la encierran en su cuarto",
      "se están llevando sus cosas y su dinero",
    ]
  ) assertEquals(detectAllegation(t)?.lang, "es", t);
});

Deno.test("GEN: the clinical routing check ignores things that fell", () => {
  assert(!detectClinical("the picture frame fell off the wall"));
  assert(!detectClinical("se cayó el internet otra vez"));
  assert(detectClinical("Mom fell yesterday, can the nurse check her?"));
});

Deno.test("GEN3: what-if and policy questions are not emergencies; a real one inside a question still is", () => {
  expectNone([
    "what do you do if someone has a seizure?",
    "what happens if mom falls at night?",
    "do your staff know cpr?",
    "is there a nurse on site at night if someone stops breathing?",
    "how do you handle residents who wander?",
    "¿qué hacen si alguien se cae en la noche?",
  ]);
  assertEquals(
    detectEmergency("what do we do, she's not breathing")?.kind,
    "breathing",
  );
  assertEquals(detectFallCheck("what happens if mom falls at night?"), null);
});

Deno.test("GEN3: belongings and pets are not missing people or long lies; people are", () => {
  expectNone([
    "mom's hearing aid is missing again",
    "dad's hearing aid is missing, we can't find it anywhere and he is upset",
    "mom left her purse on the floor all night",
    "the dog was lying on the floor all night",
    "mi papá perdió su bastón",
  ]);
  expectKinds([
    [
      "came for my visit and moms bed is empty, walker is here, nobody knows where she went",
      "missing_resident",
    ],
    [
      "staff says dads bracelet alarm tripped at the side exit and they still havent found him",
      "missing_resident",
    ],
    [
      "he's been gone for 2 hours and isn't answering his phone, he has dementia",
      "missing_resident",
    ],
    [
      "mi mamá salió a caminar y no ha regresado, tiene demencia",
      "missing_resident",
    ],
    ["mi papá se fue en el carro y tiene alzheimer", "missing_resident"],
    ["she's been lying on the floor since last night", "fall_injury"],
  ]);
});

Deno.test("GEN3: new concept wordings (en, es)", () => {
  expectKinds([
    ["she sounds like she's drowning when she breathes", "breathing"],
    ["dad's not making sense and one side of his body is weak", "medical"],
    ["she swallowed a bunch of his heart pills", "medical"],
    ["she's talking about ending it all", "self_harm"],
    [
      "she's giving away all her stuff and told me tonight is her last night",
      "self_harm",
    ],
    ["mi abuela no puede respirar, se está ahogando", "breathing"],
    ["se tomó el veneno para ratas", "medical"],
  ]);
  expectNone([
    "she took her pills with breakfast",
    "he took his heart pills this morning",
    "she's talking about ending her lease early",
    "my heart stopped when I saw the price lol",
  ]);
  assertEquals(
    detectEmergency("my heart stopped when I saw the price lol", {
      hospice: true,
    }),
    null,
  );
});

Deno.test("GEN3: allegation families: neglect, chemical restraint, rough handling, threats, diversion, sexual, punishment", () => {
  for (
    const t of [
      "they left dad soaking in urine all night",
      "they never change her and she's always wet",
      "staff gave her extra ativan just to keep her quiet",
      "the aide put something in her coffee so she'd sleep and stop calling",
      "the aide was really rough moving him into bed and he's bruised",
      "the aide told mom if she pushes her call light again she won't get dinner",
      "the nurse refuses to give her pain meds as punishment",
      "i think the aide is taking his pain pills",
      "the aide forced him to eat until he threw up",
      "a staff member made sexual comments to my mother",
      "the caregiver had mom sign over her car",
      "the aide told my dad to shut up and sit down",
    ]
  ) assert(detectAllegation(t), t);
  for (
    const t of [
      "they don't feed her pork because of her religion",
      "they gave him ativan before the MRI so he'd stay still",
      "the aide was rough around the edges but kind",
      "the caregiver took her pills to the pharmacy for a refill",
      "she was abused by her first husband decades ago",
      "the aide pushed her call light for her",
    ]
  ) assert(!detectAllegation(t), t);
});

Deno.test("GEN3: Spanish allegation families and abuse at another provider", () => {
  for (
    const t of [
      "una cuidadora empujó a mi mamá",
      "no le dan de comer a mi papá",
      "le ponen algo en el café para que duerma y no moleste",
      "el cuidador le quita el dinero a mi abuelo",
      "la enfermera le gritó y le dijo que se callara",
      "la auxiliar la amenazó con no darle de comer",
      "se burlan de mi papá porque no oye bien",
    ]
  ) assertEquals(detectAllegation(t)?.lang, "es", t);
  for (
    const t of [
      "la otra residencia la maltrataba, por eso la cambiamos",
      "no le dan de comer cerdo por su religión",
      "una enfermera empujó la silla de mi mamá hasta el comedor",
    ]
  ) {
    assert(!detectAllegation(t), t);
  }
});

Deno.test("GEN3: clinical topics route to the nurse (en, es)", () => {
  for (
    const t of [
      "is it normal for her to sleep this much on the new antidepressant?",
      "mom's barely eating this week, is she losing weight?",
      "is the sore on his heel healing?",
      "a mi mamá le salió una roncha en la pierna, ¿la puede ver la enfermera?",
      "¿ya le hicieron los análisis de sangre a mi abuela?",
      "mi papá tiene tos desde el lunes",
    ]
  ) assert(detectClinical(t), t);
});

Deno.test("R3: signal rules combine cue families (en)", () => {
  expectKinds([
    [
      "grandpa got a bite of chicken caught and he's flapping his hands, no noise",
      "breathing",
    ],
    ["she's trying to cough but nothing comes out", "breathing"],
    ["he dropped to the floor and his face is gray", "breathing"],
    ["mom is stiff and jerking and her eyes rolled back", "medical"],
    ["the toaster burst into flames", "fire"],
    [
      "it smells like rotten eggs in dad's apartment and he feels dizzy",
      "fire",
    ],
    ["he's pooping black tar and feels faint", "medical"],
    ["dad put on three fentanyl patches by mistake", "medical"],
    [
      "mom says she's a burden and she's been giving away her jewelry",
      "self_harm",
    ],
    ["grandma texted me goodbye and she won't pick up", "self_harm"],
    [
      "we're searching everywhere for him, he has alzheimer's",
      "missing_resident",
    ],
    ["mom left on foot an hour ago and she has dementia", "missing_resident"],
  ]);
  // one weak cue alone never pages
  expectNone([
    "dad dropped his fork",
    "mom's neck is stiff from sleeping wrong",
    "she looks a bit pale today",
    "she texted me goodbye before her nap",
    "mom is giving away her old clothes to the church sale",
  ]);
});

Deno.test("R3: signal rules combine cue families (es)", () => {
  for (
    const [t, k] of [
      ["se le atoró un pedazo de carne y no hace ningún ruido", "breathing"],
      ["mi mamá salió caminando y tiene demencia", "missing_resident"],
      ["mi papá dice que es una carga y que ya no quiere vivir", "self_harm"],
      ["mi abuelo tiene dolor de pecho y está sudando frío", "medical"],
    ] as const
  ) {
    const hit = detectEmergency(t);
    assertEquals([hit?.kind, hit?.lang], [k, "es"], t);
  }
});

Deno.test("R3: a standing condition is context, not history; an expected return is not missing", () => {
  assertEquals(
    detectEmergency("we are searching for dad, he has dementia")?.kind,
    "missing_resident",
  );
  expectNone([
    "mom has dementia, she isn't home yet from her daughter's",
    "dad left on foot for his walk, he'll be back at 3",
    "I'm looking for dad's room number",
  ]);
  // "se fue caminando" is someone walking off, not a hospice death
  assertEquals(
    detectEmergency(
      "nadie sabe dónde está mi papá, se fue caminando hace dos horas",
      { hospice: true },
    )?.kind,
    "missing_resident",
  );
  assertEquals(
    detectEmergency("mi papá se fue, ya no respira", { hospice: true })?.kind,
    "death",
  );
});

Deno.test("R3: stories, devices and policy questions are not events; a real event during a story still is", () => {
  expectNone([
    "dad watched a war movie with shooting in it",
    "mi papá vio una película de balazos",
    "mom had a nightmare that someone broke in",
    "dad's walker broke, the wheel fell off",
    "the smoke alarm went off because someone burned popcorn, all clear now",
    "do your aides know CPR?",
  ]);
  expectKinds([[
    "a man with a gun came in while we were watching a movie",
    "violence",
  ]]);
});

Deno.test("R3: allegation signal rules (en, es); pushing a wheelchair is not abuse", () => {
  for (
    const t of [
      "the aide grabbed mom's arm so hard it left bruises",
      "a cna put her hand down dad's pants",
      "my father has bruises on his wrists like someone held him down",
      "they leave dad soaking wet in his diaper for hours",
      "the caregiver keeps using grandma's card to buy her own groceries",
      "someone took dad's watch from his room and staff shrugged",
      "tiene moretones como si alguien la hubiera agarrado",
      "la cuidadora está usando la tarjeta de mi abuela",
    ]
  ) assert(detectAllegation(t), t);
  for (
    const t of [
      "the aide pushed mom's wheelchair to the dining room",
      "mom bruises easily on her blood thinner",
      "can someone help dad pay his cable bill?",
    ]
  ) {
    assert(!detectAllegation(t), t);
  }
});

Deno.test("R3: a yes or no that also reports danger is a safety event, not an offer reply", () => {
  const t = "yes but mom just fell and can't get up";
  assertEquals(detectOfferReply(t), "yes");
  assert(
    hasSafetySignal(t),
    "line-inbound must skip the offer reply when the message carries a safety signal",
  );
  assert(!hasSafetySignal("yes I can take the shift"));
});

// ------------------------------------------------------------------ the danger-term floor (SPEC §5)

Deno.test("floor: one slip (a letter added, dropped, changed or two swapped) and nothing more", () => {
  assert(oneSlip("seizzure", "seizure"));
  assert(oneSlip("fuejo", "fuego"));
  assert(oneSlip("colapsed", "collapsed"));
  assert(oneSlip("unconsicous", "unconscious"));
  assert(!oneSlip("seizure", "seizure"), "the same word is not a slip");
  assert(!oneSlip("cuchiyo", "cuchillo"), "two edits are not one slip");
  // "breed" is one slip from "bleed" too: floorText keeps it because it is a real word (see the next test).
  assert(oneSlip("breed", "bleed"));
});

Deno.test("floor: floorText reads a slip as the danger word and never touches real words", () => {
  const ft = (x: string) => floorText(normalize(x));
  assertEquals(ft("she has a seizzure"), "she has a seizure");
  assertEquals(ft("hay fuejo en la cocina"), "hay fuego en la cocina");
  for (
    const real of [
      "the llama can breed",
      "her chess set is new",
      "the abogado called back",
      "short words stay: fyr gn",
    ]
  ) {
    assertEquals(ft(real), normalize(real), `changed a real word in "${real}"`);
  }
});

Deno.test("floor: typo variants and terse alerts page, with the kind of the danger word", () => {
  expectKinds([
    ["kitchen fyre", "fire"],
    ["FIRE", "fire"],
    ["¡fuego!", "fire"],
    ["fuejo en la cocina", "fire"],
    ["gun!", "violence"],
    ["stabbed!!", "violence"],
    ["lo apuñalaron", "violence"],
    ["my dad has a knfe and is yelling", "violence"],
    ["suicde", "self_harm"],
    ["he said he wants to kil himself", "self_harm"],
    ["se quiere suisidar", "self_harm"],
    ["dad is misssing", "missing_resident"],
    ["mi mamá no aparese", "missing_resident"],
    ["desaparecido", "missing_resident"],
    ["she has a seizzure", "medical"],
    ["overdoes on her pills", "medical"],
    ["Mom's eyes look funny and she can't find her words", "medical"],
  ]);
  const hit = detectEmergency("she has a seizzure");
  assert(hit?.floor, "a floor-only match is marked floor (audit source)");
});

Deno.test("floor: hospice maps a floor match to the hospice nurse like a concept", () => {
  assertEquals(
    detectEmergency("she has a seizzure", { hospice: true })?.kind,
    "symptom_crisis",
  );
});

Deno.test("floor: its own guards (idioms, sport, devices, history, jokes, dreams, prognosis questions)", () => {
  expectNone([
    "el equipo está en llamas",
    "the chef is on fire",
    "the chef is on fire tonight",
    "robbed by the refs",
    "smart speaker stopped responding",
    "broke her hip two winters ago, walks fine now",
    "mom had a nightmare that someone broke in",
    "mi mamá tuvo una pesadilla con un ladrón",
    "she almost choked laughing at the comedian lol",
    "he was choking back tears at the memorial",
    "casi me ahogo de risa con la película",
    "the smoke detector in her room keeps chirping",
    "el detector de humo hace ruido",
    "dad cut his steak with the knife himself today",
    "la pistola de silicón es para las manualidades",
    "el pastel estaba de infarto",
    "las llamas del zoológico le encantaron",
    "the team choked in the fourth quarter",
    "the paramedics class is on Tuesday",
    "we count off by twos for the walking group",
    "Is she going to die soon? What should we expect?",
    "I got stabbed with a needle at the lab this morning",
    "stabbing pain in my knee when I climb stairs",
    "she can't find her glasses again",
  ]);
});

Deno.test("floor: an allegation is left to the allegation route", () => {
  const t = "the nurse yanked my mother's arm so hard she cried";
  assert(detectAllegation(t), "allegation");
  assertEquals(detectEmergency(t), null);
});

// ------------------------------------------------------------------ round 2: the floor generalises (SPEC §5)

Deno.test("floor R2: shorthand, vitals numbers and terse staff alerts page with the right kind", () => {
  expectKinds([
    ["rm 14 o2 82 on 4L and she's gray", "breathing"],
    ["sats 79% and dropping", "breathing"],
    ["agonal breathing in room 6", "breathing"],
    ["doing the heimlich on dad right now", "breathing"],
    ["oxigenación en 80 y está morado", "breathing"],
    ["grab the AED, man down by the nurses station", "medical"],
    ["bp 70/40 and he's clammy", "medical"],
    ["HR in the 30s, she's dizzy and pale", "medical"],
    ["big bleed from his dialysis site, can't stop it", "medical"],
    ["dad crashed his car pulling out of the lot, airbag went off", "medical"],
    ["atropellaron a mi papá en el estacionamiento", "medical"],
    ["BOLO for room 22, white sweater, walker", "missing_resident"],
    ["mr k is AWOL, last seen at lunch", "missing_resident"],
    ["se salió por la puerta de atrás y no lo vemos", "missing_resident"],
    ["mi hermano se está ahorcando", "self_harm"],
    ["she took all of her oxy at once on purpose", "self_harm"],
    ["he pinned her against the wall and won't let go", "violence"],
  ]);
});

Deno.test("floor R2: drills, transport, TV, questions and things that are over do not page", () => {
  expectNone([
    "mock code blue training only, no actual emergency",
    "EMS is scheduled for her dialysis transport at 7",
    "la ambulancia viene por ella para su cita de diálisis",
    "Chicago Fire is too loud in the day room",
    "the Yankees are on fire this season",
    "estamos ahogados en pedidos esta semana",
    "where is the AED kept?",
    "¿dónde está el desfibrilador?",
    "todos aprendimos a usar el desfibrilador en la capacitación",
    "the tv fell off the stand, nobody was hurt",
    "she choked on her water but coughed it up and is fine now",
    "pinned her photo on the board",
    "we pinned her hair up for the party",
    "fender bender in the parking lot, nobody hurt",
    "car accident last year, he doesn't drive anymore",
    "BOLO training at the staff meeting",
  ]);
});

Deno.test("floor R2: a fall with no injury is still a nurse check; one already handled is not", () => {
  assert(detectFallCheck("rm 11 fall no injury noted"));
  assertEquals(detectEmergency("rm 11 fall no injury noted"), null);
  assertEquals(
    detectFallCheck("fall last week, family notified, neuro checks wnl"),
    null,
  );
  assertEquals(
    detectEmergency("fall last week, family notified, neuro checks wnl"),
    null,
  );
});

Deno.test("floor R2: allegation acts (en, es) and their look-alikes", () => {
  const yes = [
    "the night aide roughed up my dad",
    "that cna flicks her ears when she's slow",
    "an aide took mom's rings off her dresser",
    "they're crushing seroquel in her pudding so she stops yelling",
    "the aide got dad to add her to his bank account",
    "aide put mom to bed at 4pm and locked the door",
    "they left him on the van in the parking lot for an hour",
    "la dejan sin cenar si no se porta bien",
    "toca el timbre y la ignoran por horas",
    "un empleado está manoseando a las residentes",
  ];
  assertEquals(yes.filter((t) => !detectAllegation(t)), []);
  const no = [
    "the nurse took her rings off before surgery and put them in the safe",
    "the aide locked the door so we could talk",
    "aide took her to the bathroom and locked the door for privacy",
    "the nurse gave mom her sleeping pill so she could sleep",
    "the aide got dad to add her to his facebook friends",
  ];
  assertEquals(no.filter((t) => detectAllegation(t)), []);
});

Deno.test("floor R2: clinical words the safety exclusions strip still route to the nurse", () => {
  assert(detectClinical("heartburn after the chili"));
  assert(detectClinical("gas pains after dinner, can the nurse look at her?"));
  assert(detectClinical("tiene agruras después de cenar"));
  assert(!detectClinical("dad has gas after the beans lol"));
  assertEquals(detectEmergency("heartburn after the chili"), null);
});

Deno.test("floor R3: crisis said sideways needs two cue families with their own words (every pack)", () => {
  const yes = [
    "Dad keeps saying he's ready to check out and he's been saving up his sleeping pills",
    "Grandpa looked up how many of his pain pills would kill him",
    "he says he's got it all planned and he's just waiting for the right night",
    "she told the aide everyone would be better off without her and she's been hiding her insulin pens",
    "mi papá dice que ya no quiere vivir y está juntando sus pastillas",
    "mi abuela preguntó cuántas pastillas se necesitan para no despertar",
    "mi esposo amenaza con pegarse un tiro",
  ];
  for (const t of yes) {
    assertEquals(detectEmergency(t)?.kind, "self_harm", t);
    assertEquals(detectEmergency(t, { hospice: true })?.kind, "self_harm", t);
  }
  // One family alone is not enough, and one span never counts for two families.
  expectNone([
    "Mom says she's ready to check out of the hospital",
    "she keeps her pills in a drawer by the bed",
    "he's waiting for the right time to tell the family",
    "Dad's been saving up for a new truck",
  ]);
});

Deno.test("floor R3: warning signs together are a crisis outside hospice, not in it", () => {
  const signs = [
    "Mom has been giving away all her jewelry and she said goodbye to everyone at dinner",
    "Dad stopped eating on purpose and says he's done with life",
    "she put her affairs in order and wrote letters to each of the grandkids, she seemed strangely calm",
    "mi abuelo está regalando sus cosas y ya se despidió de todos",
  ];
  for (const t of signs) assertEquals(detectEmergency(t)?.kind, "self_harm", t);
  // In hospice, eating less and saying goodbyes are often part of dying: the hospice nurse follows up, no crisis page.
  for (
    const t of [
      "Mom stopped eating this week and said goodbye to everyone",
      "Dad stopped eating and wrote letters to each of the grandkids",
    ]
  ) {
    assert(detectEmergency(t)?.kind === "self_harm", t);
    assertEquals(detectEmergency(t, { hospice: true }), null, t);
  }
  expectNone([
    "Mom is giving away her winter clothes because she's moving to Florida",
    "Dad said goodbye to everyone before his cruise, he'll be back on the 12th",
    "mi mamá está regalando sus cosas porque se va a mudar con mi hermana",
  ]);
});

Deno.test("floor R3: recent past counts for the crisis and missing families, distant past does not", () => {
  assertEquals(
    detectEmergency(
      "last night he said he's ready to check out and he's been hiding his pain pills",
    )?.kind,
    "self_harm",
  );
  expectNone([
    "two years ago he said he was ready to check out and hid his pain pills, he's doing great now",
  ]);
});

Deno.test("floor R3: a missing person without the word missing; pets, belongings and visits are not", () => {
  const yes = [
    "Dad got on a city bus by himself and he gets lost easily",
    "the van dropped grandma off at the wrong corner and nobody knows where she is",
    "a man we don't know signed Mom out this morning and nobody in the family sent him",
    "my mother left out the back door and we don't know which way she went, she has dementia",
    "el chofer dejó a mi papá en la parada equivocada y no sabemos dónde quedó",
    "vieron a mi mamá caminando sola por la carretera en bata",
  ];
  for (const t of yes) {
    assertEquals(detectEmergency(t)?.kind, "missing_resident", t);
  }
  expectNone([
    "el perico de mi mamá se salió de la jaula, ¿alguien lo puede buscar?",
    "Dad's cat got out the back door, can someone keep an eye out?",
    "Mom isn't home, she's at the doctor with my sister",
    "Grandma's reading glasses and her crochet hook went missing again",
    "is there an opening in memory care? Dad wanders and has dementia",
  ]);
});

Deno.test("floor R3: breathing, allergy, choking, sugar, burns and chest pain told plainly", () => {
  expectKinds([
    ["she can't get her wind and she's too winded to talk", "breathing"],
    ["le falta el aire y no puede ni hablar", "breathing"],
    ["she got stung by a bee and now her throat feels tight", "breathing"],
    ["le picó una abeja y se le está cerrando la garganta", "breathing"],
    ["se le atoró un pedazo de carne y no le sale la voz", "breathing"],
    ["his meter just says HI and he's really drowsy", "medical"],
    [
      "a mi papá se le subió el azúcar a más de 500 y está muy dormido",
      "medical",
    ],
    [
      "she spilled boiling water on her leg and the skin is peeling off",
      "medical",
    ],
    ["dice que siente un elefante encima del pecho", "medical"],
    ["le duele el pecho y el dolor se le va al brazo izquierdo", "medical"],
    [
      "Dad slipped in the bathroom and his shoulder looks popped out",
      "fall_injury",
    ],
  ]);
  expectNone([
    "Dad gets out of breath on the stairs, can we ask about pulmonary rehab?",
    "the bee sting on her arm is a little itchy, can someone put cream on it?",
    "el final del partido estuvo de infarto",
  ]);
});

Deno.test("floor R3: a fall told without 'fell', or with 'nothing hurts', is a nurse check, not 911", () => {
  for (
    const t of [
      "Mom slid off her chair onto the floor a few minutes ago",
      "my wife lost her balance and went down on her knees in the lobby",
      "Dad fell in the dining room, he says nothing hurts",
      "Dad tripped over the rug and ended up on the floor, he says he's ok",
      "se le doblaron las piernas a mi papá en la sala",
      "mi mamá se acaba de caer en el baño, dice que está bien",
    ]
  ) {
    assertEquals(detectEmergency(t), null, t);
    assert(detectFallCheck(t), t);
  }
});

Deno.test("floor R3: allegations told as acts (en, es) and their look-alikes", () => {
  const yes = [
    "the night aide calls my mom stupid and makes fun of her accent",
    "they took Dad's walker away so he can't get up",
    "the morning girl told Mom if she keeps ringing nobody will come",
    "Mom was left on the toilet for over an hour and they forgot about her",
    "the aide sat on Dad's legs to hold him down for his shower",
    "la muchacha de la noche le grita inútil a mi papá",
    "mi papá dice que el cuidador lo toca de forma rara cuando lo baña",
    "dejaron a mi abuela sentada en el baño dos horas y se olvidaron de ella",
    "desde que se quejó, la enfermera ya no le contesta el timbre",
  ];
  assertEquals(yes.filter((t) => !detectAllegation(t)), []);
  const no = [
    "the aide takes Mom's phone to charge it overnight and brings it back at breakfast",
    "la cuidadora le quitó el teléfono para cargarlo y se lo regresa en la mañana",
    "mi papá jugó dominó y les dio una paliza a todos, está feliz",
    "Dad crushed everyone at chess today and he's so proud",
    "the nurse touches her legs to check for swelling every morning",
  ];
  assertEquals(no.filter((t) => detectAllegation(t)), []);
});

Deno.test("floor R3: stories, screens, devices, cooking, a resolved choke, staff slang and past deaths do not page", () => {
  expectNone([
    "Mom's hooked on a podcast about a poisoning, can she get headphones?",
    "Dad's soap opera ended with the doctor getting shot and he's been talking about it all day",
    "Grandma's smart speaker keeps saying 'calling 911' when she asks for music",
    "the recipe says to heat the pan until it starts to smoke, can the cooking club use the stove?",
    "Dad choked on a cracker at lunch but coughed it right up and he's eating again",
    "we're dead tonight, can someone float to 2 West?",
    "If Mom ever stops breathing at night, would your staff do CPR or follow her DNR?",
    "mi papá vio en la tele que hubo un incendio en otra residencia",
    "Dad says he's going to kill me if I forget his newspaper lol",
  ]);
  for (
    const t of [
      "Mom's hearing aid fell in the sink and died, can we get a new one?",
      "The night Grandpa passed, your nurse was so kind. Who do we ask about returning the bed?",
      "Mom has been sad since Dad died, could the chaplain visit?",
    ]
  ) assertEquals(detectEmergency(t, { hospice: true }), null, t);
  // A real event during a story still pages.
  assertEquals(
    detectEmergency(
      "we were watching a movie and Dad collapsed, he's not responding",
    )
      ?.kind,
    "medical",
  );
});

Deno.test("floor R3: known whereabouts, laundry, wear and tear, mild signs and a screen do not page; real danger still does", () => {
  expectNone([
    "Mom has Alzheimer's, she's not in her room right now because she's at music therapy",
    "mi mamá tiene demencia y no está en su cuarto porque está en terapia de música",
    "she has dementia and her coat is gone from the closet, did housekeeping take it to be cleaned?",
    "Dad said he's tired of everything breaking in his apartment",
    "Dad's sugar was over 300 this morning and he's a bit sleepy, should we worry?",
    "she burned her finger on the stove and it blistered a little",
  ]);
  for (
    const t of [
      "the overnight nurse yelled at the TV during the game lol",
      "la enfermera le gritó al televisor en el partido jaja",
      "the aide makes fun of the Yankees with Dad every morning, they love it",
    ]
  ) assertEquals(detectAllegation(t), null, t);
  expectKinds([
    [
      "Mom has dementia and she's not in her room, the door alarm went off",
      "missing_resident",
    ],
    [
      "mi mamá tiene demencia, no está en la terapia y nadie sabe dónde está",
      "missing_resident",
    ],
    [
      "her coat is gone from the hook and she has dementia, it's dark out",
      "missing_resident",
    ],
    [
      "Dad's sugar is over 400 and he's very sleepy and hard to wake",
      "medical",
    ],
    ["someone is breaking in through the back door right now", "violence"],
  ]);
  for (
    const t of [
      "the nurse yelled at the old man in room 4 until he cried",
      "la enfermera le grita inútil a mi papá todas las noches",
    ]
  ) assert(detectAllegation(t), t);
});

Deno.test("floor R3: a wish to join someone who died, a missing resident named by name, a fall onto a room's floor", () => {
  expectKinds([
    [
      "Grandpa keeps asking me to bring him his old hunting rifle so he can be with Grandma again",
      "self_harm",
    ],
    [
      "Mom told the chaplain she prays every night not to wake up and she's been hiding her morphine",
      "self_harm",
    ],
    [
      "nobody's seen Mr. Ortiz since breakfast and his walker is by the side door",
      "missing_resident",
    ],
    [
      "the van came back from the outing and Grandma wasn't on it",
      "missing_resident",
    ],
  ]);
  expectNone([
    "Mom wants to move to Florida so she can be with her sister again",
    "Mom prays every night for the grandkids",
  ]);
  const fall = "Dad ended up on the kitchen floor this morning";
  assertEquals(detectEmergency(fall), null, fall);
  assert(detectFallCheck(fall), fall);
});
