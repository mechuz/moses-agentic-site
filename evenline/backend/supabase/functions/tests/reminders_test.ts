// Scheduled reminders the sla-sweeper sends (SPEC 3.1, 3.6, 3.8), on an in-memory database with mocked Twilio /
// Brevo: the regulatory "due soon" notice (4 h before), the records callback task, the day-before tour text.
// Each is sent once (claimed with a conditional update), and never for closed work or opted-out contacts.
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import type { Ctx } from "../_shared/notify-core.ts";
import {
  callbackReminder,
  type CaseTask,
  REGULATORY_REMINDER_HOURS,
  regulatoryReminder,
  tourReminder,
  type TourRow,
} from "../_shared/reminders.ts";
import type { CarePack, CaseRow, Facility } from "../_shared/types.ts";
import {
  daytimeZone,
  FakeDb,
  mockProviders,
  setProviderEnv,
  testLog,
} from "./fake_db.ts";

setProviderEnv();
const TZ = daytimeZone();
const PACK = {
  care_type: "snf",
  emergency_rules: { clinical_department: "Nursing", tour_label: "tour" },
} as unknown as CarePack;
const F: Facility = {
  id: "fac-1",
  org_id: "org-1",
  name: "Harbor Pines (example)",
  care_type: "snf",
  timezone: TZ,
  phone: "+14235550100",
  address: null,
  active: true,
  settings: {
    console_url: "https://console.example.com",
    oncall: {
      administrator: {
        role: "administrator",
        name: "Administrator",
        phone: "+14235550112",
        email: "administrator@example.com",
      },
    },
    department_contacts: {
      "Medical Records": [{
        role: "records",
        name: "Records office",
        phone: "+14235550120",
        email: "records@example.com",
      }],
    },
  },
} as Facility;

const H = 3600_000;
function setup(seed: Record<string, Record<string, unknown>[]> = {}) {
  const db = new FakeDb({ members: [], ...seed });
  const t = testLog();
  const ctx: Ctx = { db: db.client, actor: "svc:sla-sweeper", log: t.log };
  return { db, ctx };
}
function recordsCase(dueInHours: number, o: Partial<CaseRow> = {}): CaseRow {
  return {
    id: "case-1",
    number: 41,
    org_id: "org-1",
    facility_id: F.id,
    department: "Medical Records",
    priority: "P5",
    status: "open",
    category: "records_request",
    regulatory_rule: "cfr483_10g2",
    regulatory_due_at: new Date(Date.now() + dueInHours * H).toISOString(),
    regulatory_reminded_at: null,
    ...o,
  } as CaseRow;
}

Deno.test(`regulatory reminder: ${REGULATORY_REMINDER_HOURS} h before the legal due time, department + administrator, once`, async () => {
  const c = recordsCase(3);
  const { db, ctx } = setup({ cases: [{ ...c }] });
  const m = mockProviders();
  try {
    assertEquals(
      await regulatoryReminder(ctx, F, PACK, recordsCase(6)),
      "skipped",
      "not yet",
    );
    assertEquals(await regulatoryReminder(ctx, F, PACK, c), "sent");
    const mails = m.calls.filter((x) => x.url.includes("brevo")).map((x) =>
      JSON.parse(x.body)
    );
    assertEquals(mails.map((x) => x.to[0].email).sort(), [
      "administrator@example.com",
      "records@example.com",
    ]);
    assertStringIncludes(
      mails[0].subject,
      "[Due soon] Case #41: records request due ",
    );
    assertStringIncludes(mails[0].textContent, "(cfr483_10g2)");
    assertStringIncludes(
      mails[0].textContent,
      "https://console.example.com/#/cases/case-1",
    );
    assert(db.rows("cases")[0].regulatory_reminded_at);
    assertEquals(db.rows("case_events").length, 1);
    assertEquals(
      await regulatoryReminder(ctx, F, PACK, c),
      "skipped",
      "claimed: overlapping sweeps never double-send",
    );
    assertEquals(
      await regulatoryReminder(
        ctx,
        F,
        PACK,
        recordsCase(1, { status: "resolved" }),
      ),
      "skipped",
    );
    assertEquals(
      await regulatoryReminder(
        ctx,
        F,
        PACK,
        recordsCase(1, { regulatory_due_at: null }),
      ),
      "skipped",
    );
    assert(
      !m.calls.some((x) => x.url.includes("twilio")),
      "push + email only, never SMS",
    );
  } finally {
    m.restore();
  }
});

Deno.test("records callback task: due now -> push + email to the department, once; done or future tasks wait", async () => {
  const task: CaseTask = {
    id: "task-1",
    case_id: "case-1",
    facility_id: F.id,
    kind: "records_callback",
    title: "Call back: find out exactly what they're looking for",
    due_at: new Date(Date.now() - 60_000).toISOString(),
    done_at: null,
    reminded_at: null,
  };
  const { db, ctx } = setup({ case_tasks: [{ ...task }] });
  const c = {
    id: "case-1",
    number: 41,
    facility_id: F.id,
    department: "Medical Records",
    status: "open",
  } as unknown as CaseRow;
  const m = mockProviders();
  try {
    assertEquals(
      await callbackReminder(ctx, F, PACK, {
        ...task,
        due_at: new Date(Date.now() + H).toISOString(),
      }, c),
      "skipped",
    );
    assertEquals(
      await callbackReminder(ctx, F, PACK, {
        ...task,
        done_at: new Date().toISOString(),
      }, c),
      "skipped",
    );
    assertEquals(
      await callbackReminder(ctx, F, PACK, task, { ...c, status: "closed" }),
      "skipped",
    );
    assertEquals(await callbackReminder(ctx, F, PACK, task, c), "sent");
    const mails = m.calls.filter((x) => x.url.includes("brevo")).map((x) =>
      JSON.parse(x.body)
    );
    assertEquals(mails.map((x) => x.to[0].email), ["records@example.com"]);
    assertEquals(
      mails[0].subject,
      "[Task due] Case #41: Call back: find out exactly what they're looking for",
    );
    assert(db.rows("case_tasks")[0].reminded_at);
    assertEquals(await callbackReminder(ctx, F, PACK, task, c), "skipped");
  } finally {
    m.restore();
  }
});

Deno.test("tour reminder: the day before, by SMS with consent, once; EN and ES; opted out or past tours skipped", async () => {
  const contact = (o: Record<string, unknown> = {}) => ({
    id: "ct-1",
    org_id: "org-1",
    facility_id: F.id,
    kind: "prospect",
    name: "Pat Doe",
    phone: "+18655550150",
    email: null,
    consent_sms: true,
    sms_opted_out_at: null,
    language: "en",
    timezone: TZ,
    ...o,
  });
  const tour = (atInHours: number, o: Partial<TourRow> = {}): TourRow => ({
    id: "tour-1",
    facility_id: F.id,
    lead_id: "lead-1",
    at: new Date(Date.now() + atInHours * H).toISOString(),
    status: "scheduled",
    reminder_sent_at: null,
    ...o,
  });
  const run = async (c: Record<string, unknown>, t: TourRow) => {
    const { db, ctx } = setup({
      leads: [{ id: "lead-1", contact_id: "ct-1" }],
      contacts: [c],
      tours: [{ ...t }],
    });
    const m = mockProviders();
    try {
      const r = await tourReminder(ctx, F, PACK, t);
      const again = r === "sent" ? await tourReminder(ctx, F, PACK, t) : null;
      return {
        r,
        again,
        sms: m.calls.filter((x) => x.url.includes("twilio")).map((x) =>
          new URLSearchParams(x.body).get("Body") ?? ""
        ),
        db,
      };
    } finally {
      m.restore();
    }
  };
  const due = await run(contact(), tour(23.9));
  assertEquals(due.r, "sent");
  assertEquals(due.again, "skipped", "reminder_sent_at claims it");
  assertEquals(due.sms.length, 1);
  assert(
    /^Reminder from Harbor Pines \(example\): your tour is tomorrow at \d{1,2}:\d\d [ap]m\. Reply CHANGE for a new time or CANCEL TOUR to cancel\. Reply STOP to opt out\.$/
      .test(due.sms[0]),
    due.sms[0],
  );
  const es = await run(contact({ language: "es" }), tour(23.9));
  assert(
    /^Recordatorio de Harbor Pines \(example\): su cita es mañana a las \d{1,2}:\d\d [ap]\. m\. Responda CAMBIAR/
      .test(es.sms[0]),
    es.sms[0],
  );
  assert(!es.sms[0].includes("m.."), "no doubled period after a. m. / p. m.");
  assertEquals((await run(contact(), tour(25))).r, "not_yet");
  assertEquals(
    (await run(
      contact({ sms_opted_out_at: new Date().toISOString() }),
      tour(23.9),
    )).r,
    "skipped",
  );
  assertEquals(
    (await run(contact({ consent_sms: false }), tour(23.9))).r,
    "skipped",
  );
  assertEquals(
    (await run(contact(), tour(23.9, { status: "cancelled" }))).r,
    "skipped",
  );
  assertEquals((await run(contact(), tour(-1))).r, "skipped");
});
