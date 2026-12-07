// deno test supabase/functions/tests/  — pure unit tests, no network or database.
// SPEC §5: a guard never cancels ongoing danger; staff who report an emergency get a script written to them;
// allegation cases carry a typed category.
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  ALLEGATION_TYPES,
  allegationCategory,
  allegationScript,
  detectAllegation,
  detectEmergency,
  type EmergencyKind,
  emergencyScript,
  fallCheckScript,
} from "../_shared/safety.ts";
import { type Corpus, runCorpus } from "../../../../tests/safety-backend.ts";

const corpus: Corpus = JSON.parse(
  await Deno.readTextFile(
    new URL("../../../../tests/safety-corpus.json", import.meta.url),
  ),
);

/* ------------------------------------------------------------------ guards never cancel ongoing danger */

Deno.test("guard pairs: every guard alone is quiet; every guard followed by ongoing danger pages, hospice or not", () => {
  const gp = corpus.guardPairs!;
  assert(
    gp.guards.length >= 30 && gp.danger.length >= 10,
    "guard pairs too few",
  );
  const es = gp.guards.filter((g) => /[áéíóúñ¿¡]|\b(la|el|mi|su)\b/i.test(g));
  assert(
    es.length >= gp.guards.length / 4,
    "fewer than a quarter of the guards are Spanish",
  );
  const loud: string[] = [];
  const quiet: string[] = [];
  for (const hospice of [false, true]) {
    for (const g of gp.guards) {
      if (detectEmergency(g, { hospice })) {
        loud.push(`${hospice ? "hospice" : "other"}: "${g}"`);
      }
      for (const d of gp.danger) {
        if (!detectEmergency(`${g} ${d}`, { hospice })) {
          quiet.push(`${hospice ? "hospice" : "other"}: "${g} ${d}"`);
        }
      }
    }
  }
  assertEquals(loud, [], "a guard alone paged");
  assertEquals(quiet, [], "a guard cancelled ongoing danger");
});

Deno.test("guard pairs: a P1 page in all 7 packs, for family and staff, through the full backend path", () => {
  const rows = runCorpus({ ...corpus, entries: [] });
  const gp = corpus.guardPairs!;
  const packs = corpus.packs.all.length;
  assertEquals(packs, 7);
  assertEquals(
    rows.length,
    (gp.guards.length + gp.guards.length * gp.danger.length * 2) * packs,
  );
  const bad = rows.filter((r) => r.fail).map((r) =>
    `[${r.pack}] "${r.text}": ${r.fail}`
  );
  assertEquals(bad, []);
});

/* ------------------------------------------------------------------ staff-facing scripts */

const STAFF = { elopement: false, voice: false, staff: true, term: "resident" };

Deno.test("staff script: a resident's suicidal intent, reported by staff, is written to the staff member", () => {
  const en = emergencyScript("self_harm", "en", STAFF);
  assert(en.startsWith("Stay with the resident"), en);
  assert(/remove anything they could use/.test(en), en);
  assert(/paged the nurse on duty and the administrator/.test(en), en);
  assert(/call 9-1-1/.test(en) && /immediate danger/.test(en), en);
  assert(/The resident can also call or text 9-8-8/.test(en), en);
  assert(
    !/you're not alone|Are you safe/i.test(en),
    "family wording in a staff script",
  );

  const es = emergencyScript("self_harm", "es", STAFF);
  assert(es.startsWith("Quédese con la persona"), es);
  assert(
    /retire cualquier cosa/.test(es) && /9-8-8/.test(es) && /9-1-1/.test(es),
    es,
  );

  const voice = emergencyScript("self_harm", "en", { ...STAFF, voice: true });
  assert(voice.endsWith("I'm connecting you to the nurse now."), voice);
  const vozEs = emergencyScript("self_harm", "es", { ...STAFF, voice: true });
  assert(vozEs.endsWith("Le comunico con la enfermera ahora."), vozEs);

  const hospice = emergencyScript("self_harm", "en", {
    ...STAFF,
    hospice: true,
    term: "patient",
  });
  assert(hospice.startsWith("Stay with the patient"), hospice);
  assert(/the hospice nurse on call/.test(hospice), hospice);
  assert(/The patient can also call or text 9-8-8/.test(hospice), hospice);
});

Deno.test("staff script: every kind tells the staff member what to do now, in both languages, by text and voice", () => {
  const kinds: EmergencyKind[] = [
    "violence",
    "fire",
    "missing_resident",
    "behavioral_crisis",
    "medical",
    "breathing",
    "fall_injury",
  ];
  for (const kind of kinds) {
    for (const lang of ["en", "es"]) {
      for (const voice of [false, true]) {
        const s = emergencyScript(kind, lang, { ...STAFF, voice });
        const where = `${kind}/${lang}/${voice ? "voice" : "text"}: ${s}`;
        assert(/9-1-1/.test(s), where);
        assert(
          lang === "es"
            ? /avisé|Activé/.test(s)
            : /I've (paged|started)/.test(s),
          where,
        );
        assert(!/9-8-8/.test(s), `988 outside a crisis: ${where}`);
        assert(
          !/your loved one|su ser querido/i.test(s),
          `family wording: ${where}`,
        );
      }
    }
  }
  assert(
    /^Get yourself and anyone nearby to a safe place/.test(
      emergencyScript("violence", "en", STAFF),
    ),
  );
  assert(
    /^Follow your emergency plan/.test(emergencyScript("fire", "en", STAFF)),
  );
  const missing = emergencyScript("missing_resident", "en", {
    ...STAFF,
    elopement: true,
  });
  assert(/missing-resident protocol/.test(missing), missing);
  assert(
    /Search the building, the grounds and the exits/.test(missing),
    missing,
  );
  const medical = emergencyScript("medical", "en", STAFF);
  assert(/Stay with the resident/.test(medical), medical);
  // Hospice: no "hang up and dial", the hospice nurse on call, stay with the patient.
  const dying = emergencyScript("breathing", "en", {
    ...STAFF,
    hospice: true,
    term: "patient",
  });
  assert(
    /the hospice nurse on call/.test(dying) &&
      /Stay with the patient/.test(dying),
    dying,
  );
  assert(!/hang up/.test(dying), dying);
});

Deno.test("staff script: an allegation reported by staff asks them to keep the person safe and write it down", () => {
  const en = allegationScript("en", false, { term: "participant" });
  assert(/Make sure the participant is safe now/.test(en), en);
  assert(/write down what you saw/.test(en), en);
  assert(/administrator/.test(en) && /9-1-1/.test(en), en);
  const es = allegationScript("es", true, {});
  assert(
    /Asegúrese de que la persona esté a salvo/.test(es) &&
      /anote lo que vio/.test(es),
    es,
  );
  assert(es.endsWith("Le comunico con una persona ahora."), es);
  // Family callers keep their own wording.
  assert(!/write down/.test(allegationScript("en", false)));
});

Deno.test("staff script: a fall reported by staff says stay with them and don't help them up", () => {
  const she = fallCheckScript("en", {
    voice: false,
    staff: true,
    pronoun: "she",
  });
  assert(
    /Stay with her and don't help her up until the nurse has checked her\./
      .test(she),
    she,
  );
  const he = fallCheckScript("en", {
    voice: true,
    staff: true,
    pronoun: "he",
    hospice: true,
  });
  assert(
    /the hospice nurse on call/.test(he) && /don't help him up/.test(he),
    he,
  );
  const es = fallCheckScript("es", { voice: false, staff: true });
  assert(/Quédese con la persona y no la levante/.test(es), es);
  // Staff reporting their own fall, and family callers, get no such line.
  assert(
    !/Stay with/.test(
      fallCheckScript("en", { voice: false, staff: true, pronoun: "you" }),
    ),
  );
  assert(
    !/Stay with/.test(fallCheckScript("en", { voice: false, pronoun: "she" })),
  );
});

/* ------------------------------------------------------------------ typed allegation categories */

Deno.test("allegation category: the act sets the type, matched words first, then the whole message", () => {
  const cases: [string, string][] = [
    ["I saw a CNA slap Mr. Grant during his shower", "abuse_allegation"],
    ["the caregiver screams at mom and calls her a pig", "abuse_allegation"],
    [
      "la muchacha de la noche le dio una cachetada a mi abuela",
      "abuse_allegation",
    ],
    [
      "they leave mom in a wet brief from dinner until breakfast",
      "neglect_allegation",
    ],
    ["a mi papá lo dejan sin cambiar toda la noche", "neglect_allegation"],
    [
      "the aide parks her in the hallway for hours and walks away",
      "neglect_allegation",
    ],
    [
      "the night aide took forty dollars out of mom's wallet",
      "exploitation_allegation",
    ],
    [
      "a nurse is keeping dad's oxycodone for herself, the count never adds up",
      "exploitation_allegation",
    ],
    [
      "la cuidadora le saca dinero de la bolsa a mi mamá",
      "exploitation_allegation",
    ],
    [
      "they strapped mom into her chair with a belt she can't undo so she won't get up",
      "mistreatment_allegation",
    ],
    [
      "an aide filmed mom in the shower and showed it to the others",
      "mistreatment_allegation",
    ],
    [
      "le ponen algo en el café para que se duerma temprano",
      "mistreatment_allegation",
    ],
  ];
  const wrong = cases.map((
    [t, want],
  ) => [t, want, detectAllegation(t)?.category])
    .filter(([, want, got]) => want !== got);
  assertEquals(wrong, []);
});

Deno.test("allegation category: 'allegation' only when the act is unclear; a model's type wins", () => {
  assertEquals(
    allegationCategory("something is going on with the night aide"),
    "allegation",
  );
  assertEquals(allegationCategory("how they treat my father"), "allegation");
  for (const type of ALLEGATION_TYPES) {
    assertEquals(
      allegationCategory("anything", "", type),
      `${type}_allegation`,
    );
    assertEquals(
      allegationCategory("anything", "", `${type}_allegation`),
      `${type}_allegation`,
    );
  }
  assertEquals(
    allegationCategory("how they treat my father", "", "unclear"),
    "allegation",
  );
  assertEquals(
    allegationCategory("the aide hit dad", "", "bogus"),
    "abuse_allegation",
  );
  // The matched words decide before the rest of the message does.
  assertEquals(
    allegationCategory(
      "the aide took his cash and slapped him",
      "took his cash",
    ),
    "exploitation_allegation",
  );
});
