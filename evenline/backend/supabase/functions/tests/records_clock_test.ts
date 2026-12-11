// Records requests (SPEC 3.6): the worked-examples table exactly (America/Chicago), the rules per care type, the
// fixed line reply and the 3.10 date labels. Same arithmetic as concierge.js and SQL public.records_clock.
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import {
  addBusinessHours,
  addExcludedHours,
  fmtWhen,
  isRecordsRequest,
  recordsClock,
  recordsReply,
  US_HOLIDAYS,
} from "../_shared/records.ts";
import { zonedToUtc } from "../_shared/time.ts";
import type { CareType, FacilitySettings } from "../_shared/types.ts";

const TZ = "America/Chicago";
/** Local Chicago wall time "YYYY-MM-DD HH:MM" as an instant. */
const chi = (s: string) => {
  const [d, t] = s.split(" ");
  const [y, m, day] = d.split("-").map(Number);
  const [h, mi] = t.split(":").map(Number);
  return zonedToUtc(y, m, day, h, mi, TZ).getTime();
};
const label = (ms: number) => fmtWhen(ms, "en", TZ);

const TABLE: [CareType, string, string, string, string][] = [
  [
    "snf",
    "2026-12-11 15:00",
    "2026-12-14 15:00",
    "2026-12-15 15:00",
    "2026-12-14 10:00",
  ],
  [
    "snf",
    "2026-12-24 10:00",
    "2026-12-28 10:00",
    "2026-12-29 10:00",
    "2026-12-24 14:00",
  ],
  [
    "snf",
    "2026-12-12 10:00",
    "2026-12-15 00:00",
    "2026-12-16 00:00",
    "2026-12-14 12:00",
  ],
  [
    "snf",
    "2026-12-09 16:30",
    "2026-12-10 16:30",
    "2026-12-11 16:30",
    "2026-12-10 11:30",
  ],
  [
    "alf",
    "2027-01-15 12:00",
    "2027-01-19 12:00",
    "2027-01-20 12:00",
    "2027-01-15 16:00",
  ],
  [
    "home",
    "2026-12-09 09:00",
    "2026-12-15 09:00",
    "2026-12-15 09:00",
    "2026-12-09 13:00",
  ],
  [
    "hospice",
    "2026-12-09 09:00",
    "2026-12-24 09:00",
    "2026-12-24 09:00",
    "2026-12-09 13:00",
  ],
  [
    "hospice",
    "2027-03-05 10:00",
    "2027-03-20 10:00",
    "2027-03-20 10:00",
    "2027-03-05 14:00",
  ],
];

for (const [care, received, access, copies, callback] of TABLE) {
  Deno.test(`records clock 3.6: ${care} received ${received}`, () => {
    const c = recordsClock(care, chi(received), null, TZ);
    assertEquals(label(c.dueAt), label(chi(access)), "access due");
    assertEquals(c.dueAt, chi(access), "access due (instant)");
    assertEquals(c.copiesAt, chi(copies), "copies due");
    assertEquals(c.callbackAt, chi(callback), "callback due");
  });
}

Deno.test("records clock: the labels of the worked examples read as the table says", () => {
  assertEquals(label(chi("2026-12-14 15:00")), "Mon, Dec 14, 3:00 pm");
  assertEquals(
    fmtWhen(chi("2026-12-14 15:00"), "es", TZ),
    "lun 14 dic, 3:00 p. m.",
  );
  assertEquals(
    label(chi("2026-12-15 00:00")),
    "Tue, Dec 15, 12:00 am",
    "midnight renders 12:00 am",
  );
  assertEquals(
    fmtWhen(chi("2026-12-15 00:00"), "es", TZ),
    "mar 15 dic, 12:00 a. m.",
  );
  assertEquals(label(chi("2027-01-19 12:00")), "Tue, Jan 19, 12:00 pm");
  // DST: Fri Mar 5 10:00 CST + 15 calendar days = Sat Mar 20 10:00 CDT (local wall time kept, 359 elapsed hours)
  const c = recordsClock("hospice", chi("2027-03-05 10:00"), null, TZ);
  assertEquals((c.dueAt - chi("2027-03-05 10:00")) / 3600000, 359);
  assertEquals(label(c.dueAt), "Sat, Mar 20, 10:00 am");
});

Deno.test("records rules per care type: keys, citations, labels, basis", () => {
  const at = chi("2026-12-09 09:00");
  const r = (care: CareType, s?: Partial<FacilitySettings>) =>
    recordsClock(care, at, (s ?? null) as FacilitySettings | null, TZ);
  assertEquals([r("snf").rule, r("snf").cite, r("snf").basis], [
    "cfr483_10g2",
    "42 CFR 483.10(g)(2)",
    "excluded",
  ]);
  assertEquals(
    r("snf").label,
    "Federal nursing-home rule: access within 24 hours (excluding weekends and holidays); copies within 2 working days.",
  );
  assertEquals(
    r("snf").labelEs,
    "Norma federal para hogares de ancianos: acceso en 24 horas (sin contar fines de semana ni feriados); copias en 2 días hábiles.",
  );
  assertEquals(
    r("ccrc").rule,
    "cfr483_10g2",
    "a CCRC is a certified SNF by default",
  );
  assert(r("ccrc").label.endsWith(" (health center)"));
  assert(r("ccrc").labelEs.endsWith(" (centro de salud)"));
  assertEquals(
    r("ccrc", { compliance: { certified_snf: false } } as never).rule,
    "state_default",
  );
  for (const care of ["alf", "mc", "adc"] as CareType[]) {
    assertEquals(r(care).rule, "state_default", care);
    assertEquals(r(care).cite, "state rule");
  }
  assertEquals(
    r("alf").label,
    "Your state's rule applies. Default: the nursing-home clock (24 hours excluding weekends and holidays; copies in 2 working days). Check your state's rule in Settings.",
  );
  assertEquals([r("home").rule, r("home").cite], [
    "cfr484_110e",
    "42 CFR 484.110(e)",
  ]);
  assertEquals(
    r("home").label,
    "Home health rule: free of charge at the next home visit or within 4 business days, whichever comes first.",
  );
  assertEquals([r("hospice").rule, r("hospice").cite, r("hospice").basis], [
    "hipaa_164_524",
    "45 CFR 164.524",
    "calendar",
  ]);
  assertStringIncludes(
    r("hospice").label,
    "until July 19, 2027 the legal limit is 30 days",
  );
});

Deno.test("records: a state rule applies to ALF/MC/ADC only; SNF keeps the federal clock", () => {
  const at = chi("2026-12-09 09:00");
  const s = {
    records: {
      access_hours: 72,
      access_basis: "calendar",
      copies_days: 5,
      copies_basis: "excluded",
      label: "Tennessee ALF rule (demo)",
    },
  };
  const alf = recordsClock("alf", at, s as never, TZ);
  assertEquals([alf.rule, alf.cite, alf.label, alf.basis], [
    "state_custom",
    "Tennessee ALF rule (demo)",
    "Tennessee ALF rule (demo)",
    "calendar",
  ]);
  assertEquals(alf.dueAt, chi("2026-12-12 09:00"), "72 calendar hours");
  assertEquals(
    alf.copiesAt,
    chi("2026-12-16 09:00"),
    "5 working days: Thu, Fri, Mon, Tue, Wed",
  );
  const snf = recordsClock("snf", at, s as never, TZ);
  assertEquals([snf.rule, snf.dueAt], ["cfr483_10g2", chi("2026-12-10 09:00")]);
});

Deno.test("records arithmetic: excluded days, a building's own holidays, office hours", () => {
  // Saturday request starts counting at 00:00 Monday
  assertEquals(
    addExcludedHours(chi("2026-12-12 10:00"), 1, TZ),
    chi("2026-12-14 01:00"),
  );
  // Christmas Day (holiday) is skipped; a building's own list replaces the default
  assertEquals(
    addExcludedHours(chi("2026-12-24 10:00"), 24, TZ),
    chi("2026-12-28 10:00"),
  );
  assertEquals(
    addExcludedHours(chi("2026-12-24 10:00"), 24, TZ, []),
    chi("2026-12-25 10:00"),
  );
  assert(US_HOLIDAYS.includes("2027-01-18") && US_HOLIDAYS.length === 23);
  // 4 business hours from Friday 15:00 = Monday 10:00 (2 h Fri, 2 h Mon from 08:00)
  assertEquals(
    addBusinessHours(chi("2026-12-11 15:00"), 4, TZ),
    chi("2026-12-14 10:00"),
  );
  assertEquals(
    addBusinessHours(chi("2026-12-11 06:00"), 4, TZ),
    chi("2026-12-11 12:00"),
    "before opening starts at 08:00",
  );
  assertEquals(
    addBusinessHours(chi("2026-12-11 15:00"), 4, TZ, {
      days: [1, 2, 3, 4, 5, 6],
      start: "09:00",
      end: "17:00",
    }),
    chi("2026-12-12 11:00"),
  );
  // the callback is never sooner than 15 minutes and never later than 2 h before access is due
  const late = recordsClock("snf", chi("2026-12-09 16:30"), null, TZ);
  assert(late.callbackAt <= late.dueAt - 2 * 3600000);
  const custom = recordsClock(
    "alf",
    chi("2026-12-09 09:00"),
    { records: { access_hours: 1, access_basis: "calendar" } } as never,
    TZ,
  );
  assertEquals(custom.callbackAt, chi("2026-12-09 09:15"));
});

Deno.test("records reply (3.6): fixed text per rule, EN and ES, keeps 'verify'", () => {
  const at = chi("2026-12-11 15:00");
  const snf = recordsClock("snf", at, null, TZ);
  const en = recordsReply({
    care: "snf",
    team: "Medical Records",
    term: "resident",
    clock: snf,
    lang: "en",
    tz: TZ,
  });
  assertEquals(
    en,
    "I've logged your records request with Medical Records. For privacy, I can't share records here: staff will verify that you are the resident or their legal representative, then contact you. Under federal rules you'll have access by Mon, Dec 14, 3:00 pm, and copies within 2 working days. They'll also call you by Mon, Dec 14, 10:00 am to find out exactly what you're looking for.",
  );
  const es = recordsReply({
    care: "snf",
    team: "Medical Records",
    teamEs: "Expedientes Médicos",
    term: "resident",
    termEs: "residente",
    clock: snf,
    lang: "es",
    tz: TZ,
  });
  assertEquals(
    es,
    "Registré su solicitud de expedientes con Expedientes Médicos. Por privacidad, no puedo compartir expedientes por aquí: el personal verificará que usted sea el residente o su representante legal y luego se comunicará con usted. Según las normas federales, tendrá acceso a más tardar el lun 14 dic, 3:00 p. m. y copias en 2 días hábiles. También le llamarán antes del lun 14 dic, 10:00 a. m. para saber exactamente qué necesita.",
  );
  const home = recordsReply({
    care: "home",
    team: "Administration",
    term: "patient",
    clock: recordsClock("home", at, null, TZ),
    lang: "en",
    tz: TZ,
  });
  assertStringIncludes(
    home,
    "Under federal rules you'll have access, free of charge, at your next home visit or by ",
  );
  assertStringIncludes(home, ", whichever comes first.");
  const hos = recordsReply({
    care: "hospice",
    team: "Administration",
    term: "patient",
    clock: recordsClock("hospice", at, null, TZ),
    lang: "es",
    tz: TZ,
  });
  assertStringIncludes(
    hos,
    "Le daremos acceso lo antes posible, a más tardar el ",
  );
  const alf = recordsReply({
    care: "alf",
    team: "Administration",
    term: "resident",
    clock: recordsClock("alf", at, null, TZ),
    lang: "en",
    tz: TZ,
  });
  assertStringIncludes(alf, "We aim to give you access by ");
  for (const t of [en, es, home, hos, alf]) assert(/verif/.test(t), t);
});

Deno.test("records request in the family's own words (all care types): asks match, giving or other topics do not", () => {
  for (
    const t of [
      "I need my mothers records",
      "can I get a copy of dads hospice records",
      "can I get her records from her stay",
      "I would like a copy of her care plan and nursing notes",
      "I am her lawyer and need her records",
      "I need copies of my moms visit notes from the nurse",
      "how do I request his records",
      "Can you send me her chart",
      "we need dads records for the VA",
      "May I have my husband's medical records",
      "necesito los expedientes de mi mamá",
      "quiero una copia del plan de cuidado de mi papá",
      "necesito los registros médicos de mi madre",
      "soy su abogado y necesito sus expedientes",
      "quiero ver los registros médicos de mi papá",
      "necesito los papeles médicos de mi esposo",
      "HIPAA request for my records",
      "release of information form please",
      "I need her MAR for the last month",
      "can I get a copy of her admission contract",
      "I want to see the trust fund ledger for my mom",
    ]
  ) assert(isRecordsRequest(t), t);
  for (
    const t of [
      "she has a care plan meeting tomorrow",
      "I want to update her care plan",
      "he set a record for bingo",
      "the nurse took notes",
      "I have her records from the hospital",
      "we sent her records over",
      "I will send her records tomorrow",
      "I need to update her file with my new address",
      "quiero cambiar su plan de cuidado",
      "quiero ver a mi mamá",
      "what is the balance of her trust fund",
      "I signed the admission contract yesterday",
    ]
  ) assert(!isRecordsRequest(t), t);
});

Deno.test("records reply ES: a time at the end of a sentence keeps one period", () => {
  const at = chi("2026-12-11 15:00");
  for (const care of ["alf", "hospice"] as CareType[]) {
    const es = recordsReply({
      care,
      team: "Administration",
      teamEs: "la administración",
      term: "resident",
      termEs: "residente",
      clock: recordsClock(care, at, null, TZ),
      lang: "es",
      tz: TZ,
    });
    assert(!/m\.\./.test(es), es);
  }
});
