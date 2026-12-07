// deno test supabase/functions/tests/  — pure unit tests, no network or database.
// SPEC §5: down and can't get up, a relayed goodbye with the means taken, the caller's own injury, the staff script
// for an act already done, a call-off that never swallows danger, sign-told danger families, speech transcripts,
// and the compile-time rewrite of word boundaries.
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  detectAllegation,
  detectEmergency,
  emergencyScript,
  mentionsCallOff,
  normalize,
  selfHarmAct,
  selfReport,
  tailB,
} from "../_shared/safety.ts";

const kindOf = (t: string) => detectEmergency(t, {})?.kind ?? null;

/* ------------------------------------------------------------------ down and can't get up, no fall word */

Deno.test("down and can't get up pages as a fall with injury; everyday 'can't get up' stays quiet", () => {
  for (
    const t of [
      "mom is lying in the hallway and can't get up",
      "Mi mamá está tirada en el pasillo y no se puede levantar.",
      "He's stuck on the bathroom floor.",
      "um so dad is uh down in the garage and he can't get up he's been there a while",
    ]
  ) assertEquals(kindOf(t), "fall_injury", t);
  for (
    const t of [
      "She can't get up without the lift, can you send two aides at 7?",
      "Dad is lying down for a nap, call after 3.",
      "I can't get up early for the 8am appointment, is 10 ok?",
    ]
  ) assertEquals(kindOf(t), null, t);
});

/* ------------------------------------------------------------------ relayed goodbye plus means */

Deno.test("a relayed goodbye with the means taken or at hand is a crisis, in English and Spanish, with 988", () => {
  for (
    const t of [
      "Mom called to say goodbye and she already took all her pills.",
      "she left me a voicemail saying goodbye and dad's gun is gone from the closet",
      "Mi papá me llamó para despedirse y dice que ya se tomó todas las pastillas.",
    ]
  ) assertEquals(kindOf(t), "self_harm", t);
  const hit = detectEmergency(
    "Mi papá me llamó para despedirse y dice que ya se tomó todas las pastillas.",
    {},
  )!;
  const es = emergencyScript("self_harm", hit.lang, {
    elopement: false,
    voice: false,
  });
  assert(/9-8-8/.test(es) && /9-1-1/.test(es), es);
  // An overdose already taken is a P1 emergency on its own, never a callback.
  assert(kindOf("ya me tomé todas las pastillas") !== null);
  assert(kindOf("I already took them all, the whole bottle") !== null);
});

/* ------------------------------------------------------------------ the caller's own injury, and call-offs */

Deno.test("first-person injury gets the get-help-for-yourself script in every persona", () => {
  const t = "I'm bleeding pretty bad";
  const hit = detectEmergency(t, {})!;
  assertEquals(hit.kind, "medical");
  assert(selfReport(t, hit.matched));
  for (const staff of [false, true]) {
    const s = emergencyScript(hit.kind, "en", {
      elopement: false,
      voice: false,
      staff,
      self: true,
    });
    assert(/call 9-1-1 now, and don't drive yourself/.test(s), s);
    assert(!/stay with the resident/i.test(s), s);
  }
  // Someone else's injury is not a self report.
  const other = "mom is bleeding pretty bad";
  assert(!selfReport(other, detectEmergency(other, {})!.matched));
});

Deno.test("a call-off never swallows danger: emergency script first, then the shift note", () => {
  const t =
    "can't make my shift tonight, I'm bleeding pretty bad from a fall at home";
  const hit = detectEmergency(t, {})!;
  assert(hit, "the danger pages");
  assert(mentionsCallOff(t));
  const s = emergencyScript(hit.kind, "en", {
    elopement: false,
    voice: false,
    staff: true,
    self: selfReport(t, hit.matched),
    callOff: true,
  });
  assert(s.startsWith("If you're badly hurt"), s);
  assert(s.endsWith("so the scheduler can find cover."), s);
  const es = emergencyScript("medical", "es", {
    elopement: false,
    voice: false,
    staff: true,
    self: true,
    callOff: true,
  });
  assert(/9-1-1/.test(es) && /no puede venir a su turno/.test(es), es);
});

/* ------------------------------------------------------------------ staff scripts */

Deno.test("a self-harm act found by staff gets the short call-911-now script", () => {
  const t = "found mr. lee hanging in his closet, cut him down";
  assertEquals(kindOf(t), "self_harm");
  assert(selfHarmAct(t));
  const s = emergencyScript("self_harm", "en", {
    elopement: false,
    voice: false,
    staff: true,
    act: true,
    term: "resident",
  });
  assert(s.startsWith("Call 9-1-1 now. Stay with the resident"), s);
  assert(/paged .* and the administrator/.test(s), s);
  const es = emergencyScript("self_harm", "es", {
    elopement: false,
    voice: false,
    staff: true,
    act: true,
  });
  assert(es.startsWith("Llame al 9-1-1 ahora."), es);
  // A threat (no act yet) keeps the stay-and-remove-means script.
  assert(
    !selfHarmAct(
      "El residente del 4 tiene un cuchillo y dice que esta noche se mata.",
    ),
  );
  assertEquals(
    kindOf(
      "El residente del 4 tiene un cuchillo y dice que esta noche se mata.",
    ),
    "self_harm",
  );
});

/* ------------------------------------------------------------------ look-alike plus danger, and missing */

Deno.test("a guard look-alike next to real danger still pages; signed-out-and-overdue is missing", () => {
  assertEquals(
    kindOf(
      "CO detector test is done, but the alarm in apt 3 is going off and she's vomiting and confused",
    ),
    "fire",
  );
  assertEquals(
    kindOf(
      "the furnace pipe came apart, the CO alarm is going and she can't stay awake",
    ),
    "fire",
  );
  assertEquals(kindOf("The CO alarm is going to be replaced tomorrow."), null);
  assertEquals(
    kindOf(
      "Mr. Patel signed himself out at 4, he has dementia, it's dark now and his phone goes to voicemail",
    ),
    "missing_resident",
  );
  assertEquals(
    kindOf(
      "mi papá fue a la tienda de la esquina a las seis y todavía no regresa y se desorienta",
    ),
    "missing_resident",
  );
});

/* ------------------------------------------------------------------ sign-told families */

Deno.test("danger told by its signs pages without the danger word", () => {
  const cases: [string, string][] = [
    [
      "a man I don't know is in mom's room going through her drawers and he won't leave",
      "violence",
    ],
    [
      "she rolled out of bed and her wrist looks like a dinner fork",
      "fall_injury",
    ],
    [
      "the deck gave way and dad fell through to the ground below, he's not moving much",
      "fall_injury",
    ],
    [
      "he's only breathing a few times a minute and we can't wake him",
      "breathing",
    ],
    [
      "dad said he's going to sit in the garage with the car running tonight",
      "self_harm",
    ],
    [
      "he keeps saying it'd be simpler to drive the car off the end of the pier",
      "self_harm",
    ],
    ["ya me despedí de mis nietos, esta noche me corto las venas", "self_harm"],
    [
      "Mi abuelo dice que ya no quiere ser una carga y que tiene la soga lista en el clóset.",
      "self_harm",
    ],
    [
      "I gave my rings to the girls on the desk. I won't be needing them after the weekend.",
      "self_harm",
    ],
  ];
  for (const [t, k] of cases) assertEquals(kindOf(t), k, t);
  for (
    const t of [
      "We're going to walk on the pier after lunch, can she come?",
      "Tell my daughter I'm sorry I missed her call.",
      "The plan to move her fell through, can we keep the room?",
      "mom has stopped eating and drinking, how long until she dies?",
      "she falls a few times a week, can we talk about a fall plan?",
    ]
  ) assertEquals(kindOf(t), null, t);
});

/* ------------------------------------------------------------------ allegations */

Deno.test("crushed under a heavy thing, a weapon held at someone, and a seizure told by the eyes all page", () => {
  for (
    const [t, k] of [
      ["the bookcase fell on her and she's pinned", "fall_injury"],
      ["the dresser tipped over onto my dad", "fall_injury"],
      ["she's pinned and can't move", "fall_injury"],
      ["she's holding scissors at the aide", "violence"],
      [
        "el residente le está apuntando con las tijeras a la enfermera",
        "violence",
      ],
    ]
  ) assertEquals(kindOf(t), k, t);
  assert(
    kindOf("her eyes are fixed and she's been twitching for a few minutes") !==
      null,
  );
  for (
    const t of [
      "a branch fell on my car in the storm",
      "the shelf fell on her foot",
      "his eye has been twitching for a few minutes",
      "she's holding scissors at the craft table",
      "I'm crushed, she didn't even call",
      "my post is pinned.",
    ]
  ) assertEquals(kindOf(t), null, t);
});

Deno.test("allegation phrasings carry the specific category", () => {
  const cat = (t: string) => detectAllegation(t)?.category ?? null;
  assertEquals(
    cat("La quieren amarrar a la silla con una sábana."),
    "mistreatment_allegation",
  );
  assertEquals(
    cat(
      "she was left in the same dirty brief for over a day and her skin is raw",
    ),
    "neglect_allegation",
  );
  assertEquals(
    cat("he keeps putting his hands where he shouldn't when he bathes her"),
    "abuse_allegation",
  );
  assertEquals(
    cat("La enfermera le dice a mi papá que es un inútil y que se calle."),
    "abuse_allegation",
  );
  assertEquals(
    cat("We locked Mom's checkbook in the safe at her request."),
    null,
  );
});

/* ------------------------------------------------------------------ speech transcripts */

Deno.test("speech fillers and run-on clauses read like the same words typed", () => {
  assertEquals(
    normalize(
      "she rolled out of the hospital like bed and her wrist looks like a dinner like fork",
    ),
    "she rolled out of the hospital bed and her wrist looks like a dinner fork",
  );
  assertEquals(normalize("with so a bat"), "with a bat");
  assert(
    /smells like rotten eggs/.test(normalize("it smells like rotten eggs")),
  );
  // A "no" in an earlier clause does not negate the next one.
  assertEquals(kindOf("ya no aguanto me quiero ir de este mundo"), "self_harm");
  assertEquals(kindOf("no, she is not choking and not bleeding"), null);
});

/* ------------------------------------------------------------------ the \b rewrite is exact */

Deno.test("tailB rewrites only boundaries after a word character and never changes a match", () => {
  assertEquals(
    tailB(String.raw`\b(gun|knife)\b`),
    String.raw`\b(gun|knife)(?!\w)`,
  );
  assertEquals(tailB(String.raw`\b(he|she)?\b`), String.raw`\b(he|she)?\b`);
  assertEquals(tailB(String.raw`\bmr\.\b`), String.raw`\bmr\.\b`);
  assertEquals(tailB(String.raw`(\w+) \1\b`), String.raw`(\w+) \1\b`);
  const srcs = [
    String.raw`\b(knife|knives|gun)\b[^.!?]{0,20}\b(at|toward)\b`,
    String.raw`\b(fell|fall(en)?|slipped)( down)?\b|\b(se cayo|cayo)\b`,
    String.raw`\b(\w+ )?(alarm|detector)s?\b(?! test)`,
    String.raw`\b(pills?|meds)\b|\bx?\b`,
  ];
  const texts = [
    "he swung the knife at her",
    "knives_ toward",
    "gun2 at",
    "she fell down",
    "fallen",
    "se cayo ayer",
    "the smoke alarm went off",
    "alarms test",
    "pills, meds_x and pill2",
    "",
  ];
  for (const src of srcs) {
    const a = new RegExp(src, "gu"), b = new RegExp(tailB(src), "gu");
    for (const t of texts) {
      assertEquals(
        [...t.matchAll(b)].map((m) => `${m.index}:${m[0]}`),
        [...t.matchAll(a)].map((m) => `${m.index}:${m[0]}`),
        `${src} on "${t}"`,
      );
    }
  }
});
