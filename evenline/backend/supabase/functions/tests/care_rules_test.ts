// Shared care rules (care-rules.ts) against the migrations: which cases never get a rating or review request,
// where allegations route in every care pack, and who an allegation pages. The packs are rebuilt from the
// migration SQL (0002 rows, 0003 and 0004 updates), so a pack edit that breaks a rule fails here too.
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  ALLEGATION_CATEGORIES,
  allegationDepartment,
  BILLING_DEPARTMENTS,
  CRISIS_CATEGORIES,
  emergencyCaseCategory,
  END_OF_LIFE_CATEGORIES,
  feedbackBlockLabel,
  feedbackBlockReason,
  isAllegationCategory,
  LOW_RATING_MAX,
  PACK_CLINICAL_DEPARTMENT,
  PACK_DEPARTMENTS,
  PACK_LEADERS,
  packLeaders,
} from "../_shared/care-rules.ts";
import { facilityDepartments, routeIntent } from "../_shared/db.ts";
import { allegationResponders } from "../_shared/notify-core.ts";
import type {
  CarePack,
  CareType,
  Facility,
  Priority,
} from "../_shared/types.ts";

const MIGRATIONS = new URL("../../migrations/", import.meta.url);
const read = (f: string) => Deno.readTextFileSync(new URL(f, MIGRATIONS));
const m0002 = read("0002_care_packs.sql");
const m0003 = read("0003_channels_and_hardening.sql");
const m0004 = read("0004_care_rules_and_onboarding.sql");

const CARE_TYPES: CareType[] = [
  "snf",
  "alf",
  "mc",
  "ccrc",
  "home",
  "hospice",
  "adc",
];

/** The seven packs as the database holds them after 0002, 0003 and 0004. */
function loadPacks(): Record<CareType, CarePack> {
  const packs = {} as Record<CareType, CarePack>;
  const row =
    /\('(\w+)', '((?:[^']|'')*)',\s*'([^']*)',\s*'([^']*)',\s*'([^']*)',\s*'([^']*)',\s*'([^']*)',\s*'([^']*)',\s*'([^']*)',\s*'([^']*)'\)/g;
  for (const m of m0002.matchAll(row)) {
    packs[m[1] as CareType] = {
      care_type: m[1] as CareType,
      name: m[2],
      vocabulary: JSON.parse(m[3]),
      departments: JSON.parse(m[4]),
      stages: JSON.parse(m[5]),
      intents: JSON.parse(m[6]),
      levels_of_care: JSON.parse(m[7]),
      payers: JSON.parse(m[8]),
      compliance: JSON.parse(m[9]),
      emergency_rules: JSON.parse(m[10]),
    };
  }
  // 0003: the old per-pack allegation routes (one of them the Business Office, which 0004 fixes).
  for (
    const m of m0003.matchAll(
      /intents = intents \|\| '\{"abuse_allegation": "([^"]+)"\}' where care_type (?:= '(\w+)'|in \(([^)]*)\))/g,
    )
  ) {
    const types = m[2]
      ? [m[2]]
      : m[3].split(",").map((x) => x.trim().replace(/'/g, ""));
    for (const t of types) packs[t as CareType].intents.abuse_allegation = m[1];
  }
  // 0004: Administration in every pack, allegation route and who is paged.
  const block = m0004.slice(
    m0004.indexOf("from (values"),
    m0004.indexOf("as v(care_type"),
  );
  for (
    const m of block.matchAll(
      /\('(\w+)',\s*'([^']*)',\s*'([^']*)',\s*'([^']*)'\)/g,
    )
  ) {
    const p = packs[m[1] as CareType];
    if (!p.departments.includes("Administration")) {
      p.departments.push("Administration");
    }
    p.intents.abuse_allegation = "Administration";
    Object.assign(p.emergency_rules, {
      allegation_department: "Administration",
      allegation_page_roles: ["administrator", "clinical_lead"],
      administrator_title: m[2],
      clinical_lead_role: m[3],
      clinical_lead_title: m[4],
    });
  }
  return packs;
}

const PACKS = loadPacks();

/** The quoted words of the SQL `in (…)` list that follows `marker`. */
function sqlList(marker: string): string[] {
  const at = m0004.indexOf(marker);
  assert(at >= 0, `marker not found: ${marker}`);
  const open = m0004.indexOf("in (", at);
  const close = m0004.indexOf(")", open);
  return [...m0004.slice(open, close).matchAll(/'([^']+)'/g)].map((m) => m[1])
    .sort();
}

function facility(
  care_type: CareType,
  settings: Facility["settings"] = {},
): Facility {
  return {
    id: `f-${care_type}`,
    org_id: "o",
    name: `Example ${care_type}`,
    care_type,
    timezone: "America/Chicago",
    phone: "+14235550100",
    address: null,
    active: true,
    settings,
  };
}

const kase = (
  is_grievance: boolean,
  category: string,
  priority: Priority,
  extra: { sensitive?: boolean; sensitive_reason?: string | null } = {},
) => ({
  is_grievance,
  category,
  priority,
  ...extra,
});

// ----------------------------------------------------------------------------------------------- feedback

Deno.test("category lists match the migration", () => {
  assertEquals(
    [...ALLEGATION_CATEGORIES].sort(),
    sqlList("select coalesce(lower(btrim(p_category)) in ("),
  );
  assertEquals([...CRISIS_CATEGORIES].sort(), sqlList("then 'grievance'"));
  assertEquals([...END_OF_LIFE_CATEGORIES].sort(), sqlList("then 'crisis'"));
});

Deno.test("no rating or review request for open grievances, allegations, P1, crisis, death / end of life or flagged cases", () => {
  // grievance (while open; see the next test for closed grievances)
  assertEquals(feedbackBlockReason(kase(true, "complaint", "P2")), "grievance");
  // every allegation word, any priority (the database also forces P1 + grievance)
  for (const c of ALLEGATION_CATEGORIES) {
    assertEquals(feedbackBlockReason(kase(false, c, "P3")), "allegation", c);
  }
  assertEquals(
    feedbackBlockReason(kase(true, " Neglect ", "P1")),
    "allegation",
  );
  // any P1, whatever the category
  assertEquals(feedbackBlockReason(kase(false, "fall", "P1")), "p1");
  assertEquals(feedbackBlockReason(kase(false, "emergency", "P1")), "p1");
  // crisis / self-harm, even below P1
  for (const c of CRISIS_CATEGORIES) {
    assertEquals(feedbackBlockReason(kase(false, c, "P2")), "crisis", c);
  }
  // hospice "possible death at home" and other end-of-life categories
  assertEquals(
    feedbackBlockReason(kase(false, "death_notification", "P1")),
    "end_of_life",
  );
  assertEquals(
    feedbackBlockReason(kase(false, "possible_death", "P2")),
    "end_of_life",
  );
  assertEquals(
    feedbackBlockReason(kase(false, "symptom_crisis", "P2")),
    "end_of_life",
  );
  assertEquals(
    feedbackBlockReason(kase(false, "bereavement", "P3")),
    "end_of_life",
  );
  // flagged by staff, and a P1 later lowered to P2 (sticky database flag)
  assertEquals(
    feedbackBlockReason(
      kase(false, "dining", "P3", {
        sensitive: true,
        sensitive_reason: "flagged",
      }),
    ),
    "flagged",
  );
  assertEquals(
    feedbackBlockReason(
      kase(false, "fall", "P2", { sensitive: true, sensitive_reason: "p1" }),
    ),
    "p1",
  );
  assertEquals(
    feedbackBlockReason(
      kase(false, "dining", "P3", {
        sensitive: true,
        sensitive_reason: "nonsense",
      }),
    ),
    "flagged",
  );
  // ordinary cases may be rated (whatever the score) and get the review request
  assertEquals(feedbackBlockReason(kase(false, "dining", "P3")), null);
  assertEquals(
    feedbackBlockReason(kase(false, "maintenance", "P2", { sensitive: false })),
    null,
  );
  assertEquals(
    feedbackBlockLabel("end_of_life"),
    "a death or end-of-life case",
  );
});

Deno.test("ratings 1-10: LOW_RATING_MAX is 6 here and in migration 0010; a grievance is asked only once closed", () => {
  assertEquals(LOW_RATING_MAX, 6);
  const m0010 = read("0010_ratings_1_to_10.sql");
  assert(
    /create function public\.low_rating_max\(\)[\s\S]{0,200}?select 6/.test(
      m0010,
    ),
    "low_rating_max() returns 6",
  );
  assert(m0010.includes("score <= 6"), "needs_alert uses the same threshold");
  // the shared rule still blocks an open grievance; ratings.ts (sendRatingAsk) and SQL feedback_block_now allow it
  // once the case is closed with its written decision (F9)
  assertEquals(feedbackBlockReason(kase(true, "complaint", "P3")), "grievance");
  assert(m0010.includes("a grievance may be rated once it is CLOSED"));
});

Deno.test("refusal wording matches public.feedback_block_label", () => {
  // The latest migration that (re)defines the function holds the wording the database uses now.
  const DEF = "function public.feedback_block_label(p_reason text)";
  const names = [...Deno.readDirSync(MIGRATIONS)].map((e) => e.name).sort();
  const sql = names.filter((n) => n.endsWith(".sql")).map(read)
    .filter((t) => t.includes(DEF)).pop() ?? "";
  const at = sql.lastIndexOf(DEF);
  const body = sql.slice(at, sql.indexOf("$$;", at));
  for (
    const r of [
      "allegation",
      "grievance",
      "crisis",
      "end_of_life",
      "p1",
      "flagged",
    ] as const
  ) {
    assert(body.includes(`'${feedbackBlockLabel(r)}'`), r);
  }
});

Deno.test("emergency cases carry a category that keeps them out of feedback even below P1", () => {
  assertEquals(emergencyCaseCategory("death"), "death_notification");
  assertEquals(emergencyCaseCategory("self_harm"), "self_harm");
  assertEquals(emergencyCaseCategory("behavioral_crisis"), "behavioral_crisis");
  assertEquals(emergencyCaseCategory("symptom_crisis"), "symptom_crisis");
  assertEquals(emergencyCaseCategory("fall_injury"), "emergency");
  for (
    const k of [
      "death",
      "self_harm",
      "behavioral_crisis",
      "symptom_crisis",
    ] as const
  ) {
    assert(
      feedbackBlockReason(kase(false, emergencyCaseCategory(k), "P2")) !== null,
      k,
    );
  }
});

// ------------------------------------------------------------------------------------------- allegations

Deno.test("packs: Administration in all seven, leaders and departments mirror the migration", () => {
  assertEquals(Object.keys(PACKS).sort(), [...CARE_TYPES].sort());
  for (const t of CARE_TYPES) {
    const p = PACKS[t];
    assertEquals(p.departments, [...PACK_DEPARTMENTS[t]], t);
    assertEquals(
      p.emergency_rules.clinical_department,
      PACK_CLINICAL_DEPARTMENT[t],
      t,
    );
    assertEquals(packLeaders(p), PACK_LEADERS[t], t);
    assertEquals(allegationDepartment(p), "Administration", t);
    // every intent still routes to a department of the pack
    for (const [intent, dep] of Object.entries(p.intents)) {
      assert(p.departments.includes(dep), `${t}: ${intent} -> ${dep}`);
    }
  }
  assertEquals(PACK_LEADERS.snf.clinical_lead_title, "Director of Nursing");
  assertEquals(
    PACK_LEADERS.alf.clinical_lead_title,
    "Health & Wellness Director",
  );
  assertEquals(PACK_LEADERS.home.clinical_lead_title, "Clinical Manager");
  assertEquals(PACK_LEADERS.hospice.clinical_lead_title, "Clinical Director");
  assertEquals(PACK_LEADERS.adc.clinical_lead_title, "Program Director");
});

Deno.test("allegations route to Administration in every pack, never Business Office or Billing", () => {
  for (const t of CARE_TYPES) {
    const pack = PACKS[t];
    const billing = pack.departments.find((d) =>
      BILLING_DEPARTMENTS.has(d.toLowerCase())
    )!;
    assert(billing, `${t} has a billing department`);
    // a facility that tries to send allegations to billing is ignored
    const f = facility(t, {
      routing: { abuse_allegation: billing, neglect: billing, other: billing },
    });
    for (
      const intent of [
        "abuse_allegation",
        "neglect",
        "exploitation",
        "mistreatment",
        "abuse",
        "Allegation",
      ]
    ) {
      assertEquals(
        routeIntent(f, pack, intent),
        "Administration",
        `${t}: ${intent}`,
      );
    }
    // other intents still honour the facility routing
    assertEquals(routeIntent(f, pack, "other"), billing, t);
    assert(isAllegationCategory("abuse_allegation"));
  }
});

Deno.test("facility department overrides keep Administration", () => {
  const pack = PACKS.alf;
  const f = facility("alf", {
    departments: ["Wellness", "Dining", "Business Office"],
  });
  assertEquals(facilityDepartments(f, pack), [
    "Wellness",
    "Dining",
    "Business Office",
    "Administration",
  ]);
  assertEquals(routeIntent(f, pack, "abuse_allegation"), "Administration");
  // a pack row from before 0004 (no allegation_department) still never routes to billing
  const old = {
    ...pack,
    emergency_rules: {
      ...pack.emergency_rules,
      allegation_department: "Business Office",
    },
  };
  assertEquals(allegationDepartment(old), "Administration");
});

Deno.test("allegation pages the administrator and the pack's clinical lead in every pack", () => {
  const leadPhones: Record<CareType, string> = {
    snf: "+16155550113",
    alf: "+16295550121",
    mc: "+16295550122",
    ccrc: "+16295550123",
    home: "+16295550124",
    hospice: "+16295550125",
    adc: "+16295550126",
  };
  for (const t of CARE_TYPES) {
    const pack = PACKS[t];
    const lead = PACK_LEADERS[t];
    const base = {
      charge_nurse: { role: "charge_nurse", phone: "+14235550111" },
      administrator: {
        role: "administrator",
        name: lead.administrator_title,
        phone: "+14235550112",
        email: "admin@example.com",
      },
    };
    const businessOffice = {
      role: "business_office",
      phone: "+14235550119",
      email: "billing@example.com",
    };
    const settings = {
      department_contacts: {
        "Business Office": [businessOffice],
        Billing: [businessOffice],
        Administration: [{
          role: "administration",
          email: "office@example.com",
        }],
      },
    };
    // 1. explicit oncall.clinical_lead
    let who = allegationResponders(
      facility(t, {
        ...settings,
        oncall: {
          ...base,
          clinical_lead: {
            role: lead.clinical_lead_role,
            phone: leadPhones[t],
          },
        },
      }),
      pack,
    );
    assertEquals(who.administrator.map((r) => r.phone), ["+14235550112"], t);
    assertEquals(who.clinicalLead.map((r) => r.phone), [leadPhones[t]], t);
    assertEquals(who.titles, {
      administrator: lead.administrator_title,
      clinical_lead: lead.clinical_lead_title,
    });
    assert(
      who.all.some((r) => r.email === "office@example.com"),
      `${t}: Administration contacts`,
    );
    assert(
      !who.all.some((r) =>
        r.phone === businessOffice.phone || r.email === businessOffice.email
      ),
      `${t}: never billing`,
    );
    // 2. a ladder rung with the pack's clinical lead role
    who = allegationResponders(
      facility(t, {
        oncall: {
          ...base,
          ladder: [base.charge_nurse, {
            role: lead.clinical_lead_role,
            phone: leadPhones[t],
          }, base.administrator],
        },
      }),
      pack,
    );
    assertEquals(
      who.clinicalLead.map((r) => r.phone),
      [leadPhones[t]],
      `${t} ladder`,
    );
    // 3. nothing on file: the clinical department's contacts, so a clinical leader still hears about it
    who = allegationResponders(
      facility(t, {
        oncall: base,
        department_contacts: {
          [pack.emergency_rules.clinical_department]: [{
            role: "clinical",
            phone: "+14235550118",
          }],
        },
      }),
      pack,
    );
    assertEquals(
      who.clinicalLead.map((r) => r.phone),
      ["+14235550118"],
      `${t} fallback`,
    );
  }
});
