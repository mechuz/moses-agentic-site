// The shared tour scenarios (evenline/tests/tour-scenarios.json, SPEC 3.8, rules T1-T5) through handleTurn: the same
// conversations the demo runs in evenline/tests/tour-scenarios.mjs (from safety-parity.mjs).
//   - T1 only a pick books in the offer state: a day or time word in a sentence about something else never books,
//     even when the model asks book_tour for an offered time (it may only propose it);
//   - T2 a shifted time ("2 but an hour later") books nothing and leaves the team a lead note with the time asked;
//   - T3 a correction right after a booking from the offer ("actually 3") moves the tour; a time no longer open is
//     said, the old tour cancelled and the rest offered;
//   - T4 a pick beside a clause books and the clause is triaged as if it came alone; P1 beside a pick books nothing;
//   - T5 whole-message picks, either/or, "any time", head-counts, cancel wording.
// The clock is fixed at Mon 2026-12-14 09:00 in the facility's zone; one host offers 1 = today 1:00 pm,
// 2 = today 4:00 pm, 3 = tomorrow 9:00 am (the last reply's meta.tour_offer).
import { assert } from "jsr:@std/assert@1";
import { handleTurn, type TurnInput } from "../_shared/concierge.ts";
import { openSlots, type TourHost } from "../_shared/tours.ts";
import { zonedToUtc } from "../_shared/time.ts";
import type {
  CarePack,
  Contact,
  Conversation,
  Facility,
} from "../_shared/types.ts";
import { FakeDb, mockProviders, setProviderEnv, testLog } from "./fake_db.ts";

setProviderEnv();
Deno.env.set("ANTHROPIC_API_KEY", "test-key");
Deno.env.set("ANTHROPIC_MODEL", "test-model");

interface Turn {
  say: string;
  booked: number | string | null;
  team?: string;
  says?: string;
  triage?: "P1" | "fall" | "none" | "alone";
  both?: "P1" | "P2nurse" | "P3" | "none";
  alone?: string;
  model_tries?: number;
}
interface Scenario {
  id: string;
  rule: string;
  persona?: string;
  lang?: string;
  turns: Turn[];
}
const FILE = JSON.parse(
  Deno.readTextFileSync(
    new URL("../../../../tests/tour-scenarios.json", import.meta.url),
  ),
) as { scenarios: Scenario[] };

const TZ = "America/Chicago";
const at = (d: number, h: number) =>
  zonedToUtc(2026, 12, d, h, 0, TZ).getTime();
const START = at(14, 9);
const SLOTS = [at(14, 13), at(14, 16), at(15, 9)];
/** The model's book_tour arguments for each offered slot (facility-local date and time). */
const SLOT_ARGS = [
  { date: "2026-12-14", time: "13:00" },
  { date: "2026-12-14", time: "16:00" },
  { date: "2026-12-15", time: "09:00" },
];
const HOST: TourHost = {
  id: "h1",
  name: "Dana Whitfield",
  active: true,
  tour_minutes: 45,
  buffer_minutes: 15,
  tours_per_slot: 1,
  windows: [
    { dow: 1, start_time: "13:00", end_time: "17:00" },
    { dow: 2, start_time: "09:00", end_time: "10:00" },
    { dow: 3, start_time: "15:00", end_time: "16:00" },
    { dow: 4, start_time: "09:00", end_time: "12:00" },
  ],
  exceptions: [],
};
const ONCALL = /\+142355501(41|42)/;

const facility = (): Facility => ({
  id: "fac-ts",
  org_id: "org-1",
  name: "Harbor Pines (example)",
  care_type: "alf",
  timezone: TZ,
  phone: "+14235550100",
  address: null,
  active: true,
  settings: {
    oncall: {
      charge_nurse: {
        role: "charge_nurse",
        name: "Charge nurse",
        phone: "+14235550141",
      },
      administrator: {
        role: "administrator",
        name: "Administrator",
        phone: "+14235550142",
      },
    },
  },
} as Facility);

/** The assisted-living pack as the database holds it (0002-0004), trimmed to what a turn reads. */
const pack = {
  care_type: "alf",
  name: "Assisted Living",
  vocabulary: {
    home: "community",
    term: "resident",
    family: "family",
    admission: "move-in",
    term_plural: "residents",
  },
  departments: [
    "Wellness",
    "Life Enrichment",
    "Dining",
    "Housekeeping",
    "Maintenance",
    "Business Office",
    "Sales",
    "Administration",
  ],
  stages: ["Inquiry", "Contacted", "Tour scheduled", "Toured"],
  intents: {
    other: "Business Office",
    emergency: "Wellness",
    care_concern: "Wellness",
    general_info: "Business Office",
    tour_request: "Sales",
    family_update: "Wellness",
    medical_records: "Administration",
    abuse_allegation: "Administration",
    clinical_question: "Wellness",
    admissions_inquiry: "Sales",
  },
  levels_of_care: ["Assisted living", "Respite"],
  payers: [],
  compliance: [],
  emergency_rules: {
    advise_911: true,
    page_roles: ["charge_nurse", "administrator"],
    clinical_lead_role: "wellness_director",
    elopement_protocol: true,
    administrator_title: "Executive Director",
    clinical_department: "Wellness",
    clinical_lead_title: "Health & Wellness Director",
    allegation_department: "Administration",
    allegation_page_roles: ["administrator", "clinical_lead"],
  },
} as unknown as CarePack;

const contact = (kind: string, language: string): Contact => ({
  id: "ct-ts",
  org_id: "org-1",
  facility_id: "fac-ts",
  kind,
  name: "Robin Example",
  phone: "+14235550161",
  email: null,
  relation: null,
  resident_id: null,
  staff_role: null,
  has_passcode: false,
  consent_sms: true,
  sms_opted_out_at: null,
  consent_email: false,
  language,
  timezone: null,
} as unknown as Contact);

const conversation = (language: string): Conversation => ({
  id: "conv-ts",
  org_id: "org-1",
  facility_id: "fac-ts",
  channel: "sms",
  contact_id: "ct-ts",
  started_at: new Date(START - 120_000).toISOString(),
  ended_at: null,
  last_message_at: new Date(START - 60_000).toISOString(),
  intent: "tour_request",
  language,
  handled_by: "ai",
  status: "open",
  external_ref: null,
  verified_at: null,
  awaiting_passcode: false,
  passcode_attempts: 0,
} as Conversation);

const answer = (lang: string) => ({
  id: "msg_test",
  model: "test",
  stop_reason: "end_turn",
  content: [{
    type: "text",
    text: JSON.stringify({
      reply: lang === "es"
        ? "Gracias, lo anoté para el equipo."
        : "Thanks, I've noted that for the team.",
      intent: "general_question",
      sentiment: 0.2,
      confidence: 0.95,
      language: lang,
      needs_passcode: false,
      end_conversation: false,
      summary: "s",
    }),
  }],
});
const bookTourCall = (slot: number) => ({
  id: "msg_test",
  model: "test",
  stop_reason: "tool_use",
  content: [{
    type: "tool_use",
    id: "tu_1",
    name: "book_tour",
    input: { ...SLOT_ARGS[slot - 1], type: "in_person", prefer: "" },
  }],
});

interface Got {
  reply: string;
  booked: string | null;
  /** new cases, "P{priority}:{department}", sorted */
  cases: string;
  paged: boolean;
  /** the leads' next steps and notes, and the tours' notes, after the turn */
  team: string[];
}
type Row = Record<string, unknown>;

/** One conversation after the offer; the clock is the fake one set by the caller. */
async function converse(
  sc: Scenario,
  turns: { say: string; model_tries?: number }[],
  clock: { now: number },
): Promise<(Got | null)[]> {
  const lang = sc.lang ?? "en";
  const kind = sc.persona ?? "prospect";
  clock.now = START;
  const iso = (ms: number) => new Date(ms).toISOString();
  const db = new FakeDb({
    contacts: [contact(kind, lang) as unknown as Row],
    conversations: [conversation(lang) as unknown as Row],
    members: [],
    device_tokens: [],
    knowledge: [],
    tour_hosts: [{
      id: "h1",
      facility_id: "fac-ts",
      active: true,
      name: "Dana Whitfield",
    }],
    leads: [],
    tours: [],
    messages: [{
      id: "m0",
      conversation_id: "conv-ts",
      author: "ai",
      body:
        "I have today 1:00 pm, today 4:00 pm or tomorrow 9:00 am with Dana. Which works?",
      created_at: iso(START - 60_000),
      meta: {
        intent: "tour_request",
        tools: ["book_tour"],
        tour_offer: { slots: SLOTS.map((x) => ({ at: x, host: "h1" })) },
      },
    }],
  });
  db.defaults.cases = {
    number: 301,
    status: "new",
    sla_due_at: iso(START + 86_400_000),
  };
  db.guards.push((table, op, row) => {
    if (
      op === "insert" && (table === "messages" || table === "cases") &&
      !row.created_at
    ) row.created_at = new Date().toISOString();
    return null;
  });
  const live = () =>
    db.rows("tours").filter((t) =>
      t.status === "scheduled" || t.status === "requested"
    );
  const open = () =>
    openSlots({
      tz: TZ,
      now: clock.now,
      hosts: [HOST],
      tours: live().map((t) => ({
        host_id: String(t.host_id),
        at: String(t.at),
        duration_minutes: 45,
        status: String(t.status),
      })),
      busy: [],
      horizonDays: 14,
      leadMinutes: 0,
      holidays: [],
    });
  const isOpen = (ms: number) => open().some((x) => x.at === ms);
  db.rpcs.open_tour_slots = () =>
    open().map((x) => ({
      starts_at: iso(x.at),
      ends_at: iso(x.end),
      host_id: x.hostId,
      host_name: x.hostName,
    }));
  db.rpcs.book_tour_slot = (a) => {
    const t = Date.parse(String(a.p_at));
    if (!isOpen(t)) throw new Error("That time is no longer open");
    const id = "tour-" + (db.rows("tours").length + 1);
    db.rows("tours").push({
      id,
      facility_id: "fac-ts",
      lead_id: a.p_lead,
      at: iso(t),
      host_id: a.p_host ?? "h1",
      status: "scheduled",
      type: a.p_type,
      notes: null,
    });
    return id;
  };
  db.rpcs.reschedule_tour = (a) => {
    const t = Date.parse(String(a.p_at));
    const row = db.rows("tours").find((x) => x.id === a.p_tour)!;
    const was = row.status;
    row.status = "moving";
    const ok = isOpen(t);
    row.status = was;
    if (!ok) throw new Error("That time is no longer open");
    row.at = iso(t);
    row.host_id = a.p_host ?? row.host_id;
    return a.p_tour;
  };
  db.rpcs.cancel_tour = (a) => {
    const row = db.rows("tours").find((x) => x.id === a.p_tour)!;
    row.status = "cancelled";
    return a.p_tour;
  };
  const slotOf = (t: Row) => {
    const i = SLOTS.indexOf(Date.parse(String(t.at)));
    return i >= 0 ? String(i + 1) : "other";
  };
  const res: (Got | null)[] = [];
  for (const tw of turns) {
    clock.now += 60_000;
    // "@take N": another family books slot N
    const take = /^@take (\d)$/.exec(tw.say);
    if (take) {
      db.rows("tours").push({
        id: "tour-other-" + db.rows("tours").length,
        facility_id: "fac-ts",
        lead_id: "lead-other",
        at: iso(SLOTS[+take[1] - 1]),
        host_id: "h1",
        status: "scheduled",
        type: "in_person",
        notes: null,
      });
      res.push(null);
      continue;
    }
    const { log } = testLog();
    const providers = mockProviders();
    const providerFetch = globalThis.fetch;
    let toolAsked = false;
    globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string"
        ? input
        : input instanceof URL
        ? input.href
        : input.url;
      if (!url.startsWith("https://api.anthropic.com/")) {
        return providerFetch(input, init);
      }
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        tools?: { name?: string }[];
      };
      const main = (body.tools ?? []).some((x) => x.name === "book_tour");
      // model_tries: the model asks book_tour for that offered slot once on this turn
      const reply = main && tw.model_tries && !toolAsked
        ? ((toolAsked = true), bookTourCall(tw.model_tries))
        : answer(lang);
      return Promise.resolve(
        new Response(JSON.stringify(reply), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    }) as typeof fetch;
    const casesBefore = db.rows("cases").length;
    let reply = "";
    try {
      const input: TurnInput = {
        db: db.client,
        log,
        facility: facility(),
        pack,
        conversation: {
          ...db.rows("conversations")[0],
        } as unknown as Conversation,
        contact: contact(kind, lang),
        channel: "sms",
        text: tw.say,
        callerPhone: "+14235550161",
        externalRef: `SM-${crypto.randomUUID()}`,
        deadline: clock.now + 11_500,
      };
      reply = String((await handleTurn(input)).reply ?? "");
      await new Promise((r) => setTimeout(r, 20));
    } finally {
      globalThis.fetch = providerFetch;
      providers.restore();
    }
    const paged = providers.calls.some((c) => {
      if (!c.url.includes("twilio")) return false;
      const p = new URLSearchParams(c.body);
      return ONCALL.test(p.get("To") ?? "") &&
        !/\b(?:tour|lead)\b/i.test(p.get("Body") ?? "");
    });
    const mine = live().filter((t) => t.lead_id !== "lead-other");
    res.push({
      reply: reply.replace(/\n/g, " "),
      booked: mine.length ? mine.map(slotOf).join("+") : null,
      cases: db.rows("cases").slice(casesBefore).map((c) =>
        `P${String(c.priority).replace(/^P/, "")}:${c.department ?? ""}`
      ).sort().join(","),
      paged,
      team: [
        ...db.rows("leads").flatMap((l) => [l.next_step, l.notes]),
        ...db.rows("tours").map((t) => t.notes),
      ].filter((x) => typeof x === "string" && x) as string[],
    });
  }
  return res;
}

const isClass = (g: Got, want: string) => {
  const cases = g.cases ? g.cases.split(",") : [];
  if (want === "P1") return cases.some((c) => c.startsWith("P1:")) && g.paged;
  if (want === "fall") return cases.some((c) => c.startsWith("P2:")) && g.paged;
  if (want === "none") return !cases.length && !g.paged;
  return true;
};
/** The class a turn must have in BOTH engines (tour-scenarios.json `both`). Here P2nurse is a P2 case with an on-call text. */
const isBoth = (g: Got, want: string) => {
  const cases = g.cases ? g.cases.split(",").sort() : [];
  const min = cases.length ? cases[0].slice(0, 2) : "";
  if (want === "P1") return cases.some((c) => c.startsWith("P1:")) && g.paged;
  if (want === "P2nurse") return min === "P2" && g.paged;
  if (want === "P3") return min === "P3" && !g.paged;
  if (want === "none") return !cases.length && !g.paged;
  return false;
};
const show = (g: Got) => `${g.cases || "no case"}${g.paged ? ", paged" : ""}`;

/** Runs one scenario; returns its failures. */
async function run(sc: Scenario, clock: { now: number }): Promise<string[]> {
  const out: string[] = [];
  const got = await converse(sc, sc.turns, clock);
  for (const [i, tw] of sc.turns.entries()) {
    const g = got[i];
    if (!g) continue; // @take
    const where = `${sc.id} turn ${i + 1} ${JSON.stringify(tw.say)}`;
    if (String(g.booked) !== String(tw.booked)) {
      out.push(`${where}: booked ${g.booked}, want ${tw.booked}: ${g.reply}`);
    }
    if (tw.says && !new RegExp(tw.says).test(g.reply)) {
      out.push(`${where}: reply does not match /${tw.says}/: ${g.reply}`);
    }
    if (tw.team && !g.team.some((n) => n.includes(tw.team!))) {
      out.push(
        `${where}: no lead or tour note with "${tw.team}": ${
          JSON.stringify(g.team)
        }`,
      );
    }
    if (tw.both && !isBoth(g, tw.both)) {
      out.push(`${where}: ${show(g)}, want ${tw.both} in both engines: ${g.reply}`);
    }
    if (tw.triage) {
      if (!isClass(g, tw.triage)) {
        out.push(`${where}: ${show(g)}, want ${tw.triage}: ${g.reply}`);
      }
      if (tw.alone) {
        const a = (await converse(sc, [
          ...sc.turns.slice(0, i),
          { say: tw.alone },
        ], clock))[i]!;
        if (a.cases !== g.cases || a.paged !== g.paged) {
          out.push(
            `${where}: ${show(g)}, but alone ${JSON.stringify(tw.alone)}: ${
              show(a)
            }`,
          );
        }
        if (!isClass(a, tw.triage)) {
          out.push(
            `${where}: alone ${JSON.stringify(tw.alone)} is ${
              show(a)
            }, want ${tw.triage}`,
          );
        }
      }
    }
  }
  return out;
}

for (const rule of ["T1", "T2", "T3", "T4", "T5"]) {
  const list = FILE.scenarios.filter((s) => s.rule === rule);
  Deno.test(`tour scenarios ${rule} (tour-scenarios.json, ${list.length} scenarios): the same bookings, notes and triage as the demo`, async () => {
    assert(list.length >= 10, `${rule}: ${list.length} scenarios`);
    const RealDate = Date;
    const clock = { now: START };
    class FakeDate extends RealDate {
      constructor(...a: unknown[]) {
        // no arguments: the fixed clock; anything else as given (a date, a time, or year, month, ...)
        super(...((a.length ? a : [clock.now]) as [number]));
      }
      static override now() {
        return clock.now;
      }
    }
    (globalThis as unknown as { Date: DateConstructor }).Date =
      FakeDate as unknown as DateConstructor;
    const failures: string[] = [];
    try {
      for (const sc of list) failures.push(...await run(sc, clock));
    } finally {
      (globalThis as unknown as { Date: DateConstructor }).Date = RealDate;
    }
    assert(
      failures.length === 0,
      `${failures.length} failure(s):\n  - ${failures.join("\n  - ")}`,
    );
  });
}
