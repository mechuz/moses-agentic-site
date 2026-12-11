// Ratings 1-10 and "Was it taken care of?" (SPEC 3.3), the Google review invitation (SPEC 3.4), the rating-request
// sender and the service-recovery alert. Texts and parsing are the same as concierge.js (text_parity_test checks
// the strings). The database does the bookkeeping: open_rating_ask, record_rating (reopen / follow-up case),
// service_ratings.needs_alert; this module sends and words things.
//
// The invitation is offered once, to everyone who completes a rating, whatever the score or Yes/No, at the same
// moment and with the same words. It never depends on the score and never opens anything by itself.
import { audit } from "./audit.ts";
import { feedbackBlockReason } from "./care-rules.ts";
import { must } from "./db.ts";
import {
  consoleUrl,
  type Ctx,
  pushToMembers,
  recipientQuiet,
  sendEmailLogged,
  sendSmsLogged,
} from "./notify-core.ts";
import { isEs } from "./records.ts";
import type {
  CaseRow,
  Contact,
  Facility,
  ServiceRating,
  TurnChannel,
} from "./types.ts";
import { CONTACT_COLS, SERVICE_RATING_COLS } from "./types.ts";

/** Scores at or below this alert the administrator for service recovery (was 2 on the old 1-5 scale). */
export { LOW_RATING_MAX } from "./care-rules.ts";

// ---------------------------------------------------------------------------------------------- parsing
const NUM_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  uno: 1,
  una: 1,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
  siete: 7,
  ocho: 8,
  nueve: 9,
  diez: 10,
};
const YES_RX =
  "(?:yes(?: it was| it is| they did)?|yeah|yep|yup|y|it was|sure was|s[ií](?: se resolvi[oó]| lo resolvieron)?|claro(?: que s[ií])?)";
const NO_RX =
  "(?:no(?:,? it (?:wasn'?t|was not|isn'?t))?|nope|not yet|not really|nah|n|todav[ií]a no|a[uú]n no|no se resolvi[oó])";
const YN = new RegExp(`^(?:(${YES_RX})|(${NO_RX}))$`, "i");
const NUM =
  "(\\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)";
const SCORE_SRC =
  `(?:(?:i'?d (?:say|give (?:it|you|them)(?: an?)?)|le (?:doy|dar[ií]a)(?: un)?)\\s+)?${NUM}\\s*(?:(?:/|out of|of|de)\\s*(?:10|ten|diez))?\\s*(?:points?|puntos?|stars?|estrellas?)?`;
const YN_SRC = `(${YES_RX}|${NO_RX})`;
const SCORE_ONLY = new RegExp(`^${SCORE_SRC}$`, "i");
const SCORE_YN = new RegExp(`^${SCORE_SRC}[\\s,;/-]+${YN_SRC}$`, "i");
const YN_SCORE = new RegExp(`^${YN_SRC}[\\s,;/-]+${SCORE_SRC}$`, "i");
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
const clean = (t: string) =>
  fold(String(t ?? "")).toLowerCase().replace(/[‘’`]/g, "'").replace(
    /[!.¡¿?]+/g,
    " ",
  ).replace(/\s+/g, " ").trim();
const scoreOf = (w: string) => (/^\d+$/.test(w) ? Number(w) : NUM_WORDS[w]);

/** true / false / null when the whole message is a yes or a no. */
export function parseYesNo(text: string): boolean | null {
  // "no no no", "yes yes": the same answer said more than once.
  const x = clean(text).replace(/,/g, "").trim().replace(
    /^(no|nope|nah|yes|yeah|yep|si)(?:\s+\1)+$/,
    "$1",
  );
  const m = x.match(YN);
  return m ? !!m[1] : null;
}

export interface RatingAnswer {
  score: number | null;
  taken: boolean | null;
  outOfRange: boolean;
}
/** The rating answers in a whole message ("8", "yes", "9 yes", "8, no", "10/10 sí", "no, 3"), else null. */
export function parseRating(text: string): RatingAnswer | null {
  const x = clean(text);
  if (!x) return null;
  const yn = parseYesNo(x);
  if (yn != null) return { score: null, taken: yn, outOfRange: false };
  let n: number | undefined;
  let taken: boolean | null = null;
  let m: RegExpMatchArray | null;
  if ((m = x.match(SCORE_ONLY))) n = scoreOf(m[1]);
  else if ((m = x.match(SCORE_YN))) {
    n = scoreOf(m[1]);
    taken = parseYesNo(m[2]);
  } else if ((m = x.match(YN_SCORE))) {
    taken = parseYesNo(m[1]);
    n = scoreOf(m[2]);
  } else return null;
  if (!(n != null && n >= 1 && n <= 10)) {
    return { score: null, taken, outOfRange: true };
  }
  return { score: n, taken, outOfRange: false };
}

/**
 * The language of a goodbye: "es" for Spanish words only ("eso es todo", "ok gracias", "adiós"), "en" for English words
 * only, else null ("ok", "bye"). Same as closingLang() in concierge.js.
 */
const CLOSING_ES =
  /\b(gracias|eso es todo|nada m[aá]s|adi[oó]s|hasta luego|vale|bueno|perfecto)(?![\p{L}])/iu;
const CLOSING_EN =
  /\b(great|perfect|alright|all right|got it|thanks?|thank you|thx|ty|that'?s all|that is all|that'?s it|nothing else|goodbye|good bye|have a)\b/i;
export function closingLang(text: string): "es" | "en" | null {
  const e = CLOSING_ES.test(text);
  const n = CLOSING_EN.test(text);
  return e && !n ? "es" : n && !e ? "en" : null;
}

/** The whole message is a goodbye or a thank-you: the end of a session (a session ask may follow). */
export const CLOSING =
  /^\s*(?:(?:ok(?:ay)?|great|perfect|alright|all right|cool|got it|vale|bueno|perfecto)[\s,.!]*)?(?:(?:thanks?(?: you)?(?: so much| very much| a lot| again)?|thx|ty|that'?s all|that is all|that'?s it|nothing else|no(?:,)? (?:that'?s all|nothing else)|bye(?: bye)?|goodbye|good bye|have a (?:good|great|nice) (?:day|night|evening|one|weekend)|(?:muchas )?gracias|eso es todo|nada m[aá]s|adi[oó]s|hasta luego)[\s,.!]*)+$/i;

// ---------------------------------------------------------------------------------------------- texts (3.3, 3.4)
const shortName = (
  f: Pick<Facility, "name"> & { settings?: { short_name?: string } },
) => f.settings?.short_name || f.name;

export function ratingAsk(
  o: {
    kind: "case" | "session";
    lang: string;
    facility?: Pick<Facility, "name">;
    number?: number | string;
  },
): string {
  const es = isEs(o.lang);
  if (o.kind === "case") {
    const name = o.facility ? shortName(o.facility) : "Family Concierge";
    return es
      ? `${name}: su solicitud n.º ${o.number} está marcada como terminada. ¿Cómo calificaría esto, del 1 al 10? Responda con un número (10 es lo mejor).`
      : `${name}: your request #${o.number} is marked done. How would you rate this, 1 to 10? Reply with a number (10 is best).`;
  }
  return es
    ? "Antes de irse: ¿cómo calificaría esto, del 1 al 10? Responda con un número (10 es lo mejor)."
    : "Before you go: how would you rate this, 1 to 10? Reply with a number (10 is best).";
}
export const ratingText = {
  taken: (
    lang: string,
  ) => (isEs(lang)
    ? "Gracias. ¿Se resolvió? Responda SÍ o NO."
    : "Thank you. Was it taken care of? Reply YES or NO."),
  scoreAfter: (
    lang: string,
  ) => (isEs(lang)
    ? "Gracias. ¿Y cómo lo calificaría, del 1 al 10?"
    : "Thank you. And how would you rate this, 1 to 10?"),
  range: (
    lang: string,
  ) => (isEs(lang)
    ? "Por favor responda con un número del 1 al 10."
    : "Please reply with a number from 1 to 10."),
  voiceScore: (lang: string) =>
    isEs(lang)
      ? "Antes de colgar, ¿cómo calificaría esta llamada del 1 al 10? Diga o marque un número."
      : "Before you go, how would you rate this call from 1 to 10? Say or press a number.",
  voiceTaken: (
    lang: string,
  ) => (isEs(lang)
    ? "¿Se resolvió? Diga sí o no."
    : "Was it taken care of? Say yes or no."),
};

/** The acknowledgement once both answers are in. admin = the pack's administrator title in lower case. */
export function ratingAck(
  o: {
    score: number | null;
    taken: boolean | null;
    kind: "case" | "session";
    followUp?: boolean;
    admin: string;
    lang: string;
  },
): string {
  const es = isEs(o.lang);
  if (o.taken === false) {
    if (o.kind === "case" && !o.followUp) {
      return es
        ? "Lamento que no se haya resuelto. Reabrí su solicitud y avisé a la dirección; le llamarán."
        : `I'm sorry it wasn't taken care of. I've reopened your request and let the ${o.admin} know; they'll call you.`;
    }
    return es
      ? "Lamento que no se haya resuelto. Abrí una solicitud de seguimiento y avisé a la dirección; le llamarán."
      : `I'm sorry it wasn't taken care of. I've opened a follow-up request and let the ${o.admin} know; they'll call you.`;
  }
  if (o.score != null && o.score <= 6) {
    return es
      ? "Gracias por decírnoslo. Lamento que no haya sido mejor. Avisé a la dirección y le llamarán."
      : `Thank you for telling us. I'm sorry it wasn't better. I've let the ${o.admin} know, and they'll call you.`;
  }
  return es
    ? "Gracias, me alegra que se haya resuelto."
    : "Thank you — I'm glad it was taken care of.";
}

const PLACE_ID = /^[A-Za-z0-9_-]{10,}$/;
/** The building's Google review link: its own https review URL, else the Place ID form, else none (no one is invited). */
export function reviewUrl(
  settings:
    | { reputation?: { review_url?: string; place_id?: string } }
    | null
    | undefined,
): string | null {
  const r = settings?.reputation ?? {};
  const u = r.review_url;
  if (typeof u === "string" && /^https:\/\/\S+$/i.test(u.trim())) {
    return u.trim();
  }
  const p = r.place_id;
  if (typeof p === "string" && PLACE_ID.test(p)) {
    return "https://search.google.com/local/writereview?placeid=" +
      encodeURIComponent(p);
  }
  return null;
}

/** The invitation sentence (+ the SMS opt-out suffix), or null when the building has no review link. */
export function reviewInvite(
  f: Pick<Facility, "name" | "settings">,
  lang: string,
  channel: string,
): { text: string; url: string; button: string; dismiss: string } | null {
  const url = reviewUrl(f.settings);
  if (!url) return null;
  const es = isEs(lang);
  const text =
    (es
      ? `Si desea compartir su experiencia, puede dejar una reseña en Google de ${f.name}: ${url} (opcional).`
      : `If you'd like to share your experience, you can leave a Google review for ${f.name}: ${url} (optional).`) +
    (channel === "sms"
      ? (es
        ? " Responda STOP para no recibir más mensajes."
        : " Reply STOP to opt out.")
      : "");
  return {
    text,
    url,
    button: es ? "Dejar una reseña en Google" : "Leave a Google review",
    dismiss: es ? "No, gracias" : "No thanks",
  };
}

/** Staff alert (3.3): one per rating even when both conditions hold. */
export function ratingAlertText(o: {
  facility: string;
  caseNumber?: number | null;
  department?: string | null;
  score: number | null;
  taken: boolean | null;
  link: string;
}): string {
  const what = o.caseNumber != null
    ? `case #${o.caseNumber} (${o.department ?? "unassigned"})`
    : "a conversation";
  const rated = o.score != null
    ? ` was rated ${o.score}/10`
    : " was not given a score";
  const no = o.taken === false
    ? " and the family said it was NOT taken care of (reopened)"
    : "";
  return `${o.facility}: service recovery: ${what}${rated}${no}. Please call them today. ${o.link}`;
}

// ---------------------------------------------------------------------------------------------- the sender
export type AskResult = "sent" | "in_app" | "deferred" | "skipped" | "excluded";

/**
 * Ask the family to rate a resolved request (a grievance only once it is closed), once per resolution, by the
 * channel they use: SMS with consent and not opted out, else email (link to the family app), else in the family
 * app only (the ask row is what the app shows). Never for allegations, crisis, death / end of life, P1 or
 * staff-flagged cases (the database refuses those asks too). Quiet hours defer an SMS ask to the next sweep.
 */
export async function sendRatingAsk(
  ctx: Ctx,
  f: Facility,
  c: CaseRow & { closed_at?: string | null },
): Promise<AskResult> {
  if (!c.contact_id || !["resolved", "closed"].includes(c.status)) {
    return "skipped";
  }
  if (c.is_grievance && c.status !== "closed") return "skipped"; // F9: a grievance is asked when it is closed
  const blocked = feedbackBlockReason(c);
  if (blocked && !(blocked === "grievance" && c.status === "closed")) {
    return "excluded";
  }
  const since = c.is_grievance
    ? (c.closed_at ?? c.resolved_at)
    : (c.reopened_at && c.resolved_at && c.reopened_at > c.resolved_at
      ? c.reopened_at
      : c.resolved_at);
  let q = ctx.db.from("service_ratings").select("id").eq("case_id", c.id);
  if (since) q = q.gte("asked_at", since);
  const prior = must(await q.limit(1), "prior ask") as unknown[];
  if (prior.length) return "skipped";
  const contact = must(
    await ctx.db.from("contacts").select(CONTACT_COLS).eq("id", c.contact_id)
      .maybeSingle(),
    "ask contact",
  ) as Contact | null;
  if (!contact) return "skipped";
  const canSms = !!contact.phone && !!contact.consent_sms &&
    !contact.sms_opted_out_at;
  const canEmail = !!contact.email && !!contact.consent_email;
  if (canSms && recipientQuiet(f, contact)) return "deferred";
  const channel: TurnChannel | "email" = canSms
    ? "sms"
    : canEmail
    ? "email"
    : "app";
  const ask = await ctx.db.rpc("open_rating_ask", {
    p_facility: f.id,
    p_contact: contact.id,
    p_kind: "case",
    p_case: c.id,
    p_conversation: null,
    p_channel: channel,
  });
  if (ask.error) {
    ctx.log.warn("rating_ask_refused", { case_id: c.id, code: ask.error.code });
    return "excluded";
  }
  const ratingId = ask.data as string;
  // The ask is in the language of the conversation the request came from; the
  // contact's stored preference only when there is none.
  let lang = contact.language ?? "en";
  if (c.conversation_id) {
    const conv = await ctx.db.from("conversations").select("language").eq(
      "id",
      c.conversation_id,
    ).maybeSingle();
    const cl = (conv.data as { language?: unknown } | null)?.language;
    if (!conv.error && typeof cl === "string" && cl) lang = cl;
  }
  const text = ratingAsk({ kind: "case", lang, facility: f, number: c.number });
  const related = { entity: "service_ratings", id: ratingId };
  if (canSms) {
    await sendSmsLogged(ctx, {
      facility: f,
      to: contact.phone,
      body: text,
      contact,
      purpose: "rating_request",
      respectQuietHours: true,
      related,
    });
  } else if (canEmail) {
    await sendEmailLogged(ctx, {
      facility: f,
      to: contact.email,
      toName: contact.name,
      contact,
      purpose: "rating_request",
      related,
      subject: isEs(lang)
        ? `¿Cómo calificaría su solicitud n.º ${c.number}?`
        : `How would you rate request #${c.number}?`,
      text: `${text}\n\n${
        isEs(lang)
          ? "Responda en la app de la familia"
          : "Answer in the family app"
      }: ${consoleUrl(f, "family")}`,
    });
  }
  await audit(ctx.db, ctx.actor, {
    org_id: f.org_id,
    facility_id: f.id,
    action: "rating_requested",
    entity: "service_ratings",
    entity_id: ratingId,
    detail: { case_id: c.id, channel },
  }, ctx.log);
  return canSms || canEmail ? "sent" : "in_app";
}

/** The open (unanswered) ask for this contact, newest first, asked within the last 7 days. */
export async function openAsk(
  ctx: Ctx,
  contactId: string,
): Promise<ServiceRating | null> {
  const since = new Date(Date.now() - 7 * 86400000).toISOString();
  const r = must(
    await ctx.db.from("service_ratings").select(SERVICE_RATING_COLS).eq(
      "contact_id",
      contactId,
    ).is("answered_at", null).gte("asked_at", since)
      .order("asked_at", { ascending: false }).limit(1),
    "open ask",
  ) as ServiceRating[];
  return r[0] ?? null;
}

/**
 * A message that answers an open ask ("9", "yes", "8, no"). Runs after the carrier keywords and the safety check,
 * before the model. Returns the reply (ack + the invitation once complete), or null when the message is not a
 * rating answer (the conversation goes on as usual).
 */
export async function handleRatingReply(
  ctx: Ctx,
  f: Facility,
  o: {
    contactId: string | null;
    text: string;
    lang: string;
    channel: string;
    admin: string;
  },
): Promise<string | null> {
  if (!o.contactId) return null;
  const ans = parseRating(o.text);
  if (!ans) return null;
  const ask = await openAsk(ctx, o.contactId);
  if (!ask) return null;
  if (ans.outOfRange) return ratingText.range(o.lang);
  const res = await ctx.db.rpc("record_rating", {
    p_rating: ask.id,
    p_score: ans.score,
    p_taken: ans.taken,
  });
  if (res.error) {
    ctx.log.warn("record_rating_failed", {
      rating_id: ask.id,
      code: res.error.code,
    });
    return null;
  }
  const out = (res.data ?? {}) as {
    complete?: boolean;
    needs_alert?: boolean;
    reopened_case_id?: string | null;
  };
  if (!out.complete) {
    const score = ans.score ?? ask.score;
    return score == null
      ? ratingText.scoreAfter(o.lang)
      : ratingText.taken(o.lang);
  }
  const score = ans.score ?? ask.score;
  const taken = ans.taken ?? ask.taken_care_of;
  const followUp = ask.kind === "case" && !!out.reopened_case_id &&
    out.reopened_case_id !== ask.case_id;
  let reply = ratingAck({
    score,
    taken,
    kind: ask.kind,
    followUp,
    admin: o.admin,
    lang: o.lang,
  });
  const invite = reviewInvite(f, o.lang, o.channel);
  if (invite) {
    reply += " " + invite.text;
    await ctx.db.from("service_ratings").update({
      review_invited_at: new Date().toISOString(),
    }).eq("id", ask.id).is("review_invited_at", null);
  } else {
    await audit(ctx.db, ctx.actor, {
      org_id: f.org_id,
      facility_id: f.id,
      action: "review_invite_skipped",
      entity: "service_ratings",
      entity_id: ask.id,
      detail: { reason: "No review link configured" },
    }, ctx.log);
  }
  if (out.needs_alert) {
    const fresh = must(
      await ctx.db.from("service_ratings").select(SERVICE_RATING_COLS).eq(
        "id",
        ask.id,
      ).maybeSingle(),
      "rating row",
    ) as ServiceRating | null;
    if (fresh) await ratingFollowUp(ctx, f, fresh);
  }
  return reply;
}

/**
 * Service-recovery alert for one rating (score <= LOW_RATING_MAX or "No"): SMS + email to the administrator and a
 * push to the owner / admin / director roles, once (claims alerted_at first).
 */
export async function ratingFollowUp(
  ctx: Ctx,
  f: Facility,
  r: ServiceRating,
): Promise<"alerted" | "skipped"> {
  if (!r.needs_alert || r.alerted_at) return "skipped";
  const claimed = must(
    await ctx.db.from("service_ratings").update({
      alerted_at: new Date().toISOString(),
    }).eq("id", r.id).is("alerted_at", null).select("id"),
    "claim rating alert",
  ) as unknown[];
  if (!claimed.length) return "skipped";
  let caseNumber: number | null = null;
  let department: string | null = r.department;
  const caseId = r.reopened_case_id ?? r.case_id;
  if (r.case_id) {
    const c = must(
      await ctx.db.from("cases").select("number, department").eq(
        "id",
        r.case_id,
      ).maybeSingle(),
      "rated case",
    ) as
      | { number: number; department: string }
      | null;
    caseNumber = c?.number ?? null;
    department = c?.department ?? department;
  }
  const link = consoleUrl(f, caseId ? `cases/${caseId}` : "ratings");
  const text = ratingAlertText({
    facility: f.name,
    caseNumber,
    department,
    score: r.score,
    taken: r.taken_care_of,
    link,
  });
  const admin = f.settings.oncall?.administrator;
  const related = { entity: "service_ratings", id: r.id };
  await Promise.allSettled([
    admin?.phone
      ? sendSmsLogged(ctx, {
        facility: f,
        to: admin.phone,
        body: text,
        purpose: "rating_alert",
        related,
      })
      : Promise.resolve("failed"),
    admin?.email
      ? sendEmailLogged(ctx, {
        facility: f,
        to: admin.email,
        toName: admin.name,
        subject: `Service recovery: ${
          caseNumber != null ? `case #${caseNumber}` : "a conversation"
        }${r.score != null ? ` rated ${r.score}/10` : ""}`,
        text,
        purpose: "rating_alert",
        related,
      })
      : Promise.resolve("failed"),
    pushToMembers(
      ctx,
      f,
      (m) => m.role === "owner" || m.role === "admin" || m.role === "director",
      "new_cases",
      {
        title: "Service recovery",
        body: text.replace(/ https?:\S+$/, ""),
        data: { kind: "rating_alert", rating_id: r.id },
      },
      "rating_alert",
      related,
    ),
  ]);
  await audit(ctx.db, ctx.actor, {
    org_id: f.org_id,
    facility_id: f.id,
    action: "rating_alert",
    entity: "service_ratings",
    entity_id: r.id,
    detail: {
      score: r.score,
      taken_care_of: r.taken_care_of,
      reason: r.score != null && r.score <= 6 && r.taken_care_of === false
        ? "low_rating_not_taken_care_of"
        : r.taken_care_of === false
        ? "not_taken_care_of"
        : "low_rating",
    },
  }, ctx.log);
  return "alerted";
}
