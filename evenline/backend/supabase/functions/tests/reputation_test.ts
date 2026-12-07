// Outbound engine end to end (in-memory database, mocked Twilio / Brevo): the review request and the
// service-recovery alert after a rating, and the allegation page.
//   - grievance, allegation, P1, crisis and hospice "possible death at home" cases never get review text;
//   - a normal case rated 1 gets the review request AND alerts the administrator; rated 5 gets the request;
//   - no gating: an old ask_all=false / min_rating row still asks every family that rated;
//   - an allegation pages the administrator and the clinical lead, never the Business Office.
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  type Ctx,
  pageAllegation,
  reputationFollowUp,
} from "../_shared/notify-core.ts";
import type {
  CarePack,
  CaseRow,
  Facility,
  Priority,
} from "../_shared/types.ts";
import {
  daytimeZone,
  FakeDb,
  mockProviders,
  setProviderEnv,
  testLog,
} from "./fake_db.ts";

setProviderEnv();
const TZ = daytimeZone();
const REVIEW_URL = "https://reviews.example.com/harbor-pines";

function facility(
  care_type: Facility["care_type"],
  reputation: Record<string, unknown> = {
    review_url: REVIEW_URL,
    ask_all: true,
  },
): Facility {
  return {
    id: `fac-${care_type}`,
    org_id: "org-1",
    name: `Harbor Pines ${care_type.toUpperCase()} (example)`,
    care_type,
    timezone: TZ,
    phone: "+14235550100",
    address: null,
    active: true,
    settings: {
      reputation,
      oncall: {
        charge_nurse: {
          role: "charge_nurse",
          name: "Charge nurse",
          phone: "+14235550111",
        },
        administrator: {
          role: "administrator",
          name: "Administrator",
          phone: "+14235550112",
          email: "administrator@example.com",
        },
        clinical_lead: {
          role: "don",
          name: "Director of Nursing",
          phone: "+14235550113",
          email: "don@example.com",
        },
        abuse_coordinator: {
          role: "abuse_coordinator",
          name: "Abuse coordinator",
          phone: "+14235550114",
        },
      },
      department_contacts: {
        "Business Office": [{
          role: "business_office",
          name: "Business office",
          phone: "+14235550119",
          email: "billing@example.com",
        }],
      },
    },
  };
}

const CONTACT = {
  id: "contact-1",
  org_id: "org-1",
  facility_id: "fac-snf",
  kind: "family",
  name: "Dana Example",
  phone: "+18655550150",
  email: "dana@example.com",
  relation: "daughter",
  resident_id: null,
  staff_role: null,
  has_passcode: true,
  consent_sms: true,
  sms_opted_out_at: null,
  consent_email: true,
  language: "en",
  timezone: TZ,
};

let n = 0;
function caseRow(
  f: Facility,
  o: {
    category: string;
    priority: Priority;
    is_grievance?: boolean;
    satisfaction: number;
    sensitive?: boolean;
    sensitive_reason?: string;
  },
): CaseRow {
  n++;
  return {
    id: `case-${n}`,
    number: 100 + n,
    org_id: f.org_id,
    facility_id: f.id,
    conversation_id: null,
    contact_id: CONTACT.id,
    resident_id: null,
    title: `Case ${n}`,
    category: o.category,
    department: "Nursing",
    priority: o.priority,
    status: "resolved",
    assignee_id: null,
    sla_due_at: new Date().toISOString(),
    resolved_at: new Date().toISOString(),
    is_grievance: o.is_grievance ?? false,
    sensitive: o.sensitive ?? false,
    sensitive_reason: o.sensitive_reason ?? null,
    satisfaction: o.satisfaction,
    source: "ai",
    escalation_level: 0,
    last_escalated_at: null,
    sla_breached_at: null,
    review_requested_at: null,
    recovery_alerted_at: null,
    created_at: new Date().toISOString(),
  };
}

function setup(f: Facility, c: CaseRow) {
  const db = new FakeDb({
    cases: [{ ...c, reputation_processed_at: null }],
    contacts: [{ ...CONTACT, facility_id: f.id }],
    members: [],
    device_tokens: [],
  });
  // Mirror of the migration 0004 guard: the database refuses review requests for excluded cases.
  db.guards.push((table, op, row) => {
    if (
      table !== "outbound_messages" || op !== "insert" ||
      row.purpose !== "review_request"
    ) return null;
    const k = db.rows("cases").find((x) => x.id === row.related_id);
    return k && (k.sensitive || k.is_grievance || k.priority === "P1")
      ? "Review request refused"
      : null;
  });
  const { log, events } = testLog();
  const ctx: Ctx = { db: db.client, actor: "svc:test", log };
  return { db, ctx, events };
}

const outbound = (db: FakeDb, purpose: string) =>
  db.rows("outbound_messages").filter((r) => r.purpose === purpose);
const familyText = (db: FakeDb) =>
  db.rows("outbound_messages").filter((r) =>
    r.to_address === CONTACT.phone || r.to_address === CONTACT.email
  );

const EXCLUDED: [
  string,
  Facility["care_type"],
  Parameters<typeof caseRow>[1],
][] = [
  ["grievance", "snf", {
    category: "complaint",
    priority: "P2",
    is_grievance: true,
    satisfaction: 1,
  }],
  ["allegation", "alf", {
    category: "abuse_allegation",
    priority: "P1",
    is_grievance: true,
    satisfaction: 5,
  }],
  ["P1", "snf", { category: "fall", priority: "P1", satisfaction: 4 }],
  ["crisis", "mc", {
    category: "behavioral_crisis",
    priority: "P2",
    satisfaction: 2,
  }],
  ["self-harm", "home", {
    category: "self_harm",
    priority: "P1",
    satisfaction: 5,
  }],
  ["hospice possible death at home", "hospice", {
    category: "death_notification",
    priority: "P1",
    satisfaction: 5,
  }],
  ["P1 lowered to P2 (sticky)", "snf", {
    category: "fall",
    priority: "P2",
    satisfaction: 5,
    sensitive: true,
    sensitive_reason: "p1",
  }],
  ["flagged sensitive", "ccrc", {
    category: "dining",
    priority: "P3",
    satisfaction: 1,
    sensitive: true,
    sensitive_reason: "flagged",
  }],
];

for (const [label, type, o] of EXCLUDED) {
  Deno.test(`reputation: ${label} never gets rating or review text`, async () => {
    const f = facility(type);
    const c = caseRow(f, o);
    const { db, ctx } = setup(f, c);
    const p = mockProviders();
    try {
      assertEquals(await reputationFollowUp(ctx, f, c), "excluded");
      assertEquals(familyText(db), [], "nothing to the family");
      assertEquals(outbound(db, "review_request"), []);
      assertEquals(p.calls.length, 0, "no provider request");
      const row = db.rows("cases")[0];
      assertEquals(row.review_requested_at, null);
      assert(
        row.reputation_processed_at,
        "marked processed so the sweeper stops",
      );
      const a = db.rows("audit_log");
      assertEquals(a.map((x) => x.action), ["review_request_blocked"]);
      // a second sweep does not write another audit row
      assertEquals(await reputationFollowUp(ctx, f, c), "excluded");
      assertEquals(db.rows("audit_log").length, 1);
    } finally {
      p.restore();
    }
  });
}

Deno.test("reputation: a normal case rated 1 gets the review request and alerts the administrator", async () => {
  const f = facility("snf");
  const c = caseRow(f, {
    category: "laundry",
    priority: "P3",
    satisfaction: 1,
  });
  const { db, ctx } = setup(f, c);
  const p = mockProviders();
  try {
    assertEquals(await reputationFollowUp(ctx, f, c), "review_sent");
    const review = outbound(db, "review_request");
    assertEquals(review.length, 1);
    assertEquals(review[0].to_address, CONTACT.phone);
    assertEquals(review[0].status, "sent");
    assert(String(review[0].body).includes(REVIEW_URL));
    assert(String(review[0].body).includes("honest review"));
    assert(
      !/gift|discount|reward|\$|5 stars|five stars/i.test(
        String(review[0].body),
      ),
      "no incentives, no star prompting",
    );
    const recovery = outbound(db, "service_recovery");
    assertEquals(recovery.map((r) => r.to_address).sort(), [
      "+14235550112",
      "administrator@example.com",
    ]);
    assert(String(recovery[0].body).includes("rated 1/5"));
    const row = db.rows("cases")[0];
    assert(
      row.recovery_alerted_at && row.review_requested_at &&
        row.reputation_processed_at,
    );
    assertEquals(db.rows("audit_log").map((x) => x.action), [
      "review_requested",
    ]);
    // idempotent: nothing new on the next sweep
    const sent = db.rows("outbound_messages").length;
    await reputationFollowUp(ctx, f, row as unknown as CaseRow);
    assertEquals(db.rows("outbound_messages").length, sent);
  } finally {
    p.restore();
  }
});

Deno.test("reputation: a normal case rated 5 gets the same review request and no recovery alert", async () => {
  const f = facility("alf");
  const c = caseRow(f, {
    category: "maintenance",
    priority: "P2",
    satisfaction: 5,
  });
  const { db, ctx } = setup(f, c);
  const p = mockProviders();
  try {
    assertEquals(await reputationFollowUp(ctx, f, c), "review_sent");
    assertEquals(outbound(db, "review_request").length, 1);
    assertEquals(outbound(db, "service_recovery"), []);
    assert(
      p.calls.some((x) =>
        x.url.includes("/Messages.json") &&
        x.body.includes(encodeURIComponent(CONTACT.phone))
      ),
    );
  } finally {
    p.restore();
  }
});

Deno.test("reputation: no gating, even on an old row with ask_all false and min_rating 4", async () => {
  const f = facility("snf", {
    review_url: REVIEW_URL,
    ask_all: false,
    min_rating: 4,
  });
  const c = caseRow(f, { category: "dining", priority: "P3", satisfaction: 3 });
  const { db, ctx } = setup(f, c);
  const p = mockProviders();
  try {
    assertEquals(await reputationFollowUp(ctx, f, c), "review_sent");
    assertEquals(outbound(db, "review_request").length, 1);
  } finally {
    p.restore();
  }
});

Deno.test("reputation: no review_url means no review requests (low rating still alerts)", async () => {
  const f = facility("snf", {});
  const c = caseRow(f, { category: "dining", priority: "P3", satisfaction: 2 });
  const { db, ctx } = setup(f, c);
  const p = mockProviders();
  try {
    assertEquals(await reputationFollowUp(ctx, f, c), "recovery");
    assertEquals(outbound(db, "review_request"), []);
    assertEquals(outbound(db, "service_recovery").length, 2);
  } finally {
    p.restore();
  }
});

Deno.test("allegation page: administrator and clinical lead are paged, never the Business Office", async () => {
  const f = facility("snf");
  const pack = {
    care_type: "snf",
    emergency_rules: {
      clinical_department: "Nursing",
      page_roles: ["charge_nurse", "administrator"],
      elopement_protocol: true,
      advise_911: true,
      allegation_department: "Administration",
      administrator_title: "Administrator",
      clinical_lead_role: "don",
      clinical_lead_title: "Director of Nursing",
    },
  } as unknown as CarePack;
  const db = new FakeDb({ members: [], device_tokens: [] });
  const { log } = testLog();
  const p = mockProviders();
  try {
    const out = await pageAllegation(
      { db: db.client, actor: "svc:test", log },
      {
        facility: f,
        pack,
        caseRow: {
          id: "case-a",
          number: 7,
          facility_id: f.id,
          org_id: f.org_id,
        },
        channel: "voice",
      },
    );
    assertEquals(out.administrator, 1);
    assertEquals(out.clinical_lead, 1);
    const sms = db.rows("outbound_messages").filter((r) => r.channel === "sms")
      .map((r) => r.to_address).sort();
    assertEquals(sms, [
      "+14235550111",
      "+14235550112",
      "+14235550113",
      "+14235550114",
    ]);
    // voice calls wake the administrator, the clinical lead and the coordinator; the charge nurse gets the text
    const calls = db.rows("outbound_messages").filter((r) =>
      r.channel === "voice"
    ).map((r) => r.to_address).sort();
    assertEquals(calls, ["+14235550112", "+14235550113", "+14235550114"]);
    const emails = db.rows("outbound_messages").filter((r) =>
      r.channel === "email"
    ).map((r) => r.to_address).sort();
    assertEquals(emails, ["administrator@example.com", "don@example.com"]);
    assert(
      !db.rows("outbound_messages").some((r) =>
        r.to_address === "+14235550119" ||
        r.to_address === "billing@example.com"
      ),
    );
    const text = String(
      db.rows("outbound_messages").find((r) => r.channel === "sms")!.body,
    );
    assert(
      text.includes("Administration") &&
        text.includes("Administrator and Director of Nursing"),
      text,
    );
    const ev = db.rows("case_events").map((r) => r.body);
    assert(
      ev.includes("Administrator and Director of Nursing paged (allegation)"),
    );
  } finally {
    p.restore();
  }
});
