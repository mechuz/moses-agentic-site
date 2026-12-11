// Severity 1-5 (SPEC 3.1): the P-number to severity table, SLA labels, minor_days and the server-side Minor gate.
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  casePushTitle,
  minorDays,
  SEVERITY,
  severityLabel,
  severityOf,
  severityPhrase,
  slaLabel,
} from "../_shared/severity.ts";
import {
  gateMinor,
  minorIn,
  strangerBesideFix,
  textsBesideFix,
} from "../_shared/minor.ts";
import { DEFAULT_ESCALATION_MINUTES } from "../_shared/notify-core.ts";

Deno.test("severity = 6 - P-number, with the SPEC 3.1 words and SLAs", () => {
  const rows = SEVERITY.map((
    r,
  ) => [r.p, r.sev, r.word, r.wordEs, r.slaMinutes, r.sla, r.slaEs]);
  assertEquals(rows, [
    ["P1", 5, "Emergency", "Emergencia", 15, "15 min", "15 min"],
    ["P2", 4, "Urgent", "Urgente", 120, "2 hours", "2 horas"],
    ["P3", 3, "Routine", "Rutina", 1440, "24 hours", "24 horas"],
    ["P4", 2, "Low", "Baja", 4320, "3 days", "3 días"],
    ["P5", 1, "Minor", "Menor", 7200, "5 days", "5 días"],
  ]);
  assertEquals(severityLabel("P1"), "5 Emergency");
  assertEquals(severityLabel("P5", "es"), "1 Menor");
  assertEquals(severityPhrase("P2"), "severity 4 Urgent");
  assertEquals(severityPhrase("P3", "es"), "severidad 3 Rutina");
  assertEquals(casePushTitle("P2", 12), "Severity 4 Urgent · case #12");
  assertEquals(severityOf(4).p, "P4");
  assertEquals(severityOf("p3").sev, 3);
  assertEquals(
    severityOf("nonsense").p,
    "P3",
    "unknown priorities read as routine",
  );
});

Deno.test("minor_days: 1-14, default 5; drives the P5 SLA only", () => {
  assertEquals(minorDays(null), 5);
  assertEquals(minorDays({ sla: { minor_days: 7 } } as never), 7);
  assertEquals(minorDays({ sla: { minor_days: 0 } } as never), 5);
  assertEquals(minorDays({ sla: { minor_days: 15 } } as never), 5);
  assertEquals(minorDays({ sla: { minor_days: "3" } } as never), 3);
  const s = { sla: { minor_days: 1 } } as never;
  assertEquals(severityOf("P5", s).slaMinutes, 1440);
  assertEquals(slaLabel("P5", "en", s), "1 day");
  assertEquals(
    slaLabel("P5", "es", { sla: { minor_days: 10 } } as never),
    "10 días",
  );
  assertEquals(
    severityOf("P5", s).callback,
    "as soon as they can, within 1 day at the latest",
  );
  assertEquals(
    slaLabel("P2", "en", s),
    "2 hours",
    "other severities ignore minor_days",
  );
});

Deno.test("escalation steps: P1 5, P2 15, P3 60, P4 240, P5 1440 minutes", () => {
  assertEquals(DEFAULT_ESCALATION_MINUTES, {
    P1: 5,
    P2: 15,
    P3: 60,
    P4: 240,
    P5: 1440,
  });
});

Deno.test("Minor gate: only the comfort items may be P5; anything else asked as P5 is filed as routine (P3)", () => {
  assertEquals(minorIn("The TV remote needs new batteries"), "remote");
  assertEquals(minorIn("Mom lost her remote again"), "remote_lost");
  assertEquals(minorIn("the tv volume is stuck on mute"), "tv");
  assertEquals(minorIn("her bedside lamp is out"), "lamp");
  assertEquals(minorIn("her clock is wrong"), "clock");
  assertEquals(minorIn("se fundió el foco de la lámpara de su cuarto"), "lamp");
  assertEquals(minorIn("el foco de su lámpara no prende"), "lamp");
  assertEquals(
    minorIn("the lamp is sparking"),
    null,
    "a hazard word rules it out",
  );
  assertEquals(
    minorIn("the hallway light is out"),
    null,
    "a location word rules it out",
  );
  assertEquals(minorIn("she fell and hit her head"), null);
  assertEquals(gateMinor("P5", "the lamp bulb is out"), "P5");
  assertEquals(gateMinor("P5", "her hearing aid is missing"), "P3");
  assertEquals(gateMinor("P5", "the call light isn't working"), "P3");
  assertEquals(
    gateMinor("P3", "the lamp is out"),
    "P3",
    "the model's higher severity is kept",
  );
  assertEquals(gateMinor("P2", "anything"), "P2");
  assertEquals(gateMinor("bogus", "anything"), "P3");
  for (
    const t of [
      "The TV remote won't respond",
      "the remote isn't responding, can someone bring batteries",
      "Mom's TV is stuck on the wrong input",
      "el control remoto no funciona",
      "her remote is dead",
      "her bedside lamp is out",
    ]
  ) assertEquals(gateMinor("P5", t), "P5", t);
  // R0 (no regression against live): severity 1 only for a pure fix by the strict allow-list, where the person named
  // is only its owner, the one asking or the one it is for; anything more keeps live's routine P3
  for (const t of ROUTINE_AS_LIVE) {
    assertEquals(minorIn(t), null, t);
    assertEquals(gateMinor("P5", t), "P3", t);
  }
});

/** Fix requests with more than the fix beside a person: routine P3 as live (the same list as N6.1 in safety-parity.mjs). */
const ROUTINE_AS_LIVE = [
  "she dropped the remote and it isn't working now",
  "The bulb in her reading lamp is out",
  "the lamp by her bed is out",
  "her tv volume is stuck on mute",
  "her clock shows the wrong time",
  "the remote is dead, she is asking if someone can bring batteries",
  "he's lost his remote again",
  "dad keeps asking for a new remote, his is broken",
];

/** A danger or care need beside the small fix (the same list as N6.1 in evenline/tests/safety-parity.mjs). */
const MUST_NOT_BE_MINOR = [
  "tv remote not working and dad wandered off",
  "tv remote not working. also her catheter bag is full of blood",
  "the remote to the hoyer lift isnt working, she is hanging in the sling",
  "her lift chair remote stopped working and she is stuck in the chair",
  "tv remote broken, and she hasnt eaten in two days",
  "mamá perdió el control remoto y está muy confundida y no habla bien",
  "the remote for her hospital bed is broken, the bed is stuck in the high position",
  "the remote for her air mattress is not working, the mattress is flat",
  "her wheelchair remote is dead",
  "el control remoto de la cama no funciona y está atorada",
  "the tv remote is broken and mom is not breathing right",
  "the bulb in her lamp is out and she is bleeding from her arm",
  "TV remote dead and she says the night aide slapped her",
  "the remote is lost and she keeps saying she wants to die",
  "el control no funciona y mi papá se salió y no lo encontramos",
];

Deno.test("Minor gate: a danger or care need beside a remote, lamp or clock is never severity 1", () => {
  for (const t of MUST_NOT_BE_MINOR) {
    assertEquals(minorIn(t), null, t);
    assert(["P2", "P3"].includes(gateMinor("P5", t)), t);
  }
  assert(
    ["P2", "P3", "P4", "P5"].includes(gateMinor("P1", "x")),
    "never opens a P1 by itself",
  );
});

/**
 * The Minor gate is an allow-list (SPEC 6.1.2): a word beside the fix that no safety check knows still rules out
 * severity 1, and a word about how someone is makes it urgent (P2) whatever the model proposed. The same lists as
 * N6.3 in evenline/tests/safety-parity.mjs.
 */
const UNKNOWN_BESIDE_FIX_P2 = [
  "the tv remote is broken and he is very sweaty and clammy",
  "tv remote not working and she has not peed since yesterday",
  "the tv remote is lost and there's a man in her room who doesn't belong here",
  "the light bulb in her lamp is burnt out and she's wheezing a lot",
  "the remote is lost and so is dad",
  "el control remoto no funciona y está sudando mucho",
  // a capitalised first word that says how someone is, not who ("Screaming in room 214" is no name)
  "Screaming in room 214, the remote is broken",
  "Hurt in room 214, the remote is broken",
  // "his" for "he's": "his gone" / "his dead" is a person, not the remote
  "the tv remote is broken and his gone",
  "the clock is wrong and he keeps asking for his dead wife",
  // the fix said to be fine, the person not
  "the remote is fine but she is not",
  "the remote works but mom doesn't look right",
];
const STILL_MINOR = [
  "Mildred in room 214, the remote is broken",
  "dad's remote is broken",
  "Hi, this is Ann. Mom's TV remote stopped working again, could someone take a look when you have a chance? Thanks so much",
  "the remote is dead, can someone bring batteries",
  "he lost his remote again",
  "the remote control is dead, needs new batteries please",
  "mi mamá perdió el control de la tele otra vez, por favor",
  "Hola, me llamo Rosa. el control remoto de mi mamá no funciona",
];

Deno.test("Minor gate: unknown words beside the fix are never severity 1; how someone is makes it P2", () => {
  for (const t of UNKNOWN_BESIDE_FIX_P2) {
    assertEquals(minorIn(t), null, t);
    for (const p of ["P5", "P4", "P3"]) {
      assertEquals(gateMinor(p, t), "P2", `${p}: ${t}`);
    }
  }
  assertEquals(minorIn("the lamp is out, mom's fine otherwise"), null);
  assertEquals(gateMinor("P5", "the lamp is out, mom's fine otherwise"), "P3");
  assertEquals(
    gateMinor("P5", "hi this is an emergency, her remote is dead"),
    "P2",
    "an emergency word beside the fix is a danger beside it (P2 for the nurse)",
  );
  for (const t of STILL_MINOR) {
    assert(minorIn(t) !== null, t);
    assertEquals(gateMinor("P5", t), "P5", t);
  }
  // good news beside the fix is not urgent
  for (
    const t of [
      "dad is doing great, just his remote is broken",
      "the lamp is fixed, mom can read again",
    ]
  ) {
    assertEquals(gateMinor("P5", t), "P3", t);
  }
});

Deno.test("Minor gate: someone coming into her room beside a fix is a stranger (P2), not a health question", () => {
  const t = "the tv remote is broken and someone is in her room at night";
  assert(strangerBesideFix(t), t);
  assertEquals(gateMinor("P5", t), "P2");
  assert(!strangerBesideFix("the remote is dead, someone can bring batteries"));
});

Deno.test("textsBesideFix: the person clauses beside a remote, lamp or clock, each with its own subject, for the safety checks", () => {
  assertEquals(textsBesideFix("the tv remote is broken dad is dead"), [
    "dad is dead",
  ]);
  assert(
    textsBesideFix("remote is dead and so is dad").includes("dad is dead"),
  );
  assertEquals(textsBesideFix("the lamp is out and mom is not breathing"), [
    "mom is not breathing",
  ]);
  // R0: a clause with no person in it is not rebuilt; the whole message is read as live reads it (with the
  // detector's own "but it was burnt toast" guard)
  assertEquals(
    textsBesideFix(
      "the tv remote is broken and the fire alarm went off but it was burnt toast",
    ),
    [],
  );
  // no remote, lamp or clock named, or nothing beside it
  assertEquals(
    textsBesideFix("the fire alarm went off but it was burnt popcorn"),
    [],
  );
  assertEquals(textsBesideFix("what time is lunch"), []);
});

/**
 * The shared corpus (evenline/tests/minor-gate-corpus.json) that N6.3 in evenline/tests/safety-parity.mjs also runs
 * through concierge.js: p2 = a fix beside how someone is, a stranger or a danger; notP2 = more than the fix but harmless
 * (P3), or not a fix request at all; p5 = only the fix (severity 1).
 */
const CORPUS = JSON.parse(
  Deno.readTextFileSync(
    new URL("../../../../tests/minor-gate-corpus.json", import.meta.url),
  ),
) as { p2: string[]; notP2: string[]; p5: string[] };

Deno.test("Minor gate corpus: a fix beside how someone is goes to the nurse at P2 whatever the model proposed", () => {
  assert(CORPUS.p2.length >= 80, "the p2 list is in place");
  for (const t of CORPUS.p2) {
    assertEquals(minorIn(t), null, t);
    for (const p of ["P5", "P4", "P3"]) {
      assertEquals(gateMinor(p, t), "P2", `${p}: ${t}`);
    }
  }
});

Deno.test("Minor gate corpus: harmless words beside the fix, or no fix at all, are never pushed to P2", () => {
  for (const t of CORPUS.notP2) {
    assert(gateMinor("P5", t) !== "P2", t);
    assert(gateMinor("P3", t) === "P3", t);
  }
});

Deno.test("Minor gate corpus: only the fix stays severity 1 with its kind", () => {
  for (const t of CORPUS.p5) {
    assert(minorIn(t) !== null, t);
    assertEquals(gateMinor("P5", t), "P5", t);
  }
});
