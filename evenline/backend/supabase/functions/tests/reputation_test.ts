// Ratings 1-10 end to end (in-memory database, mocked Twilio / Brevo; SPEC 3.3, 3.4): the rating ask, the
// answers, the review invitation and the service-recovery alert; and the allegation page.
//   - allegations, P1, crisis, self-harm, death / end of life and flagged cases are never asked;
//   - a grievance is asked only once it is CLOSED (F9); every other case once per resolution;
//   - SMS with consent, else email, else in the family app;
//   - the invitation is offered to everyone who completes a rating, with the same words whatever the score;
//   - a rating <= 6 or "No" alerts the administrator once (alerted_at), and nothing is ever sent to Google;
//   - an allegation pages the administrator and the clinical lead, never the Business Office.
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { type Ctx, pageAllegation } from "../_shared/notify-core.ts";
import {
  handleRatingReply,
  LOW_RATING_MAX,
  ratingAsk,
  ratingFollowUp,
  sendRatingAsk,
} from "../_shared/ratings.ts";
import type {
  CarePack,
  CaseRow,
  Facility,
  Priority,
  ServiceRating,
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
const REVIEW_URL = "https://g.page/r/harbor-pines-example/review";

function facility(
  care_type: Facility["care_type"],
  reputation: Record<string, unknown> = { review_url: REVIEW_URL },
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
    status?: "resolved" | "closed";
    sensitive?: boolean;
    sensitive_reason?: string;
  },
): CaseRow {
  n++;
  const at = new Date(Date.now() - 60_000).toISOString();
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
    status: o.status ?? "resolved",
    assignee_id: null,
    sla_due_at: at,
    resolved_at: at,
    closed_at: o.status === "closed" ? at : null,
    is_grievance: o.is_grievance ?? false,
    sensitive: o.sensitive ?? false,
    sensitive_reason: o.sensitive_reason ?? null,
    satisfaction: null,
    source: "ai",
    escalation_level: 0,
    last_escalated_at: null,
    sla_breached_at: null,
    review_requested_at: null,
    recovery_alerted_at: null,
    created_at: at,
  };
}

/** In-memory open_rating_ask / record_rating with the 0010 rules that matter here. */
function setup(
  f: Facility,
  c?: CaseRow,
  contact: Record<string, unknown> = {},
) {
  const db = new FakeDb({
    cases: c ? [{ ...c, reputation_processed_at: null }] : [],
    contacts: [{ ...CONTACT, facility_id: f.id, ...contact }],
    members: [],
    device_tokens: [],
  });
  db.rpcs.open_rating_ask = (a, d) => {
    const row = {
      id: `rating-${d.rows("service_ratings").length + 1}`,
      org_id: f.org_id,
      facility_id: a.p_facility,
      contact_id: a.p_contact,
      conversation_id: a.p_conversation ?? null,
      case_id: a.p_case ?? null,
      kind: a.p_kind,
      channel: a.p_channel,
      score: null,
      taken_care_of: null,
      department: "Nursing",
      asked_at: new Date().toISOString(),
      answered_at: null,
      needs_alert: false,
      alerted_at: null,
      reopened_case_id: null,
      review_invited_at: null,
    };
    d.rows("service_ratings").push(row);
    return row.id;
  };
  db.rpcs.record_rating = (a, d) => {
    const r = d.rows("service_ratings").find((x) => x.id === a.p_rating)!;
    if (a.p_score != null) r.score = a.p_score;
    if (a.p_taken != null) r.taken_care_of = a.p_taken;
    const complete = r.score != null && r.taken_care_of != null;
    if (complete) {
      r.answered_at = new Date().toISOString();
      r.needs_alert = (r.score as number) <= LOW_RATING_MAX ||
        r.taken_care_of === false;
      if (r.taken_care_of === false && r.case_id) {
        r.reopened_case_id = r.case_id;
      }
    }
    return {
      complete,
      needs_alert: complete && r.needs_alert,
      reopened_case_id: r.reopened_case_id,
      invite_url: null,
    };
  };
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
  ["allegation (closed)", "alf", {
    category: "abuse_allegation",
    priority: "P1",
    is_grievance: true,
    status: "closed",
  }],
  ["P1", "snf", { category: "fall", priority: "P1" }],
  ["crisis", "mc", { category: "behavioral_crisis", priority: "P2" }],
  ["self-harm", "home", { category: "self_harm", priority: "P1" }],
  ["hospice possible death at home", "hospice", {
    category: "death_notification",
    priority: "P1",
  }],
  ["P1 lowered to P2 (sticky)", "snf", {
    category: "fall",
    priority: "P2",
    sensitive: true,
    sensitive_reason: "p1",
  }],
  ["flagged sensitive", "ccrc", {
    category: "dining",
    priority: "P3",
    sensitive: true,
    sensitive_reason: "flagged",
  }],
];

for (const [label, type, o] of EXCLUDED) {
  Deno.test(`ratings: ${label} is never asked`, async () => {
    const f = facility(type);
    const c = caseRow(f, o);
    const { db, ctx } = setup(f, c);
    const p = mockProviders();
    try {
      assertEquals(await sendRatingAsk(ctx, f, c), "excluded");
      assertEquals(familyText(db), [], "nothing to the family");
      assertEquals(db.rpcCalls, [], "no ask opened");
      assertEquals(p.calls.length, 0, "no provider request");
    } finally {
      p.restore();
    }
  });
}

Deno.test("ratings: a grievance is asked only once it is closed (F9)", async () => {
  const f = facility("snf");
  const open = caseRow(f, {
    category: "complaint",
    priority: "P2",
    is_grievance: true,
  });
  const a = setup(f, open);
  const p = mockProviders();
  try {
    assertEquals(await sendRatingAsk(a.ctx, f, open), "skipped");
    assertEquals(familyText(a.db), []);
    const closed = caseRow(f, {
      category: "complaint",
      priority: "P2",
      is_grievance: true,
      status: "closed",
    });
    const b = setup(f, closed);
    assertEquals(await sendRatingAsk(b.ctx, f, closed), "sent");
    assertEquals(outbound(b.db, "rating_request").length, 1);
  } finally {
    p.restore();
  }
});

Deno.test("ratings: the case ask is in the language of the request's conversation, not the contact's stored preference", async () => {
  const f = facility("alf");
  for (const [convLang, contactLang, es] of [["en", "es", false], ["es", "en", true]] as const) {
    const c = { ...caseRow(f, { category: "maintenance", priority: "P4" }), conversation_id: `conv-${convLang}` };
    const { db, ctx } = setup(f, c, { language: contactLang });
    db.rows("conversations").push({ id: `conv-${convLang}`, facility_id: f.id, language: convLang });
    const p = mockProviders();
    try {
      assertEquals(await sendRatingAsk(ctx, f, c), "sent");
      const body = String(outbound(db, "rating_request")[0].body);
      assertEquals(body, ratingAsk({ kind: "case", lang: convLang, facility: f, number: c.number }));
      assertEquals(/su solicitud n\.º/.test(body), es);
    } finally {
      p.restore();
    }
  }
  // No conversation: the contact's preference.
  const c2 = caseRow(f, { category: "maintenance", priority: "P4" });
  const b = setup(f, c2, { language: "es" });
  const p2 = mockProviders();
  try {
    assertEquals(await sendRatingAsk(b.ctx, f, c2), "sent");
    assertStringIncludes(String(outbound(b.db, "rating_request")[0].body), "su solicitud n.º");
  } finally {
    p2.restore();
  }
});

Deno.test("ratings: a resolved case gets one SMS ask with the 3.3 words, once per resolution", async () => {
  const f = facility("snf");
  const c = caseRow(f, { category: "laundry", priority: "P3" });
  const { db, ctx } = setup(f, c);
  const p = mockProviders();
  try {
    assertEquals(await sendRatingAsk(ctx, f, c), "sent");
    const ask = outbound(db, "rating_request");
    assertEquals(ask.length, 1);
    assertEquals(ask[0].to_address, CONTACT.phone);
    assertEquals(
      ask[0].body,
      ratingAsk({ kind: "case", lang: "en", facility: f, number: c.number }),
    );
    assertStringIncludes(
      String(ask[0].body),
      `your request #${c.number} is marked done. How would you rate this, 1 to 10? Reply with a number (10 is best).`,
    );
    assertEquals(ask[0].related_entity, "service_ratings");
    assertEquals(db.rpcCalls[0].name, "open_rating_ask");
    assertEquals(db.rpcCalls[0].args.p_kind, "case");
    assertEquals(db.rpcCalls[0].args.p_channel, "sms");
    assertEquals(db.rows("audit_log").map((x) => x.action), [
      "rating_requested",
    ]);
    assert(
      !/google|review/i.test(String(ask[0].body)),
      "the ask never mentions reviews",
    );
    // the next sweep: already asked for this resolution
    assertEquals(await sendRatingAsk(ctx, f, c), "skipped");
    assertEquals(outbound(db, "rating_request").length, 1);
    // reopened and resolved again later: a new resolution gets a new ask
    const later = new Date(Date.now() + 60_000).toISOString();
    assertEquals(
      await sendRatingAsk(ctx, f, {
        ...c,
        reopened_at: later,
        resolved_at: later,
      }),
      "sent",
    );
    assertEquals(outbound(db, "rating_request").length, 2);
  } finally {
    p.restore();
  }
});

Deno.test("ratings: Spanish contact gets the Spanish ask", async () => {
  const f = facility("alf");
  const c = caseRow(f, { category: "maintenance", priority: "P4" });
  const { db, ctx } = setup(f, c, { language: "es" });
  const p = mockProviders();
  try {
    assertEquals(await sendRatingAsk(ctx, f, c), "sent");
    assertStringIncludes(
      String(outbound(db, "rating_request")[0].body),
      "está marcada como terminada. ¿Cómo calificaría esto, del 1 al 10?",
    );
  } finally {
    p.restore();
  }
});

Deno.test("ratings: no texting consent -> email with the family-app link; neither -> in the app only", async () => {
  const f = facility("snf");
  const c = caseRow(f, { category: "dining", priority: "P3" });
  const a = setup(f, c, { consent_sms: false });
  const p = mockProviders();
  try {
    assertEquals(await sendRatingAsk(a.ctx, f, c), "sent");
    const mail = outbound(a.db, "rating_request");
    assertEquals(mail.map((r) => r.channel), ["email"]);
    assertEquals(mail[0].to_address, CONTACT.email);
    assertEquals(a.db.rpcCalls[0].args.p_channel, "email");
    const c2 = caseRow(f, { category: "dining", priority: "P3" });
    const b = setup(f, c2, { consent_sms: false, consent_email: false });
    assertEquals(await sendRatingAsk(b.ctx, f, c2), "in_app");
    assertEquals(outbound(b.db, "rating_request"), []);
    assertEquals(b.db.rpcCalls[0].args.p_channel, "app");
    assertEquals(
      b.db.rows("service_ratings").length,
      1,
      "the app shows the open ask",
    );
  } finally {
    p.restore();
  }
});

Deno.test("ratings: '9 yes' completes the rating and offers the review link to everyone (no alert)", async () => {
  const f = facility("snf");
  const c = caseRow(f, { category: "laundry", priority: "P3" });
  const { db, ctx } = setup(f, c);
  const p = mockProviders();
  try {
    await sendRatingAsk(ctx, f, c);
    const reply = await handleRatingReply(ctx, f, {
      contactId: CONTACT.id,
      text: "9 yes",
      lang: "en",
      channel: "sms",
      admin: "administrator",
    });
    assertEquals(
      reply,
      `Thank you — I'm glad it was taken care of. If you'd like to share your experience, you can leave a Google review for ${f.name}: ${REVIEW_URL} (optional). Reply STOP to opt out.`,
    );
    const r = db.rows("service_ratings")[0];
    assertEquals([r.score, r.taken_care_of, r.needs_alert], [9, true, false]);
    assert(r.review_invited_at, "invitation recorded");
    assertEquals(outbound(db, "rating_alert"), []);
    assert(
      !p.calls.some((x) => /google/i.test(x.url)),
      "nothing is ever sent to Google",
    );
  } finally {
    p.restore();
  }
});

Deno.test("ratings: '3' then 'no' -> the same invitation, the reopen wording and one administrator alert", async () => {
  const f = facility("snf");
  const c = caseRow(f, { category: "dining", priority: "P3" });
  const { db, ctx } = setup(f, c);
  const p = mockProviders();
  try {
    await sendRatingAsk(ctx, f, c);
    const first = await handleRatingReply(ctx, f, {
      contactId: CONTACT.id,
      text: "3",
      lang: "en",
      channel: "sms",
      admin: "administrator",
    });
    assertEquals(first, "Thank you. Was it taken care of? Reply YES or NO.");
    const second = await handleRatingReply(ctx, f, {
      contactId: CONTACT.id,
      text: "no",
      lang: "en",
      channel: "sms",
      admin: "administrator",
    });
    assertStringIncludes(
      String(second),
      "I'm sorry it wasn't taken care of. I've reopened your request and let the administrator know; they'll call you.",
    );
    assertStringIncludes(
      String(second),
      `leave a Google review for ${f.name}: ${REVIEW_URL} (optional)`,
    );
    const alerts = outbound(db, "rating_alert");
    assertEquals(alerts.map((r) => r.to_address).sort(), [
      "+14235550112",
      "administrator@example.com",
    ]);
    assertStringIncludes(
      String(alerts[0].body),
      `case #${c.number} (Nursing) was rated 3/10 and the family said it was NOT taken care of (reopened)`,
    );
    const r = db.rows("service_ratings")[0];
    assert(r.alerted_at, "alert claimed");
    // the sweeper's catch-up finds nothing more to send
    assertEquals(
      await ratingFollowUp(ctx, f, r as unknown as ServiceRating),
      "skipped",
    );
    assertEquals(outbound(db, "rating_alert").length, 2);
  } finally {
    p.restore();
  }
});

Deno.test("ratings: out-of-range, non-answers and no open ask", async () => {
  const f = facility("snf");
  const c = caseRow(f, { category: "dining", priority: "P3" });
  const { ctx } = setup(f, c);
  const p = mockProviders();
  try {
    assertEquals(
      await handleRatingReply(ctx, f, {
        contactId: CONTACT.id,
        text: "9",
        lang: "en",
        channel: "sms",
        admin: "administrator",
      }),
      null,
      "no ask open yet",
    );
    await sendRatingAsk(ctx, f, c);
    assertEquals(
      await handleRatingReply(ctx, f, {
        contactId: CONTACT.id,
        text: "15",
        lang: "en",
        channel: "sms",
        admin: "administrator",
      }),
      "Please reply with a number from 1 to 10.",
    );
    assertEquals(
      await handleRatingReply(ctx, f, {
        contactId: CONTACT.id,
        text: "what time is lunch",
        lang: "en",
        channel: "sms",
        admin: "administrator",
      }),
      null,
    );
    assertEquals(
      await handleRatingReply(ctx, f, {
        contactId: null,
        text: "9",
        lang: "en",
        channel: "sms",
        admin: "administrator",
      }),
      null,
    );
  } finally {
    p.restore();
  }
});

Deno.test("ratings: no review link configured -> no invitation, an audit note, the alert still goes", async () => {
  const f = facility("snf", {});
  const c = caseRow(f, { category: "dining", priority: "P3" });
  const { db, ctx } = setup(f, c);
  const p = mockProviders();
  try {
    await sendRatingAsk(ctx, f, c);
    const reply = await handleRatingReply(ctx, f, {
      contactId: CONTACT.id,
      text: "5, yes",
      lang: "en",
      channel: "chat",
      admin: "administrator",
    });
    assertEquals(
      reply,
      "Thank you for telling us. I'm sorry it wasn't better. I've let the administrator know, and they'll call you.",
    );
    assert(
      db.rows("audit_log").some((x) =>
        x.action === "review_invite_skipped" &&
        (x.detail as { reason: string }).reason === "No review link configured"
      ),
    );
    assertEquals(outbound(db, "rating_alert").length, 2);
  } finally {
    p.restore();
  }
});

Deno.test("ratings: a rating of 7 with yes does not alert; LOW_RATING_MAX is 6", async () => {
  assertEquals(LOW_RATING_MAX, 6);
  const f = facility("snf");
  const c = caseRow(f, { category: "dining", priority: "P3" });
  const { db, ctx } = setup(f, c);
  const p = mockProviders();
  try {
    await sendRatingAsk(ctx, f, c);
    await handleRatingReply(ctx, f, {
      contactId: CONTACT.id,
      text: "yes 7",
      lang: "en",
      channel: "sms",
      admin: "administrator",
    });
    assertEquals(outbound(db, "rating_alert"), []);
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
