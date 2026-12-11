// Public replies to Google reviews (SPEC 6.4.9): the drafts never confirm anyone is a resident or a family member,
// and checkReplySafe blocks names, relationships, care details, rooms, dates and other phone numbers / emails.
import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  checkReplySafe,
  draftReply,
  MAX_REPLY_BYTES,
  replyBytes,
} from "../_shared/review-reply.ts";

const F = { name: "Riverbend Gardens", phone: "+14235550100" };
const NAMES = ["Margaret Holloway", "Dana Example", "Lee"];
const check = (t: string) =>
  checkReplySafe(t, {
    names: NAMES,
    phone: F.phone,
    email: "info@example.com",
    facility: F.name,
  });

Deno.test("drafts: careful invitation for 1-3 stars, short thanks for 4-5, in the review's language; all pass the checks", () => {
  const low = draftReply({ rating: 2 }, F, "executive director");
  assertEquals(
    low,
    "Thank you for sharing this. We take every concern seriously and would like to talk with you directly. Please call our executive director at +14235550100. — Riverbend Gardens",
  );
  const lowEs = draftReply({ rating: 1, lang: "es" }, F);
  assertEquals(
    lowEs,
    "Gracias por compartir esto. Tomamos en serio cada inquietud y nos gustaría hablar con usted directamente. Por favor llame a nuestra dirección al +14235550100. — Riverbend Gardens",
  );
  const high = draftReply({ rating: 5 }, F);
  assertEquals(
    high,
    "Thank you for taking the time to write this. We'll share your kind words with our team. — Riverbend Gardens",
  );
  const highEs = draftReply({ rating: 4, lang: "es" }, F);
  for (const d of [low, lowEs, high, highEs, draftReply({ rating: 3 }, F)]) {
    assertEquals(check(d), { ok: true, problems: [] }, d);
  }
});

Deno.test("checkReplySafe: each kind of disclosure is caught", () => {
  const cases: [string, string][] = [
    [
      "We hope Margaret Holloway is settling in.",
      'Mentions a name ("Margaret Holloway").',
    ],
    ["Mrs. Holloway is doing well.", 'Mentions a name ("Holloway").'],
    [
      "We're glad your mother enjoyed the music.",
      'Confirms a relationship ("your mother").',
    ],
    [
      "Nos alegra que su mamá esté contenta.",
      'Confirms a relationship ("su mamá").',
    ],
    [
      "We reviewed her medication schedule.",
      'Mentions a care detail ("medication").',
    ],
    ["We are sorry about the fall.", 'Mentions a care detail ("the fall").'],
    [
      "Room 12 has been repainted.",
      'Mentions a room or unit number ("Room 12").',
    ],
    [
      "Lamentamos lo de la habitación 4B.",
      'Mentions a room or unit number ("habitación 4B").',
    ],
    ["We looked into what happened on 12/3.", 'Mentions a date ("12/3").'],
    ["We looked into what happened on Dec 3.", 'Mentions a date ("Dec 3").'],
    [
      "Call our partner line at (423) 555-0199.",
      `Includes a phone number that isn't the building's ("(423) 555-0199").`,
    ],
    [
      "Call us on +44 20 555 0150.",
      `Includes a phone number that isn't the building's ("+44 20 555 0150").`,
    ],
    [
      "Write to dana@example.com.",
      `Includes an email address that isn't the building's ("dana@example.com").`,
    ],
  ];
  for (const [text, problem] of cases) {
    const r = check(text);
    assert(!r.ok, text);
    assert(
      r.problems.includes(problem),
      `${text}\n${JSON.stringify(r.problems)}`,
    );
  }
});

Deno.test("checkReplySafe: the building's own phone and email, short first names and ordinary words pass", () => {
  for (
    const t of [
      "Please call our administrator at (423) 555-0100.",
      "Please call us at +1 423 555 0100 or write to info@example.com.",
      "Thank you, we'll let the team know. — Riverbend Gardens",
      "Our team will follow up.", // "Lee" is short: only a full-name match counts, never a bare 3-letter word
    ]
  ) assertEquals(check(t), { ok: true, problems: [] }, t);
  // a contact whose last name is a word of the building's name is not flagged in the signature
  assertEquals(
    checkReplySafe("Thank you. — Riverbend Gardens", {
      names: ["Pat Gardens"],
      facility: "Riverbend Gardens",
    }).ok,
    true,
  );
  assertEquals(
    checkReplySafe("Pat Gardens, thank you. — Riverbend Gardens", {
      names: ["Pat Gardens"],
      facility: "Riverbend Gardens",
    }).ok,
    false,
  );
  // several problems are all listed (one per kind)
  const many = check(
    "Your mother Margaret Holloway in room 12 missed her medication on 12/3; call +44 20 555 0150.",
  );
  assertEquals(many.problems.length, 7); // "her medication" is also someone cared for here
});

Deno.test("checkReplySafe: first names, condolences, clinical words and someone cared for here are caught", () => {
  const o = {
    names: [
      "Eleanor Whitfield",
      "Harold Brooks",
      "Grace Lee",
      "Rosa Díaz",
      "Will Turner",
    ],
    phone: F.phone,
    email: "info@example.com",
    facility: F.name,
  };
  for (
    const [text, problem] of [
      ["Eleanor is doing well now.", 'Mentions a name ("Eleanor").'],
      ["We hope Harold feels better.", 'Mentions a name ("Harold").'],
      ["We thank Grace for her kind words.", 'Mentions a name ("Grace").'],
      ["Grace is doing well.", 'Mentions a name ("Grace").'],
      ["Rosa está feliz.", 'Mentions a name ("Rosa").'],
      [
        "We're sorry for your loss and our condolences to your family.",
        'Implies a death or a loss ("sorry for your loss").',
      ],
      [
        "Thanks — we know about the bedsore and are treating it.",
        'Mentions a care detail ("bedsore").',
      ],
      [
        "Thank you. We have spoken with the nurse caring for her.",
        'Confirms someone was cared for here ("spoken with the nurse").',
      ],
      [
        "We hope your stay was pleasant.",
        'Confirms someone was cared for here ("your stay").',
      ],
      ["Lamentamos su pérdida.", 'Implies a death or a loss ("su pérdida").'],
    ] as [string, string][]
  ) {
    const r = checkReplySafe(text, o);
    assert(
      r.problems.includes(problem),
      `${text}\n${JSON.stringify(r.problems)}`,
    );
  }
  for (
    const t of [
      "Grace and dignity guide everything we do.",
      "Everyone deserves to be treated with respect.",
      "Our nurses work hard every day.",
      "Thank you, will do!",
      "Will do. Thanks! — Riverbend Gardens",
      draftReply({ rating: 2 }, F),
      draftReply({ rating: 5, lang: "es" }, F),
      "We're sorry to hear about your experience. Please call our director so we can learn more.",
      "It has been a difficult time for many families this winter, and we appreciate your patience.",
      "Our memory care team welcomes your questions at any time.",
      "Thank you! It was a pleasure to meet you at the open house.",
      "Agradecemos su confianza y sus comentarios.",
    ]
  ) assertEquals(checkReplySafe(t, o), { ok: true, problems: [] }, t);
});

Deno.test("checkReplySafe: conditions and treatments are caught; a hospice's own name and a therapy gym pass", () => {
  const o = {
    names: ["Dorothy Castellano"],
    phone: "(901) 555-0142",
    email: "info@example.com",
    facility: "Northbrook Hospice",
  };
  for (
    const t of [
      "We're glad the new diabetic diet is working for her.",
      "We are sorry for the delay in his dialysis transport.",
      "We'll make sure her insulin is on time.",
      "We're glad he is recovering from the stroke.",
      "Lamentamos el retraso de su diálisis.",
    ]
  ) assert(checkReplySafe(t, o).problems.length > 0, t);
  for (
    const t of [
      "Thank you for choosing Northbrook Hospice. Please call us at (901) 555-0142 so we can talk.",
      "Our therapy gym is open to visitors on weekdays.",
    ]
  ) assertEquals(checkReplySafe(t, o).problems, [], t);
});

Deno.test("checkReplySafe: residency, a death or a health detail said without a name is caught", () => {
  const o = {
    names: ["Eleanor Whitfield"],
    phone: F.phone,
    email: "info@example.com",
    facility: F.name,
  };
  for (
    const [text, kind] of [
      [
        "Our thoughts are with you and your family during this difficult time.",
        "Implies a death or a loss",
      ],
      [
        "We miss her dearly and are grateful for the time we had.",
        "Implies a death or a loss",
      ],
      [
        "We were honored to be with her at the end.",
        "Implies a death or a loss",
      ],
      ["So sorry to hear she passed.", "Implies a death or a loss"],
      [
        "We have addressed the skin breakdown you mentioned.",
        "Mentions a care detail",
      ],
      [
        "Our nursing team on her floor has been retrained.",
        "Confirms someone was cared for here",
      ],
      [
        "We're sorry the staff did not answer her call light.",
        "Confirms someone was cared for here",
      ],
      [
        "We're glad she is settling in well in memory care.",
        "Confirms someone was cared for here",
      ],
      [
        "The nurses who care for her were glad to hear this.",
        "Confirms someone was cared for here",
      ],
      [
        "Our staff looking after her has been told.",
        "Confirms someone was cared for here",
      ],
      [
        "We are glad she is doing better after her hospital stay.",
        "Mentions a care detail",
      ],
      [
        "We will look into what happened with her meals.",
        "Confirms someone was cared for here",
      ],
      ["She was a joy to have with us.", "Confirms someone was cared for here"],
      [
        "Our team will reach out to discuss her physical therapy schedule.",
        "Confirms someone was cared for here",
      ],
      [
        "La enfermera que la atiende ya fue informada.",
        "Confirms someone was cared for here",
      ],
      [
        "Nuestros pensamientos están con usted y su familia.",
        "Implies a death or a loss",
      ],
    ] as [string, string][]
  ) {
    const r = checkReplySafe(text, o);
    assert(
      !r.ok && r.problems.some((x) => x.startsWith(kind)),
      `${text}\n${JSON.stringify(r.problems)}`,
    );
  }
});

Deno.test("reply length: Google's 4096-byte limit counts UTF-8 bytes", () => {
  assertEquals(MAX_REPLY_BYTES, 4096);
  assertEquals(replyBytes("é"), 2);
  assertEquals(replyBytes("a".repeat(4096)), 4096);
});

/** Shared with N7.2 in evenline/tests/safety-parity.mjs (concierge.js replySafety). */
const CASES = JSON.parse(
  Deno.readTextFileSync(
    new URL("../../../../tests/reply-safety-cases.json", import.meta.url),
  ),
) as { pass: string[]; block: string[] };
const OWN = {
  phone: "+19015550100",
  email: "info@example.com",
  facility: "Northbrook Hospice",
};

Deno.test("checkReplySafe: a building's own services and events pass (dementia care, diabetic-friendly menus, blood pressure checks, the fall festival, proceso de ingreso)", () => {
  for (const t of CASES.pass) {
    const r = checkReplySafe(t, OWN);
    assert(r.ok, `${t}: ${JSON.stringify(r.problems)}`);
  }
});

Deno.test("checkReplySafe: a condition, a transfer to hospice, a room or when someone came, said about someone, is caught (and su azúcar)", () => {
  for (const t of CASES.block) {
    const r = checkReplySafe(t, OWN);
    assert(!r.ok, t);
  }
  assertEquals(
    checkReplySafe("Gracias, su azúcar está mejor.", OWN).problems,
    ['Mentions a care detail ("azúcar").'],
  );
  assertEquals(
    checkReplySafe("She seems happier since starting with us in April.", OWN)
      .problems,
    ['Mentions a date ("in April").'],
  );
  assertEquals(
    checkReplySafe("The resident in 214 now has a new call pendant.", OWN)
      .problems,
    ['Mentions a room or unit number ("resident in 214").'],
  );
});
