// tools/provision.ts: the onboarding file -> idempotent SQL generator. The SQL itself is applied (twice) to a
// real database by supabase/tests/sql/40_provisioning.sql; these tests check the generator and its validation.
import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import {
  type Onboarding,
  provision,
  ProvisionError,
  uuidv5,
  validate,
} from "../../../tools/provision.ts";

const ONBOARDING = new URL("../../../onboarding/", import.meta.url);
const exampleText = Deno.readTextFileSync(new URL("example.json", ONBOARDING));
const example = () => JSON.parse(exampleText) as Onboarding;

/** Validation errors for a copy of the example changed by `edit`. */
function errorsAfter(edit: (o: Onboarding) => void): string[] {
  const o = example();
  edit(o);
  return validate(o);
}
const has = (errs: string[], part: string) =>
  assert(
    errs.some((e) => e.includes(part)),
    `expected an error containing "${part}", got:\n${errs.join("\n")}`,
  );

Deno.test("provision: UUID v5 matches the RFC 4122 test vector", async () => {
  assertEquals(
    await uuidv5("www.example.com", "6ba7b810-9dad-11d1-80b4-00c04fd430c8"),
    "2ed6657d-e927-568b-95e1-2665a8aea6a2",
  );
});

Deno.test("provision: the example file is valid and fictional", () => {
  assertEquals(validate(example()), []);
  assertEquals(example().fictional, true);
  for (const m of exampleText.matchAll(/\+1(\d{10})/g)) {
    assert(/^\d{3}55501\d{2}$/.test(m[1]), `fictional phone block: ${m[0]}`);
  }
  for (const m of exampleText.matchAll(/[\w.+-]+@([\w.-]+)/g)) {
    assert(/(^|\.)example\.com$/.test(m[1]), `example.com email: ${m[0]}`);
  }
});

Deno.test("provision: onboarding/example.sql is what the generator produces (regenerate it if this fails)", async () => {
  const committed = Deno.readTextFileSync(new URL("example.sql", ONBOARDING));
  const fresh = await provision(example(), { source: "example.json" });
  assertEquals(
    fresh,
    committed,
    "run: deno run --allow-read --allow-write tools/provision.ts onboarding/example.json -o onboarding/example.sql",
  );
});

Deno.test("provision: output is deterministic and only ever upserts", async () => {
  const a = await provision(example(), { source: "x.json" });
  const b = await provision(example(), { source: "x.json" });
  assertEquals(a, b);
  assert(!/\b(delete\s+from|drop\s|truncate\s)/i.test(a), "never deletes");
  assert(
    !/now\(\)|current_timestamp/i.test(a),
    "no timestamps (re-runs compare equal)",
  );
  for (
    const table of ["orgs", "facilities", "knowledge", "contacts", "members"]
  ) {
    assert(new RegExp(`insert into public\\.${table} as \\w+`).test(a), table);
  }
  // every upsert only fires when something differs
  const upserts = a.split(";\n").filter((st) => st.includes("on conflict"));
  assertEquals(upserts.length, 6); // org, 2 facilities, knowledge, staff contacts, members
  for (const st of upserts) {
    assert(
      /do update[\s\S]*\n where [\s\S]*is distinct from/.test(st),
      st.slice(0, 80),
    );
  }
  assert(a.trimEnd().split("\n").at(-2) === "commit;");
  // ids derive from slugs; the same slug always gives the same id
  assert(a.includes(await uuidv5("org:quillmont")));
  assert(a.includes(await uuidv5("facility:quillmont/quillmont-health")));
});

Deno.test("provision: settings carry the care rules (clinical lead, Administration, no gating)", async () => {
  const sql = await provision(example());
  assert(
    sql.includes(`"clinical_lead": {"name": "Lee Sample", "role": "don"`),
    "SNF clinical lead defaults to the DON role",
  );
  assert(
    sql.includes(
      `"clinical_lead": {"name": "Kai Testwood", "role": "wellness_director"`,
    ),
    "ALF clinical lead is the Health & Wellness Director",
  );
  assert(
    sql.includes(
      "allegations page the Administrator and the Director of Nursing",
    ),
  );
  assert(
    sql.includes(
      "allegations page the Executive Director and the Health & Wellness Director",
    ),
  );
  assertEquals((sql.match(/"ask_all": true/g) ?? []).length, 2);
  assert(!sql.includes("min_rating"));
});

Deno.test("provision: clear errors for a bad file", async () => {
  has(
    errorsAfter((o) =>
      delete (o.facilities[0].on_call as Partial<
        Onboarding["facilities"][0]["on_call"]
      >).clinical_lead
    ),
    "facilities[0].on_call.clinical_lead: is required: the Director of Nursing is paged",
  );
  has(
    errorsAfter((
      o,
    ) => (o.facilities[1].routing = { abuse_allegation: "Business Office" })),
    "facilities[1].routing.abuse_allegation: allegations always route to Administration",
  );
  has(
    errorsAfter((
      o,
    ) => (o.facilities[1].routing = { neglect: "Administration" })),
    "routing.neglect: allegations always route",
  );
  has(
    errorsAfter((
      o,
    ) => (o.facilities[0].reputation = {
      review_url: "https://reviews.example.com/x",
      ask_all: false,
    })),
    "reputation.ask_all: must be true or left out",
  );
  has(
    errorsAfter((
      o,
    ) => (o.facilities[0].reputation = {
      review_url: "https://reviews.example.com/x",
      min_rating: 4,
    })),
    "reputation.min_rating: is not supported",
  );
  has(
    errorsAfter((
      o,
    ) => (o.facilities[0].reputation = {
      review_url: "http://reviews.example.com/x",
    })),
    "reputation.review_url: must be an https:// URL",
  );
  has(
    errorsAfter((o) => (o.facilities[0].on_call.escalation_minutes.P1 = 30)),
    "escalation_minutes.P1: must be 15 minutes or less",
  );
  has(
    errorsAfter((o) => (o.facilities[0].on_call.escalation_minutes.P3 = 10)),
    "escalation_minutes.P3: must not be shorter",
  );
  has(
    errorsAfter((o) => (o.facilities[0].on_call.ladder = [])),
    "on_call.ladder: is required",
  );
  has(
    errorsAfter((o) => (o.facilities[0].on_call.ladder = ["head_chef"])),
    "ladder[0]: use a slot name",
  );
  has(
    errorsAfter((o) => (o.facilities[0].on_call.administrator = "nobody")),
    `on_call.administrator: unknown staff "nobody"`,
  );
  has(
    errorsAfter((
      o,
    ) => (o.facilities[0].on_call.clinical_lead = "kai-testwood")),
    `staff "kai-testwood" does not work at facility "quillmont-health"`,
  );
  has(
    errorsAfter((o) => (o.facilities[0].phone = "+14235551234")),
    "outside the fictional block NXX-555-0100..0199",
  );
  has(
    errorsAfter((o) => (o.facilities[1].phone = o.facilities[0].phone)),
    "is the line number of another facility in this file",
  );
  has(
    errorsAfter((o) => (o.facilities[0].phone = "423-555-0100")),
    "is not an E.164 number",
  );
  has(
    errorsAfter((o) => (o.staff[1].email = "dana@hospital.org")),
    "is not an example.com address",
  );
  has(
    errorsAfter((o) => (o.facilities[0].timezone = "Mars/Olympus_Mons")),
    "is not a known IANA time zone",
  );
  has(
    errorsAfter((o) => (o.facilities[0].care_type = "rehab" as never)),
    "care_type: must be one of snf, alf, mc, ccrc, home, hospice, adc",
  );
  has(
    errorsAfter((o) => (o.facilities[0].departments = { Nurisng: [] })),
    `"Nurisng" is not a snf department`,
  );
  has(
    errorsAfter((
      o,
    ) => (o.facilities[0].business_hours = { mon: ["17:00", "08:00"] })),
    "business_hours.mon: must be null (closed)",
  );
  has(
    errorsAfter((o) => (o.facilities[0].knowledge![0].category = "menu")),
    "knowledge[0].category: must be one of faq",
  );
  has(
    errorsAfter((o) =>
      o.facilities[0].knowledge!.push({
        topic: "Visiting hours",
        category: "faq",
        answer: "Twice.",
      })
    ),
    `share the slug "visiting-hours"`,
  );
  has(
    errorsAfter((o) => (o.staff[0].role = "admin")),
    `needs at least one person with role "owner"`,
  );
  has(
    errorsAfter((o) => (o.staff[1].role = "family" as never)),
    "families join from the family app",
  );
  has(
    errorsAfter((o) => (o.staff[2].departments = ["Wellness"])),
    `"Wellness" is not a department of any of their facilities`,
  );
  has(
    errorsAfter((
      o,
    ) => (o.facilities[0].staffing!.replacement_lists = {
      CNA: ["max-fakely"],
    })),
    `staff "max-fakely" does not work at facility "quillmont-health"`,
  );
  has(
    errorsAfter((o) => (o.org.slug = "Quillmont Living")),
    'org.slug: "Quillmont Living" must be lowercase',
  );
  // every problem is reported at once
  const many = errorsAfter((o) => {
    o.facilities[0].on_call.escalation_minutes = {
      P1: 30,
      P2: 30,
      P3: 60,
      P4: 240,
    };
    o.facilities[1].reputation = { ask_all: false };
    o.org.plan = "enterprise" as never;
  });
  assertEquals(many.length, 3, many.join("\n"));
  await assertRejects(
    () => provision({ version: 1 }),
    ProvisionError,
    "org: is required",
  );
});
