// The Family Concierge brain: one caller turn in, one reply out.
//
// Channels: voice and SMS (Twilio, line-inbound), website chat (anonymous prospects) and the family app
// (signed-in family members), both through line-chat. Every channel runs this same turn.
//
// Order of operations (SPEC §5 rules are enforced in code, not only in the prompt):
//   1. passcode: whenever an unverified caller with a passcode on file gives one (asked or volunteered),
//      it is verified and the digits are redacted before anything is stored or sent to the model
//   2. persist the inbound message (idempotent on the Twilio id / chat message id)
//   3. deterministic detectors BEFORE the model: emergencies (incl. self-harm, threats, hospice deaths and
//      symptom crises, then the one-danger-word floor) -> P1 case + pages; abuse/neglect allegations -> P1
//      grievance + administrator page
//   4. "human"/"operator" -> hand-off; 5. staff took over a text/chat/app thread -> stay silent. These paths (and
//      a passcode reply, and texts line-inbound answers as an opt-out or a shift-offer reply) skip the full model
//      turn, so the model first screens a message with words to read, with only emergency_page and
//      report_allegation (safetyScreen): nothing the deterministic net misses is swallowed by a fast path
//   6. the model (Messages API) with tools: open_case, create_lead, log_call_off, book_tour, handoff_to_human,
//      emergency_page, report_allegation; final answer is schema-constrained JSON (reply, intent, …)
//   7. post-checks: confidence/sentiment hand-off (floors that settings cannot lower), PHI output gate,
//      clinical questions always reach the nurse and the model's wording is replaced by a fixed reply
//   8. persist the reply (AI disclosure on the first text reply), update the conversation, audit the decision
//
// PHI design: the model never gets a lookup tool. Resident details, the caller's open cases and "verified"
// knowledge are only placed in the prompt after the caller has been verified (passcode on voice/SMS, the
// signed-in membership link in the family app), so an unverified caller cannot talk the model into
// disclosing them. Website chat is anonymous and never gets resident data. The output gate is defence in depth.
import { type Db, must, routeIntent } from "./db.ts";
import { anthropicModel, env, optEnv } from "./env.ts";
import type { Logger } from "./log.ts";
import { maskPhone } from "./log.ts";
import { audit } from "./audit.ts";
import {
  alertPasscodeLock,
  type Ctx,
  notifyDepartment,
  notifyHandoff,
  notifyLead,
  pageAllegation,
  pageEmergency,
  requestCallOffConfirmation,
} from "./notify-core.ts";
import { background } from "./http.ts";
import {
  ALLEGATION_TYPES,
  type AllegationCategory,
  allegationCategory,
  allegationScript,
  clinicalReply,
  detectAllegation,
  detectClinical,
  detectEmergency,
  detectFallCheck,
  detectHumanRequest,
  EMERGENCY_KINDS,
  type EmergencyHit,
  type EmergencyKind,
  emergencyLabel,
  emergencyScript,
  extractPasscode,
  fallCheckScript,
  fallPronoun,
  mentionsAny,
  mentionsCallOff,
  passcodeCue,
  selfHarmAct,
  selfReport,
  ub,
} from "./safety.ts";
import {
  addDaysISO,
  formatLocal,
  hhmm,
  inLocalWindow,
  isOpen,
  localDateISO,
  parseISODate,
  weekdayOfISO,
  zonedToUtc,
} from "./time.ts";
import type {
  CallOff,
  CarePack,
  CaseRow,
  Contact,
  Conversation,
  Facility,
  Priority,
  TurnChannel,
} from "./types.ts";
import { CALL_OFF_COLS, CASE_COLS } from "./types.ts";
import { notice911, textNotice } from "./line-text.ts";
import { fixBesidePerson, gateMinor, textsBesideFix, thingOnly } from "./minor.ts";
import {
  hasTourHosts,
  hostLiveFree,
  liveTourFor,
  type LiveTour,
  offerOf,
  openTourSlots,
  sendTourConfirmation,
  tourNoun,
} from "./tour-line.ts";
import {
  CANCEL_TOUR,
  cancelBooked,
  offerFor,
  offerList,
  pickOffer,
  rejectSplit,
  RESCHEDULE_TOUR,
  rescheduleSplit,
  tourTakeBack,
  shiftTarget,
  slotLabel,
  slotsFor,
  tourDateLabel,
  type TourPick,
  tourPick,
  type TourPref,
  tourPref,
  tourText,
} from "./tours.ts";
import {
  CLOSING,
  closingLang,
  handleRatingReply,
  openAsk,
  parseRating,
  ratingAsk,
} from "./ratings.ts";
import { isRecordsRequest, recordsClock, recordsReply } from "./records.ts";
import { minorDays } from "./severity.ts";
import {
  ALLEGATION_CATEGORIES,
  emergencyCaseCategory,
  isAllegationCategory,
} from "./care-rules.ts";

export const CONCIERGE_ACTOR = "svc:ai:concierge";

export interface TurnInput {
  db: Db;
  log: Logger;
  facility: Facility;
  pack: CarePack;
  conversation: Conversation;
  contact: Contact | null;
  channel: TurnChannel;
  /** What the caller said/typed this turn. */
  text: string;
  /** Caller number (voice/SMS); empty for website chat and the family app. */
  callerPhone: string;
  /** Twilio MessageSid, CallSid + turn number, or chat message id, for idempotent message storage. */
  externalRef?: string | null;
  /**
   * Family app only: the signed-in user's membership is linked to this contact (members.contact_id), which
   * line-chat checked before calling. Verified for the whole conversation; no passcode prompt.
   */
  preVerified?: boolean;
  /** Epoch ms by which a reply must be ready (Twilio waits 15 s for webhook responses). */
  deadline: number;
  /**
   * line-inbound has already answered this text another way (an opt-out, HELP or START with more words than the
   * keyword, a shift-offer reply): store it and run only the safety checks, the deterministic net and then the model
   * screen. The result is silent unless staff were paged.
   */
  screenOnly?: boolean;
}

export type TurnAction = "continue" | "handoff" | "emergency" | "end";

export interface TurnResult {
  reply: string;
  action: TurnAction;
  /** Number to <Dial> on hand-off/emergency (voice). */
  transferNumber: string | null;
  language: string;
  caseIds: string[];
  /** True when nothing should be sent back (staff has taken over the thread, or a duplicate webhook). */
  silent: boolean;
}

type HandoffReason =
  | "caller_request"
  | "clinical"
  | "complaint"
  | "upset"
  | "low_confidence"
  | "billing"
  | "passcode"
  | "allegation"
  | "error"
  | "other";

interface TurnState {
  conv: Conversation;
  contact: Contact | null;
  lang: string;
  verified: boolean;
  caseIds: string[];
  tools: string[];
  handoff: HandoffReason | null;
  emergency: EmergencyKind | null;
  inboundAt: number;
  passcodeNote: string | null;
  /** A severity-5 (P1) case was opened this turn: its safety reply gives its own emergency instruction. */
  p1Opened: boolean;
  /** A records request was opened this turn (its department): the reply is the fixed 3.6 text. */
  recordsDept: string | null;
  /** A tour was booked, moved or offered this turn: the fixed 3.8 text replaces the model's wording. */
  tourReply: string | null;
  /** The tour times this reply offers, kept on the reply (meta.tour_offer) so the next message can pick from them. */
  tourOffer: TourOffer | null;
  /** A tour booked (or moved) this turn from an offer: the offer and the position, kept on the reply (meta.tour_booked)
   *  so a correction in the next two messages ("actually 3", "the later one") can still pick from it (SPEC 3.8). */
  tourBooked: TourOffer | null;
  /** The tour that pick booked or moved (its id), for the pick's note. */
  tourPickId: string | null;
  /** The booking text when a pick came with more ("2, is it normal that..."): the rest is answered as if alone (the
   *  model and the post-checks) and this text goes first. */
  tourLead: string | null;
  /** A live offer was open and this message did not pick from it: a time the model asks book_tour for is proposed
   *  ("Shall I book it?"), never booked from one message (SPEC 3.8). */
  proposeOnly: boolean;
  /** The offer this message answers, while no tour is booked from it: a time proposed from it keeps its numbers, and a
   *  reply about something else (an allegation, a fall) keeps it open (SPEC 3.8). */
  openOffer: TourOffer | null;
  /** The offer a tour was just booked from (the correction window: the next two messages, 30 minutes). */
  corrOffer: TourOffer | null;
}

/** Tour times offered in a reply, in the order offered; two: the pair a "which one would you like" reply asked about. */
interface TourOffer {
  slots: { at: number; host: string | null }[];
  two?: [number, number] | null;
  /** False when a later reply came in between or one of the times has passed (lastTourOffer). */
  live?: boolean;
  /** The position a yes alone books: one time proposed with "Shall I book it?" (or the only time offered). */
  yes?: number | null;
  /** The position booked from this offer (meta.tour_booked): the message may be a correction. */
  booked?: number | null;
}

// ============================================================================ entry point

export async function handleTurn(inp: TurnInput): Promise<TurnResult> {
  const ctx: Ctx = { db: inp.db, actor: CONCIERGE_ACTOR, log: inp.log };
  const st: TurnState = {
    conv: { ...inp.conversation },
    contact: inp.contact,
    lang: guessLanguage(inp.text) ?? inp.conversation.language ??
      inp.contact?.language ?? "en",
    // Website chat is anonymous: never verified, whatever the conversation row says.
    verified: inp.channel === "chat" ? false : !!inp.conversation.verified_at ||
      (inp.channel === "app" && !!inp.preVerified && !!inp.contact),
    caseIds: [],
    tools: [],
    handoff: null,
    emergency: null,
    inboundAt: Date.now(),
    passcodeNote: null,
    p1Opened: false,
    recordsDept: null,
    tourReply: null,
    tourOffer: null,
    tourBooked: null,
    tourPickId: null,
    tourLead: null,
    proposeOnly: false,
    openOffer: null,
    corrOffer: null,
  };
  let text = (inp.text ?? "").replace(/\s+/g, " ").trim().slice(0, 2000);

  if (st.verified && inp.channel === "app" && !st.conv.verified_at) {
    st.conv.verified_at = new Date().toISOString();
  }

  // ---- 1. passcode -----------------------------------------------------------------------------------
  // Asked for, or volunteered ("my passcode is 4821, how is mom?"): verify it and redact the digits so they
  // never reach the transcript, the model or the logs. A passcode-looking number with a cue is redacted even
  // when there is nothing to verify against.
  let passcodeReply: string | null = null;
  const pc = extractPasscode(text);
  if (pc && (st.conv.awaiting_passcode || passcodeCue(text))) {
    text = pc.redacted;
    if (
      !inp.screenOnly && !st.verified && inp.contact?.has_passcode &&
      (inp.channel === "voice" || inp.channel === "sms")
    ) {
      passcodeReply = await verifyPasscode(ctx, inp, st, pc.code);
    }
  }

  // ---- 2. persist inbound ----------------------------------------------------------------------------
  const ins = await inp.db.from("messages").insert({
    conversation_id: st.conv.id,
    author: "caller",
    body: text || "(no speech detected)",
    external_ref: inp.externalRef ?? null,
    meta: {
      channel: inp.channel,
      ...(pc && text.includes("[passcode]") ? { redacted: "passcode" } : {}),
    },
  });
  if (ins.error) {
    if (ins.error.code === "23505") return silentResult(st); // Twilio retry of a message we already handled
    throw new Error(`store inbound message: ${ins.error.message}`);
  }

  // ---- 2b. a reply that only picks from the tour times just offered (SPEC 3.8) ---------------------------
  // "2", "sí 2", "la 2", "1 or 2", "the earlier one" (tourPick, as in concierge.js): the safety checks read it without
  // the yes in front, so "sí 2" is a yes and slot 2, never the clinical "SI 2" (suicidal ideation, room 2) the lexicon
  // reads at the start of a message. Anything more than a pick is read whole, as always.
  const offered =
    text.length <= 160 && st.contact && st.contact.kind !== "staff"
      ? await lastTourOffer(inp, st)
      : null;
  // Right after a booking from an offer (meta.tour_booked), only a slot or another time asked for is read from it: a
  // correction ("actually 3", "the later one") moves the tour; anything else is routed as usual.
  const pick0 = offered
    ? tourPick(text, offered.slots.map((x) => x.at), offered.two ?? null, {
      booked: offered.booked ?? null,
      yes: offered.booked == null ? offered.yes ?? null : null,
      // Each offered time's clock: a time named in a correction, or another time asked beside one offered (T2).
      clock: offered.slots.map((x) => tourClock(x.at, inp.facility.timezone)),
    })
    : null;
  // A reply about the tour time that is not one plain correction ("unclear", tourGuard) keeps the booking and asks (C3).
  const pick = pick0 && offered?.booked != null &&
      pick0.kind !== "slot" && pick0.kind !== "shift" && pick0.kind !== "unclear"
    ? null
    : pick0;
  const safeText = pick ? pick.rest : text;
  // A live offer this message does not pick from: a time asked for in words is proposed, never booked (T1, SPEC 3.8).
  st.proposeOnly = !!offered && offered.booked == null &&
    !(pick && (pick.kind === "slot" || pick.kind === "pair" ||
      pick.kind === "any"));
  st.openOffer = offered && offered.booked == null ? offered : null;
  st.corrOffer = offered && offered.booked != null ? offered : null;
  // A fall reply keeps an open offer open, so a pick right after it still books (as in concierge.js); an emergency or
  // an allegation reply ends it (finish() keeps no offer on it, and lastTourOffer stops there).
  const keepOffer = () => {
    if (st.openOffer?.live && !st.tourOffer && !st.tourBooked) {
      st.tourOffer = { slots: st.openOffer.slots };
    }
  };

  // ---- 3. emergencies and allegations first ----------------------------------------------------------
  // In a hospice pack a death at home or a physical crisis is a hospice event (symptom_crisis): the hospice nurse first.
  // The whole message is read first, in this order: emergency, allegation, fall. A remote, lamp or clock can hide the
  // rest from the checks ("the tv remote is broken dad is dead", "remote is dead and so is dad"), so when the whole
  // message pages nothing each check also reads the person clauses beside the fix (textsBesideFix, SPEC 6.1.2), each
  // alone; a hit there takes the same path. A thing said to be dead ("el control remoto está muerto") is the thing's
  // only in a pure fix that names no person at all (thingOnly); same order as concierge.js.
  const beside = textsBesideFix(text);
  const firstHit = <T>(f: (s: string) => T | null): T | null => {
    for (const s of beside) {
      const h = f(s);
      if (h) return h;
    }
    return null;
  };
  const hospice = isHospice(inp.pack);
  const hit0 = detectEmergency(safeText, { hospice, thing: thingOnly(text) });
  const allegation0 = hit0 ? null : detectAllegation(safeText);
  const hit: EmergencyHit | null = hit0 ??
    (allegation0 ? null : firstHit((s) => detectEmergency(s, { hospice })));
  if (hit) {
    if (hit.lang === "es") st.lang = "es";
    await runEmergency(
      ctx,
      inp,
      st,
      hit.kind,
      hit.matched,
      hit.floor ? "floor" : "detector",
    );
    // A pick beside it ("2 please, my dad has chest pain right now") is booked as picked and a turn-down or cancel beside
    // it answered, after the emergency reply (T4, SPEC 3.8).
    const booked = await besideTour(ctx, inp, st, pick, offered, text, true);
    return await finish(ctx, inp, st, {
      reply: emergencyScript(
        hit.kind,
        st.lang,
        scriptOpts(inp, st, hit.kind, hit.matched),
      ) + (booked ? ` ${booked}` : ""),
      intent: "emergency",
      sentiment: null,
      confidence: 1,
      summary:
        `Emergency detected (${emergencyLabel(hit.kind)}); staff paged.` +
        (staffCaller(inp, st) && mentionsCallOff(inp.text ?? "")
          ? " The caller also can't work their shift."
          : ""),
      end: false,
    });
  }
  const allegation = allegation0 ?? firstHit(detectAllegation);
  if (allegation) {
    if (allegation.lang === "es") st.lang = "es";
    await runAllegation(
      ctx,
      inp,
      st,
      allegation.matched,
      "detector",
      allegation.category,
    );
    const booked = await besideTour(ctx, inp, st, pick, offered, text, true);
    return await finish(ctx, inp, st, {
      reply: allegationScript(
        st.lang,
        inp.channel === "voice",
        staffCaller(inp, st),
      ) +
        chatContactAsk(inp, st) + (booked ? ` ${booked}` : ""),
      intent: "abuse_allegation",
      sentiment: null,
      confidence: 1,
      summary:
        "Allegation of abuse or neglect reported; administrator paged; state-report clock started.",
      end: false,
    });
  }
  // A fall with no injury stated ("Dad fell", "se cayó mi mamá"): not a 9-1-1 script and never a 2-hour callback. The
  // nurse on duty is paged now (P2) and the caller is told to call 9-1-1 if the person is hurt, hit their head or can't
  // get up. Prospective families and referral partners describing a fall are not paging the nurse about a resident.
  const fall =
    st.contact?.kind === "prospect" || st.contact?.kind === "referral_partner"
      ? null
      : detectFallCheck(safeText) ?? firstHit(detectFallCheck);
  if (fall) {
    if (fall.lang === "es") st.lang = "es";
    await runFallCheck(ctx, inp, st, fall.matched);
    // A slot picked beside the fall ("2 please, my dad fell this morning"): the fall is handled exactly as alone and the
    // tour is booked as picked (T4, SPEC 3.8); the booking text follows the fall reply.
    // A time no longer open is said too (the times still open, or the correction's cancellation).
    const booked = await besideTour(ctx, inp, st, pick, offered, text, false);
    keepOffer();
    return await finish(ctx, inp, st, {
      reply: fallCheckScript(st.lang, {
        voice: inp.channel === "voice",
        hospice: isHospice(inp.pack),
        pronoun: fallPronoun(text),
        staff: st.contact?.kind === "staff",
      }) + (booked ? ` ${booked}` : ""),
      intent: "clinical_question",
      sentiment: null,
      confidence: 1,
      summary:
        "Fall reported with no injury stated; nurse on duty paged (severity 4 Urgent).",
      end: false,
    });
  }

  // ---- 3b. fast paths: the model screens first --------------------------------------------------------
  // Everything below up to step 6 answers without the full model turn. The deterministic net found nothing, so a
  // message with words to read goes to the model once, with only emergency_page and report_allegation: a danger
  // message the net misses still pages (SPEC §5, "the second net").
  const fastPath = inp.screenOnly || passcodeReply !== null ||
    detectHumanRequest(text) ||
    (inp.channel !== "voice" && st.conv.handled_by === "human");
  if (fastPath && (await safetyScreen(ctx, inp, st, text))) {
    return await finishPaged(ctx, inp, st, null);
  }
  if (inp.screenOnly) return silentResult(st);

  if (passcodeReply !== null) {
    if (st.handoff && inp.channel !== "voice") {
      await ensureCallbackCase(ctx, inp, st, text);
    }
    return await finish(ctx, inp, st, {
      reply: passcodeReply,
      intent: st.conv.intent,
      sentiment: null,
      confidence: 1,
      summary: null,
      end: false,
    });
  }

  // ---- 4. caller asked for a person ------------------------------------------------------------------
  if (detectHumanRequest(text)) {
    st.handoff = "caller_request";
    if (inp.channel !== "voice") {
      await ensureCallbackCase(
        ctx,
        inp,
        st,
        text,
        "Caller asked for a team member.",
      );
    }
    return await finish(ctx, inp, st, {
      reply: handoffPhrase(inp.channel, st.lang),
      intent: st.conv.intent,
      sentiment: null,
      confidence: 1,
      summary: "Caller asked for a team member.",
      end: false,
    });
  }

  // ---- 5. staff owns this text / chat / app thread -----------------------------------------------------
  if (inp.channel !== "voice" && st.conv.handled_by === "human") {
    await audit(inp.db, CONCIERGE_ACTOR, {
      org_id: inp.facility.org_id,
      facility_id: inp.facility.id,
      action: "ai_silent_staff_owned",
      entity: "conversations",
      entity_id: st.conv.id,
    }, inp.log);
    return silentResult(st);
  }

  // ---- 5b. answers the model never words: a rating answer, a tour cancel / reschedule, the session ask ----
  // After the carrier keywords (line-inbound) and the safety checks above; a message with words to read is screened
  // by the model first (the second net), exactly like the other fast paths.
  const direct =
    (pick && offered?.live ? pickTurn(ctx, inp, st, pick, offered) : null) ??
      await directTurn(ctx, inp, st, text);
  if (direct) {
    if (await safetyScreen(ctx, inp, st, safeText)) {
      return await finishPaged(ctx, inp, st, null);
    }
    const reply = await direct.run();
    if (reply !== null) {
      return await finish(ctx, inp, st, {
        reply,
        intent: direct.intent,
        sentiment: null,
        confidence: 1,
        summary: direct.summary,
        end: false,
      });
    }
  }

  // ---- 6. model ---------------------------------------------------------------------------------------
  let out: FinalOutput | null = null;
  try {
    out = await runModel(ctx, inp, st);
  } catch (e) {
    inp.log.error("concierge_model_failed", {
      err: e instanceof Error ? e.message : String(e),
      conversation_id: st.conv.id,
    });
  }
  // The model can always page, whatever the detectors said: emergency_page and report_allegation are in every turn.
  if (st.emergency || st.handoff === "allegation") {
    return await finishPaged(ctx, inp, st, out);
  }
  if (!out) {
    // Model unavailable / timed out / refused: never leave the caller hanging.
    st.handoff = "error";
    if (inp.channel !== "voice") await ensureCallbackCase(ctx, inp, st, text);
    return await finish(ctx, inp, st, {
      reply: inp.channel === "voice"
        ? t(
          st.lang,
          "I'm sorry, let me connect you with a member of our team.",
          "Disculpe, le comunico con un miembro de nuestro equipo.",
        )
        : t(
          st.lang,
          "Thanks for your message. A member of our team will follow up shortly. If this is an emergency, call 911.",
          "Gracias por su mensaje. Un miembro de nuestro equipo le responderá pronto. Si es una emergencia, llame al 911.",
        ),
      intent: st.conv.intent,
      sentiment: null,
      confidence: 0,
      summary: "AI unavailable; handed to staff.",
      end: false,
    });
  }

  // ---- 7. post-checks ---------------------------------------------------------------------------------
  st.lang = normLang(out.language) ?? st.lang;
  let reply = out.reply.trim();
  const ai = inp.facility.settings.ai ?? {};
  // "A human, one step away" is not configurable downward: settings may make hand-off MORE eager, never less.
  const confFloor = Math.max(
    CONFIDENCE_FLOOR,
    finite(ai.confidence_threshold) ?? CONFIDENCE_FLOOR,
  );
  const sentFloor = Math.max(
    SENTIMENT_FLOOR,
    finite(ai.sentiment_handoff_threshold) ?? SENTIMENT_FLOOR,
  );

  // PHI output gate: an unverified caller must not receive the linked resident's name/unit unless they said it.
  if (!st.verified && st.contact?.resident_id) {
    const r = await inp.db.from("residents").select("name, unit").eq(
      "id",
      st.contact.resident_id,
    ).maybeSingle();
    const res = r.data as { name: string; unit: string | null } | null;
    if (res) {
      // Words the caller said themselves (this conversation) are fine to echo back.
      const said = ((await inp.db.from("messages").select("body").eq(
        "conversation_id",
        st.conv.id,
      ).eq("author", "caller").limit(50)).data ?? [])
        .map((m: { body: string }) => m.body).join(" ");
      const fromDb = [
        res.name,
        ...res.name.split(/\s+/).filter((w) => w.length >= 4),
        res.unit,
      ].filter((x) => x && !mentionsAny(said, [x]));
      if (mentionsAny(reply, fromDb)) {
        inp.log.warn("phi_gate_blocked", { conversation_id: st.conv.id });
        await audit(inp.db, CONCIERGE_ACTOR, {
          org_id: inp.facility.org_id,
          facility_id: inp.facility.id,
          action: "ai_phi_gate_blocked",
          entity: "conversations",
          entity_id: st.conv.id,
        }, inp.log);
        reply = passcodeAsk(st);
        out.needs_passcode = true;
      }
    }
  }

  // Clinical questions always reach the nurse (SPEC §5), whatever the model decided, and the model's own
  // wording is replaced by a fixed reply so no advice can slip through.
  const clinicalIntent = CLINICAL_INTENTS.has(out.intent);
  const familyLike = !st.contact ||
    ["family", "resident", "unknown", "prospect"].includes(st.contact.kind);
  const clinical = !st.handoff &&
    (clinicalIntent ||
      (detectClinical(text) && familyLike &&
        !NON_CLINICAL_INTENTS.has(out.intent)));
  if (clinical && inp.channel === "chat") {
    // Anonymous web visitor: no case (nobody to call back), no advice, and a way to reach the nurse.
    reply = clinicalReply(st.lang) + " " + t(
      st.lang,
      `If you're a family member, call ${
        inp.facility.phone ?? "us"
      } and ask for the nurse, or message us from the family app.`,
      `Si es familiar, llame al ${
        inp.facility.phone ?? "número principal"
      } y pida hablar con la enfermera, o escríbanos desde la app familiar.`,
    );
  } else if (clinical) {
    const dep = routeIntent(inp.facility, inp.pack, "clinical_question");
    if (!(await hasClinicalCase(ctx, inp, st))) {
      await createCase(ctx, inp, st, {
        intent: clinicalIntent ? out.intent : "clinical_question",
        title: "Clinical question for the nurse",
        details: out.summary ||
          "Caller asked a clinical question; see the conversation transcript.",
        priority: "P2",
      });
    }
    reply = clinicalReply(
      st.lang,
      dep === inp.pack.emergency_rules.clinical_department && dep === "Nursing"
        ? "the nurse on duty"
        : `the ${dep} team`,
    );
  }

  // Records requests: the model never words them (SPEC 3.6). The clock is the one the database stored on the case.
  if (st.recordsDept && !clinical) {
    reply = recordsLineReply(inp, st, st.recordsDept);
  } else if (st.tourReply && !clinical && !st.handoff) {
    reply = st.tourReply;
  }

  if (
    !st.handoff && out.confidence < confFloor && !st.recordsDept &&
    !st.tourReply
  ) {
    st.handoff = "low_confidence";
    reply = inp.channel === "voice"
      ? t(
        st.lang,
        "I want to make sure you get the right answer, so I'm connecting you with a member of our team.",
        "Quiero asegurarme de darle la respuesta correcta, así que le comunico con un miembro de nuestro equipo.",
      )
      : t(
        st.lang,
        "I want to make sure you get the right answer, so I've asked a member of our team to follow up with you shortly.",
        "Quiero asegurarme de darle la respuesta correcta; le pedí a un miembro de nuestro equipo que le responda pronto.",
      );
  } else if (!st.handoff && out.sentiment <= sentFloor) {
    st.handoff = "upset";
    reply = `${reply} ${handoffPhrase(inp.channel, st.lang)}`;
  } else if (st.handoff) {
    // Model called handoff_to_human: make sure the caller is told.
    if (!/\b(connect|team member|staff|equipo|comunico)\b/i.test(reply)) {
      reply = `${reply} ${handoffPhrase(inp.channel, st.lang)}`;
    }
  }

  // A pick with more after it: the slot was booked first (pickTurn) and the rest answered as if alone; the booking
  // text goes first.
  if (st.tourLead) reply = `${st.tourLead} ${reply}`;

  if (
    !st.verified && out.needs_passcode && st.contact?.has_passcode &&
    (inp.channel === "voice" || inp.channel === "sms")
  ) {
    st.conv.awaiting_passcode = true;
  }
  if (st.handoff && inp.channel !== "voice") {
    await ensureCallbackCase(ctx, inp, st, text, out.summary);
  }

  return await finish(ctx, inp, st, {
    reply,
    intent: out.intent,
    sentiment: out.sentiment,
    confidence: out.confidence,
    summary: out.summary,
    end: out.end_conversation && !st.handoff,
  });
}

// ============================================================================ steps

async function verifyPasscode(
  ctx: Ctx,
  inp: TurnInput,
  st: TurnState,
  code: string,
): Promise<string | null> {
  const r = await inp.db.rpc("verify_contact_passcode", {
    p_contact: inp.contact!.id,
    p_passcode: code,
  });
  const result = (r.error ? "error" : r.data) as
    | "verified"
    | "invalid"
    | "locked"
    | "locked_out"
    | "no_passcode"
    | "error";
  st.passcodeNote = result;
  // Third lockout in 24 hours: the passcode now needs a manager reset. Alert the administrator once.
  if (result === "locked_out") {
    await background(
      alertPasscodeLock(
        ctx,
        inp.facility,
        inp.contact!.id,
        inp.channel === "voice" ? "phone" : "text",
      ),
    );
  }
  if (result === "verified") {
    st.verified = true;
    st.conv.verified_at = new Date().toISOString();
    st.conv.awaiting_passcode = false;
    st.conv.passcode_attempts = 0;
    return null; // continue to the model, which now sees the caller as verified and answers the pending question
  }
  if (result === "invalid") {
    st.conv.passcode_attempts += 1;
    if (st.conv.passcode_attempts < 3) {
      return t(
        st.lang,
        "That passcode doesn't match our records. Please try again, or ask for a team member.",
        "Ese código no coincide con nuestros registros. Inténtelo de nuevo o pida hablar con un miembro del equipo.",
      );
    }
  }
  // locked, too many attempts, or an error: stop asking and hand to a person.
  st.conv.awaiting_passcode = false;
  st.handoff = "passcode";
  return t(
    st.lang,
    "For your security I can't verify you right now. ",
    "Por su seguridad no puedo verificarle en este momento. ",
  ) +
    handoffPhrase(inp.channel, st.lang);
}

function elopement(inp: TurnInput, kind: EmergencyKind): boolean {
  return kind === "missing_resident" &&
    !!inp.pack.emergency_rules.elopement_protocol;
}

/** Hospice pack, or any pack whose rules say not to advise 9-1-1 (expected deaths at home). */
export function isHospice(pack: CarePack): boolean {
  return pack.care_type === "hospice" ||
    pack.emergency_rules.advise_911 === false;
}

/** A team member on file is reporting: the scripts tell them what to do now (SPEC §5, staff scripts). */
function staffCaller(
  inp: TurnInput,
  st: TurnState,
): { term: string } | undefined {
  return st.contact?.kind === "staff"
    ? { term: inp.pack.vocabulary?.term || "resident" }
    : undefined;
}

function scriptOpts(
  inp: TurnInput,
  st: TurnState,
  kind: EmergencyKind,
  matched = "",
) {
  const staff = staffCaller(inp, st);
  const text = inp.text ?? "";
  return {
    elopement: elopement(inp, kind),
    voice: inp.channel === "voice",
    hospice: isHospice(inp.pack),
    staff: !!staff,
    term: staff?.term,
    self: !!matched && selfReport(text, matched),
    act: kind === "self_harm" && selfHarmAct(text),
    callOff: !!staff && mentionsCallOff(text),
  };
}

/** Website chat has no callback number: ask for one after an allegation so the administrator can follow up. */
function chatContactAsk(inp: TurnInput, st: TurnState): string {
  if (inp.channel !== "chat") return "";
  return " " +
    t(
      st.lang,
      "Please share a phone number or email where the administrator can reach you.",
      "Por favor comparta un teléfono o correo donde el administrador pueda comunicarse con usted.",
    );
}

/**
 * Abuse / neglect / exploitation / mistreatment allegation: P1 grievance case (category abuse_allegation) in the
 * pack's Administration department; the administrator and the pack's clinical lead are paged with the abuse
 * coordinator and the charge nurse (see pageAllegation), and the state-report deadline is recorded on the case.
 * One per conversation per 30 minutes.
 */
/** Case titles by allegation category. */
const ALLEGATION_TITLE: Record<AllegationCategory, string> = {
  abuse_allegation: "Allegation of abuse (reportable)",
  neglect_allegation: "Allegation of neglect (reportable)",
  exploitation_allegation: "Allegation of exploitation (reportable)",
  mistreatment_allegation: "Allegation of mistreatment (reportable)",
  allegation: "Allegation of abuse or neglect (reportable)",
};

async function runAllegation(
  ctx: Ctx,
  inp: TurnInput,
  st: TurnState,
  matched: string,
  source: PageSource,
  category: AllegationCategory = "allegation",
) {
  st.handoff = "allegation";
  const since = new Date(Date.now() - 30 * 60_000).toISOString();
  const existing = must(
    await inp.db.from("cases").select(CASE_COLS).eq(
      "conversation_id",
      st.conv.id,
    ).in("category", [...ALLEGATION_CATEGORIES]).gte("created_at", since)
      .limit(1),
    "recent allegation",
  ) as CaseRow[];
  let c = existing[0];
  if (!c) {
    c = must(
      await inp.db
        .from("cases")
        .insert({
          facility_id: inp.facility.id,
          conversation_id: st.conv.id,
          contact_id: st.contact?.id ?? null,
          resident_id: st.verified ? st.contact?.resident_id ?? null : null,
          title: ALLEGATION_TITLE[category],
          description:
            `Reported by a ${inp.channel} caller${
              inp.callerPhone ? ` ${maskPhone(inp.callerPhone)}` : ""
            }. Detected phrase: "${matched}". ` +
            "Read the full transcript, protect the resident, and decide on the state report within 2 hours.",
          category,
          department: routeIntent(inp.facility, inp.pack, "abuse_allegation"),
          priority: "P1",
          is_grievance: true,
          source: "ai",
        })
        .select(CASE_COLS)
        .single(),
      "create allegation case",
    ) as CaseRow;
    const pages = pageAllegation(ctx, {
      facility: inp.facility,
      pack: inp.pack,
      caseRow: c,
      channel: inp.channel,
    });
    const wait = Math.max(
      500,
      Math.min(6000, inp.deadline - Date.now() - 1500),
    );
    await Promise.race([
      pages.catch(() => {}),
      new Promise((r) => setTimeout(r, wait)),
    ]);
    await background(pages);
  }
  st.caseIds.push(c.id);
  await audit(inp.db, CONCIERGE_ACTOR, {
    org_id: inp.facility.org_id,
    facility_id: inp.facility.id,
    action: "ai_allegation_detected",
    entity: "cases",
    entity_id: c.id,
    detail: {
      source,
      category,
      deduplicated: existing.length > 0,
      conversation_id: st.conv.id,
      channel: inp.channel,
    },
  }, inp.log);
}

/**
 * Who decided to page, for the audit trail: a concept of the deterministic net, its one-danger-word floor, the model
 * in its turn, or the model screening a fast path (safetyScreen).
 */
type PageSource = "detector" | "floor" | "model" | "screen";

async function runEmergency(
  ctx: Ctx,
  inp: TurnInput,
  st: TurnState,
  kind: EmergencyKind,
  matched: string,
  source: PageSource,
) {
  st.emergency = kind;
  // One P1 per conversation per 10 minutes: repeated "help!" must not spawn duplicate pages.
  const since = new Date(Date.now() - 10 * 60_000).toISOString();
  const existing = must(
    await inp.db.from("cases").select(CASE_COLS).eq(
      "conversation_id",
      st.conv.id,
    ).eq("priority", "P1").gte("created_at", since).limit(1),
    "recent P1",
  ) as CaseRow[];
  let c = existing[0];
  if (!c) {
    c = must(
      await inp.db
        .from("cases")
        .insert({
          facility_id: inp.facility.id,
          conversation_id: st.conv.id,
          contact_id: st.contact?.id ?? null,
          resident_id: st.contact?.resident_id ?? null,
          title: `Emergency: ${emergencyLabel(kind)}`,
          description: `Reported by ${inp.channel} caller${
            inp.callerPhone ? ` ${maskPhone(inp.callerPhone)}` : ""
          }. Detected phrase: "${matched}".`,
          // The case is P1 whatever the category; a death / self-harm / crisis category also keeps it out of
          // rating and review requests if someone later lowers the priority (care-rules.ts, migration 0004).
          category: emergencyCaseCategory(kind),
          department: routeIntent(
            inp.facility,
            inp.pack,
            kind === "death" && inp.pack.intents.death_notification
              ? "death_notification"
              : kind === "symptom_crisis" && inp.pack.intents.symptom_crisis
              ? "symptom_crisis"
              : "emergency",
          ),
          priority: "P1",
          source: "ai",
        })
        .select(CASE_COLS)
        .single(),
      "create P1",
    ) as CaseRow;
    const pages = pageEmergency(ctx, {
      facility: inp.facility,
      pack: inp.pack,
      caseRow: c,
      kind,
      callerPhone: inp.callerPhone || `${inp.channel} (no number)`,
    });
    // Wait (up to 6 s, within the Twilio deadline) so pages are on their way before we answer;
    // whatever is still in flight continues in the background.
    const wait = Math.max(
      500,
      Math.min(6000, inp.deadline - Date.now() - 1500),
    );
    await Promise.race([
      pages.catch(() => {}),
      new Promise((r) => setTimeout(r, wait)),
    ]);
    await background(pages);
  }
  st.caseIds.push(c.id);
  await audit(inp.db, CONCIERGE_ACTOR, {
    org_id: inp.facility.org_id,
    facility_id: inp.facility.id,
    action: "ai_emergency_detected",
    entity: "cases",
    entity_id: c.id,
    detail: {
      kind,
      source,
      deduplicated: existing.length > 0,
      conversation_id: st.conv.id,
    },
  }, inp.log);
}

/** The reply once staff were paged this turn by the model or its screen: the same fixed scripts as the detectors. */
async function finishPaged(
  ctx: Ctx,
  inp: TurnInput,
  st: TurnState,
  out: FinalOutput | null,
): Promise<TurnResult> {
  if (st.emergency) {
    return await finish(ctx, inp, st, {
      reply: emergencyScript(
        st.emergency,
        st.lang,
        scriptOpts(inp, st, st.emergency),
      ),
      intent: "emergency",
      sentiment: out?.sentiment ?? null,
      confidence: 1,
      summary: out?.summary ||
        `Emergency reported (${emergencyLabel(st.emergency)}); staff paged.`,
      end: false,
    });
  }
  return await finish(ctx, inp, st, {
    reply:
      allegationScript(st.lang, inp.channel === "voice", staffCaller(inp, st)) +
      chatContactAsk(inp, st),
    intent: "abuse_allegation",
    sentiment: out?.sentiment ?? null,
    confidence: 1,
    summary: out?.summary ||
      "Allegation of abuse or neglect reported; administrator paged.",
    end: false,
  });
}

/** This many words or more and the message is always screened. */
const SCREEN_MIN_WORDS = 5;
/**
 * Words that make up a fast-path reply on their own ("yes", "STOP", "agent please", "talk to a person", "I'll take
 * it", "no puedo"). A shorter message is screened when it has at least SCREEN_MIN_OTHER words besides these, so a
 * terse alert riding on a fast path ("yes, rm 12 agonal") still reaches the model.
 */
const FAST_PATH_WORDS = new Set(
  (
    "yes y yeah yea yep yup ya sure ok okay k kk good great fine confirm confirmed accept accepted absolutely " +
    "definitely si claro dale va vale no n nope nah not cant cannot unable sorry decline declined pass puedo " +
    "siento lo gracias thanks thank thx ty you please pls plz por favor stop start help unsubscribe cancel end " +
    "quit optout unstop agent operator human person representative real live someone somebody talk speak to a an " +
    "the with me i ill im will can take it shift that one this hablar con persona agente operador representante " +
    "alguien quiero want need get connect transfer"
  ).split(" "),
);
const SCREEN_MIN_OTHER = 2;
/** The screen's own time limit, inside the turn's deadline. */
const SCREEN_BUDGET_MS = 8000;

/** True when a message has enough words for the model screen to read (see safetyScreen). */
export function worthScreening(text: string): boolean {
  const words = (text ?? "").replace(/\[passcode\]/g, " ").toLowerCase()
    .normalize("NFD").replace(/\p{M}/gu, "")
    .split(/[^\p{L}\p{N}']+/u).filter((w) => /\p{L}/u.test(w));
  if (words.length >= SCREEN_MIN_WORDS) return true;
  return words.filter((w) => !FAST_PATH_WORDS.has(w.replace(/'/g, "")))
    .length >= SCREEN_MIN_OTHER;
}

function screenPrompt(inp: TurnInput): string {
  const v = inp.pack.vocabulary;
  const hospice = isHospice(inp.pack);
  return `You check one message sent to ${inp.facility.name}, a ${inp.pack.name.toLowerCase()} ${v.home}, by phone, text or chat. ` +
    `Another part of the system answers it; your only job is safety. Messages may be in English or Spanish, short, and full of typos.\n` +
    `- If it describes an emergency happening now (someone hurt, sick, unresponsive or not breathing, a fall with injury, fire, smoke or gas, ` +
    `a missing ${v.term}, someone talking about suicide or hurting themselves, a threat of violence, or any other danger to someone now), ` +
    `call emergency_page.${
      hospice
        ? " This is hospice care: a death at home is kind death; uncontrolled pain, breathing distress or agitation is kind symptom_crisis."
        : ""
    }\n` +
    `- If it reports or suspects abuse, neglect, exploitation, rough handling, theft by staff, or a ${v.term} left unattended or hurt by someone, call report_allegation.\n` +
    `- If you are not sure whether someone is in danger now, call emergency_page: a person will check.\n` +
    `- Events that are over, history, questions about policy, jokes and figures of speech are not emergencies. Otherwise answer only OK and call no tool.`;
}

/**
 * The model as a second net on the fast paths (a passcode reply, a request for a person, a thread staff have taken
 * over, a text line-inbound answered as an opt-out or a shift-offer reply). The deterministic checks found nothing,
 * so the model reads the message once with only emergency_page and report_allegation. Returns true when it paged.
 * A message with nothing to read is not sent; a model that is down or slow leaves the fast path as it was.
 */
async function safetyScreen(
  ctx: Ctx,
  inp: TurnInput,
  st: TurnState,
  text: string,
): Promise<boolean> {
  if (!worthScreening(text)) return false;
  const tools = toolDefs(inp, []).filter((d) =>
    d.name === "emergency_page" || d.name === "report_allegation"
  );
  let resp: ApiResponse | null = null;
  try {
    resp = await callModel(inp.log, {
      model: anthropicModel(),
      max_tokens: 512,
      system: [{ type: "text", text: screenPrompt(inp) }],
      messages: [{ role: "user", content: text }],
      tools,
      tool_choice: { type: "auto" },
      output_config: { effort: "low" },
    }, Math.min(inp.deadline, Date.now() + SCREEN_BUDGET_MS));
  } catch (e) {
    inp.log.error("concierge_screen_failed", {
      err: e instanceof Error ? e.message : String(e),
      conversation_id: st.conv.id,
    });
    return false;
  }
  for (const b of resp?.content ?? []) {
    if (b.type !== "tool_use") continue;
    const tu = b as {
      id: string;
      name: string;
      input: Record<string, unknown>;
    };
    if (tu.name !== "emergency_page" && tu.name !== "report_allegation") {
      continue;
    }
    st.tools.push(tu.name);
    if (tu.name === "emergency_page") {
      await runEmergency(
        ctx,
        inp,
        st,
        modelKind(tu.input?.kind),
        s(tu.input?.summary, 80) || "reported to the concierge",
        "screen",
      );
    } else {
      const summary = s(tu.input?.summary, 120) || "reported to the concierge";
      await runAllegation(
        ctx,
        inp,
        st,
        summary,
        "screen",
        allegationCategory(summary, "", tu.input?.type),
      );
    }
    await audit(inp.db, CONCIERGE_ACTOR, {
      org_id: inp.facility.org_id,
      facility_id: inp.facility.id,
      action: `ai_screen:${tu.name}`,
      entity: "conversations",
      entity_id: st.conv.id,
      detail: { ids: st.caseIds, channel: inp.channel },
    }, inp.log);
  }
  return !!st.emergency || st.handoff === "allegation";
}

/**
 * A fall with no injury stated: P2 clinical case in the pack's clinical department, and the department's responders
 * (by default the on-call charge nurse) are texted and pushed at once (notifyDepartment pages P1 and P2 cases).
 * One per conversation per 30 minutes.
 */
async function runFallCheck(
  ctx: Ctx,
  inp: TurnInput,
  st: TurnState,
  matched: string,
) {
  const department = routeIntent(inp.facility, inp.pack, "clinical_question");
  const since = new Date(Date.now() - 30 * 60_000).toISOString();
  const existing = must(
    await inp.db.from("cases").select(CASE_COLS).eq(
      "conversation_id",
      st.conv.id,
    ).eq("department", department)
      .in("priority", ["P1", "P2"]).gte("created_at", since).limit(1),
    "recent fall check",
  ) as CaseRow[];
  let c = existing[0];
  if (!c) {
    c = must(
      await inp.db
        .from("cases")
        .insert({
          facility_id: inp.facility.id,
          conversation_id: st.conv.id,
          contact_id: st.contact?.id ?? null,
          resident_id: inp.channel === "chat"
            ? null
            : st.contact?.resident_id ?? null,
          title: "Fall reported, no injury stated — nurse check now",
          description:
            `Reported by ${inp.channel} caller${
              inp.callerPhone ? ` ${maskPhone(inp.callerPhone)}` : ""
            }. Detected phrase: "${matched}". ` +
            "The caller was told to call 9-1-1 if the person is hurt, hit their head or can't get up.",
          category: "clinical_question",
          department,
          priority: "P2",
          source: "ai",
        })
        .select(CASE_COLS)
        .single(),
      "create fall check",
    ) as CaseRow;
    const pages = notifyDepartment(ctx, inp.facility, inp.pack, c);
    const wait = Math.max(
      500,
      Math.min(6000, inp.deadline - Date.now() - 1500),
    );
    await Promise.race([
      pages.catch(() => {}),
      new Promise((r) => setTimeout(r, wait)),
    ]);
    await background(pages);
  }
  st.caseIds.push(c.id);
  await audit(inp.db, CONCIERGE_ACTOR, {
    org_id: inp.facility.org_id,
    facility_id: inp.facility.id,
    action: "ai_fall_check",
    entity: "cases",
    entity_id: c.id,
    detail: { deduplicated: existing.length > 0, conversation_id: st.conv.id },
  }, inp.log);
}

interface NewCase {
  intent: string;
  title: string;
  details: string;
  priority: Priority;
}

async function createCase(
  ctx: Ctx,
  inp: TurnInput,
  st: TurnState,
  n: NewCase,
): Promise<string | null> {
  const department = routeIntent(inp.facility, inp.pack, n.intent);
  const r = await inp.db
    .from("cases")
    .insert({
      facility_id: inp.facility.id,
      conversation_id: st.conv.id,
      contact_id: st.contact?.id ?? null,
      // An anonymous web-chat visitor is never linked to a resident.
      resident_id: inp.channel === "chat"
        ? null
        : st.contact?.resident_id ?? null,
      title: n.title.slice(0, 300) || "Request from the line",
      description: n.details.slice(0, 4000),
      category: n.intent,
      department,
      priority: n.priority,
      source: "ai",
    })
    .select(CASE_COLS)
    .single();
  if (r.error) {
    inp.log.error("case_create_failed", {
      code: r.error.code,
      intent: n.intent,
    });
    return null;
  }
  const c = r.data as CaseRow;
  st.caseIds.push(c.id);
  if (c.priority === "P1") st.p1Opened = true;
  await background(notifyDepartment(ctx, inp.facility, inp.pack, c));
  return c.id;
}

async function hasClinicalCase(
  _ctx: Ctx,
  inp: TurnInput,
  st: TurnState,
): Promise<boolean> {
  const dep = routeIntent(inp.facility, inp.pack, "clinical_question");
  const r = await inp.db
    .from("cases")
    .select("id")
    .eq("conversation_id", st.conv.id)
    .eq("department", dep)
    .in("status", ["new", "assigned", "in_progress"])
    .limit(1);
  return (r.data?.length ?? 0) > 0;
}

/** Text / chat / app hand-off: make sure there is an open case so the request has an owner and an SLA, then page on-call. */
async function ensureCallbackCase(
  ctx: Ctx,
  inp: TurnInput,
  st: TurnState,
  text: string,
  summary?: string | null,
) {
  if (!st.caseIds.length) {
    const r = await inp.db.from("cases").select("id").eq(
      "conversation_id",
      st.conv.id,
    ).in("status", ["new", "assigned", "in_progress"]).limit(1);
    if (!r.data?.length) {
      await createCase(ctx, inp, st, {
        intent: detectClinical(text)
          ? "clinical_question"
          : (st.conv.intent && inp.pack.intents[st.conv.intent] &&
              !isAllegationCategory(st.conv.intent)
            ? st.conv.intent
            : "other"),
        title: inp.channel === "chat"
          ? "Website chat needs a team member"
          : inp.channel === "app"
          ? "Family app conversation needs a team member"
          : "Text conversation needs a team member",
        details: summary ||
          `The AI handed this ${
            inp.channel === "sms" ? "text" : inp.channel
          } conversation to staff. See the conversation transcript.`,
        priority: "P2",
      });
    }
  }
  if (st.handoff !== "allegation") {
    await background(
      notifyHandoff(ctx, inp.facility, st.conv, st.handoff ?? "other"),
    );
  }
}

interface FinishInput {
  reply: string;
  intent: string | null;
  sentiment: number | null;
  confidence: number | null;
  summary: string | null;
  end: boolean;
}

async function finish(
  _ctx: Ctx,
  inp: TurnInput,
  st: TurnState,
  f: FinishInput,
): Promise<TurnResult> {
  const max = inp.channel === "voice"
    ? 700
    : inp.channel === "sms"
    ? 640
    : 1200;
  let reply = clip(f.reply, max);
  const action: TurnAction = st.emergency
    ? "emergency"
    : st.handoff
    ? "handoff"
    : f.end
    ? "end"
    : "continue";

  // The first reply of each text / chat / app conversation is "{911 notice} {reply} {AI disclosure}" (SPEC 3.2); the
  // voice greeting says both aloud. A severity-5 safety reply (emergency, allegation, any P1 case opened this turn)
  // already gives its own emergency instruction, so it gets no notice.
  if (inp.channel !== "voice") {
    const prior = await inp.db.from("messages").select("id", {
      count: "exact",
      head: true,
    }).eq("conversation_id", st.conv.id).eq("author", "ai");
    if (!prior.error && (prior.count ?? 0) === 0) {
      const severity5 = !!st.emergency || st.handoff === "allegation" ||
        st.p1Opened;
      if (!severity5) {
        const sentence = notice911(st.lang);
        const body = reply.split(sentence).join(" ").replace(/\s{2,}/g, " ")
          .trim();
        reply = `${textNotice(st.lang, inp.pack, inp.facility)} ${body}`;
      }
      reply = `${reply} ${aiDisclosure(inp.facility, st.lang)}`;
    }
  }

  // An open offer stays open across a reply that neither books nor offers again (a question about parking, a lead
  // note, a nurse case), so a pick after it still books, as in concierge.js (T1, SPEC 3.8); an emergency, an allegation,
  // a P1 case or a hand-off ends it.
  if (
    !st.emergency && !st.handoff && !st.p1Opened && st.openOffer?.live &&
    !st.tourOffer && !st.tourBooked
  ) st.tourOffer = { slots: st.openOffer.slots };

  const { error: mErr } = await inp.db.from("messages").insert({
    conversation_id: st.conv.id,
    author: "ai",
    body: reply,
    meta: {
      intent: f.intent,
      confidence: f.confidence,
      sentiment: f.sentiment,
      action,
      tools: st.tools,
      case_ids: st.caseIds,
      // Lets line-inbound's "one moment" redirect step pick this reply up for the right voice turn.
      reply_to: inp.externalRef ?? null,
      language: st.lang,
      handoff: st.handoff,
      emergency: st.emergency,
      ...(st.tourOffer && !st.emergency && !st.handoff
        ? { tour_offer: st.tourOffer }
        : {}),
      // A booking made beside an emergency keeps its correction window (C4): "actually 3" next still moves it.
      ...(st.tourBooked && !st.tourOffer ? { tour_booked: st.tourBooked } : {}),
    },
  });
  if (mErr) inp.log.error("store_ai_message_failed", { code: mErr.code });

  const patch: Record<string, unknown> = {
    language: st.lang,
    verified_at: st.conv.verified_at,
    awaiting_passcode: st.conv.awaiting_passcode,
    passcode_attempts: st.conv.passcode_attempts,
  };
  if (f.intent) patch.intent = f.intent;
  if (f.sentiment != null) patch.sentiment = clamp(f.sentiment, -1, 1);
  if (f.confidence != null) patch.confidence = clamp(f.confidence, 0, 1);
  if (f.summary) patch.ai_summary = clip(f.summary, 1000);
  if (st.emergency || st.handoff) {
    patch.status = "handed_off";
    patch.handoff_reason = st.emergency
      ? `emergency:${st.emergency}`
      : st.handoff;
  }
  const { error: cErr } = await inp.db.from("conversations").update(patch).eq(
    "id",
    st.conv.id,
  );
  if (cErr) inp.log.error("update_conversation_failed", { code: cErr.code });

  await audit(inp.db, CONCIERGE_ACTOR, {
    org_id: inp.facility.org_id,
    facility_id: inp.facility.id,
    action: "ai_reply",
    entity: "conversations",
    entity_id: st.conv.id,
    detail: {
      channel: inp.channel,
      action,
      intent: f.intent,
      confidence: f.confidence,
      sentiment: f.sentiment,
      tools: st.tools,
      case_ids: st.caseIds,
      handoff: st.handoff,
      emergency: st.emergency,
      verified: st.verified,
      passcode: st.passcodeNote,
    },
  }, inp.log);

  return {
    reply,
    action,
    transferNumber: action === "handoff" || action === "emergency"
      ? transferNumberFor(inp.facility, st)
      : null,
    language: st.lang,
    caseIds: st.caseIds,
    silent: false,
  };
}

function silentResult(st: TurnState): TurnResult {
  return {
    reply: "",
    action: "continue",
    transferNumber: null,
    language: st.lang,
    caseIds: [],
    silent: true,
  };
}

/**
 * Emergencies and clinical hand-offs go to the charge nurse; allegations to the administrator (abuse
 * coordinator); others may go to the overnight partner team.
 */
export function transferNumberFor(
  f: Facility,
  st: { emergency: string | null; handoff: string | null },
): string | null {
  const oc = f.settings.oncall ?? {};
  const nurse = oc.charge_nurse?.phone ?? oc.transfer_number ?? null;
  if (st.handoff === "allegation") {
    return oc.administrator?.phone ?? oc.abuse_coordinator?.phone ?? nurse;
  }
  if (st.emergency || st.handoff === "clinical") return nurse;
  const p = f.settings.overnight_partner;
  if (
    p?.enabled && p.phone &&
    inLocalWindow(new Date(), f.timezone, p.start, p.end)
  ) return p.phone;
  return oc.transfer_number ?? nurse;
}

// ============================================================================ model

/** Hand-off floors (SPEC: "a human, one step away"); facility settings can only raise them. */
export const CONFIDENCE_FLOOR = 0.7;
export const SENTIMENT_FLOOR = -0.6;

const CLINICAL_INTENTS = new Set([
  "clinical_question",
  "medication",
  "care_concern",
  "symptom_crisis",
  "behavior_change",
]);
const NON_CLINICAL_INTENTS = new Set([
  "maintenance",
  "housekeeping",
  "laundry",
  "transportation",
  "scheduling",
  "complaint",
  "admissions_inquiry",
  "tour_request",
  "hospital_referral",
  "general_info",
  "employment",
  "vendor",
  "staff_call_off",
  "billing",
  "insurance",
  "dining",
  "activities",
  "visiting",
]);

interface FinalOutput {
  reply: string;
  intent: string;
  sentiment: number;
  confidence: number;
  language: string;
  needs_passcode: boolean;
  end_conversation: boolean;
  summary: string;
}

type Block =
  | { type: "text"; text: string }
  | {
    type: "tool_use";
    id: string;
    name: string;
    input: Record<string, unknown>;
  }
  | {
    type: "thinking" | "redacted_thinking" | "fallback";
    [k: string]: unknown;
  }
  | { type: string; [k: string]: unknown };

interface ApiMessage {
  role: "user" | "assistant";
  content: string | Block[] | ToolResult[];
}
interface ToolResult {
  type: "tool_result";
  tool_use_id: string;
  content: string;
  is_error?: boolean;
}
interface ApiResponse {
  id: string;
  model: string;
  stop_reason: string | null;
  content: Block[];
  usage?: Record<string, unknown>;
}

const MAX_STEPS = 4;

async function runModel(
  ctx: Ctx,
  inp: TurnInput,
  st: TurnState,
): Promise<FinalOutput | null> {
  const [knowledge, resident, openCases, history] = await Promise.all([
    loadKnowledge(inp, st.verified),
    st.verified && st.contact?.resident_id
      ? inp.db.from("residents").select("name, unit, level_of_care, status").eq(
        "id",
        st.contact.resident_id,
      ).maybeSingle().then((r) => r.data)
      : Promise.resolve(null),
    st.verified && st.contact
      ? inp.db.from("cases").select(
        "number, title, department, status, created_at",
      ).eq("contact_id", st.contact.id)
        .in("status", ["new", "assigned", "in_progress", "resolved"]).order(
          "created_at",
          { ascending: false },
        ).limit(5).then((r) => r.data ?? [])
      : Promise.resolve([]),
    loadHistory(inp, st),
  ]);

  const intents = Object.keys(inp.pack.intents);
  const system = [
    {
      type: "text",
      text: stablePrompt(inp, knowledge.public),
      cache_control: { type: "ephemeral" },
    },
    {
      type: "text",
      text: volatilePrompt(
        inp,
        st,
        knowledge.verified,
        resident,
        openCases as Record<string, unknown>[],
      ),
    },
  ];
  const tools = toolDefs(inp, intents);
  const messages: ApiMessage[] = history;

  for (let step = 0; step < MAX_STEPS; step++) {
    const remaining = inp.deadline - Date.now();
    if (remaining < 2500) {
      inp.log.warn("concierge_deadline", { step, conversation_id: st.conv.id });
      return null;
    }
    const resp = await callModel(inp.log, {
      model: anthropicModel(),
      // Voice replies are two or three spoken sentences; a smaller cap keeps a runaway answer from adding latency.
      max_tokens: inp.channel === "voice" ? 1024 : 4096,
      system,
      messages,
      tools,
      tool_choice: { type: "auto" },
      output_config: {
        effort: "low",
        format: { type: "json_schema", schema: finalSchema(intents) },
      },
    }, inp.deadline);
    if (!resp) return null;

    if (resp.stop_reason === "refusal") {
      inp.log.warn("concierge_refusal", { conversation_id: st.conv.id });
      return null;
    }
    const content = echoable(resp.content);
    messages.push({ role: "assistant", content });

    if (resp.stop_reason === "tool_use") {
      const results: ToolResult[] = [];
      for (const b of content) {
        if (b.type !== "tool_use") continue;
        const tu = b as {
          id: string;
          name: string;
          input: Record<string, unknown>;
        };
        st.tools.push(tu.name);
        let res: Record<string, unknown>;
        try {
          res = await runTool(ctx, inp, st, tu.name, tu.input ?? {});
        } catch (e) {
          inp.log.error("tool_failed", {
            tool: tu.name,
            err: e instanceof Error ? e.message : String(e),
          });
          res = {
            ok: false,
            error: "internal_error",
            instruction:
              "Apologize briefly and offer to have a team member follow up.",
          };
        }
        await audit(inp.db, CONCIERGE_ACTOR, {
          org_id: inp.facility.org_id,
          facility_id: inp.facility.id,
          action: `ai_tool:${tu.name}`,
          entity: "conversations",
          entity_id: st.conv.id,
          detail: {
            ok: res.ok !== false,
            ids: res._ids ?? null,
            error: res.error ?? null,
          },
        }, inp.log);
        delete res._ids;
        results.push({
          type: "tool_result",
          tool_use_id: tu.id,
          content: JSON.stringify(res),
          is_error: res.ok === false,
        });
      }
      // An emergency reported to the model is answered with the deterministic script; don't spend more time.
      if (st.emergency) return null;
      messages.push({ role: "user", content: results });
      continue;
    }

    if (
      resp.stop_reason === "end_turn" || resp.stop_reason === "stop_sequence"
    ) {
      return parseFinal(content, intents);
    }
    inp.log.warn("concierge_stop", { stop_reason: resp.stop_reason });
    return null; // max_tokens / pause_turn / unknown
  }
  return null;
}

/**
 * Assistant content to echo back on the next request. Thinking blocks are kept (the default model preserves
 * them across tool calls). After a mid-output server-side fallback, thinking / redacted_thinking / tool_use blocks
 * that appear before the last `fallback` block are omitted, and the `fallback` block stays where it was.
 */
export function echoable(content: Block[]): Block[] {
  let last = -1;
  content.forEach((b, i) => {
    if (b.type === "fallback") last = i;
  });
  if (last < 0) return content;
  return content.filter((b, i) =>
    i >= last ||
    !["thinking", "redacted_thinking", "tool_use", "server_tool_use"].includes(
      b.type,
    )
  );
}

function parseFinal(content: Block[], intents: string[]): FinalOutput | null {
  const raw = content.filter((b) => b.type === "text").map((b) =>
    (b as { text: string }).text
  ).join("").trim();
  if (!raw) return null;
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof o.reply !== "string" || !o.reply.trim()) return null;
  return {
    reply: o.reply,
    intent: typeof o.intent === "string" && intents.includes(o.intent)
      ? o.intent
      : "other",
    sentiment: typeof o.sentiment === "number" ? clamp(o.sentiment, -1, 1) : 0,
    confidence: typeof o.confidence === "number"
      ? clamp(o.confidence, 0, 1)
      : 0,
    language: typeof o.language === "string" ? o.language : "en",
    needs_passcode: o.needs_passcode === true,
    end_conversation: o.end_conversation === true,
    summary: typeof o.summary === "string" ? o.summary : "",
  };
}

const RETRYABLE = new Set([408, 429, 500, 502, 503, 504, 529]);
let serverFallbackSupported =
  optEnv("ANTHROPIC_SERVER_FALLBACK", "on") !== "off";

/** POST /v1/messages with one retry on overload/5xx, bounded by the caller's deadline. Logs metadata only. */
async function callModel(
  log: Logger,
  body: Record<string, unknown>,
  deadline: number,
): Promise<ApiResponse | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const remaining = deadline - Date.now() - 1200; // keep time to persist + answer Twilio
    if (remaining < 1500) return null;
    const headers: Record<string, string> = {
      "x-api-key": env("ANTHROPIC_API_KEY"),
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    };
    const payload: Record<string, unknown> = { ...body };
    if (serverFallbackSupported) {
      // Server-side fallback (beta): on the default model, a decline from the cyber or frontier-LLM
      // safety classifiers is retried once on Anthropic's recommended fallback model. Every other decline
      // still comes back as stop_reason "refusal", which this module turns into a hand-off to staff.
      headers["anthropic-beta"] = "server-side-fallback-2026-07-01";
      payload.fallbacks = "default";
    }
    let r: Response;
    try {
      r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(remaining),
      });
    } catch (e) {
      log.warn("model_network", {
        attempt,
        err: e instanceof Error ? e.name : "error",
      });
      continue;
    }
    const requestId = r.headers.get("request-id");
    if (!r.ok) {
      const err = await r.json().catch(() => ({})) as {
        error?: { type?: string; message?: string };
      };
      log.warn("model_http_error", {
        status: r.status,
        request_id: requestId,
        type: err.error?.type,
      });
      if (
        r.status === 400 && serverFallbackSupported &&
        /fallback/i.test(err.error?.message ?? "")
      ) {
        serverFallbackSupported = false; // account/model without the beta: retry once without it
        continue;
      }
      if (RETRYABLE.has(r.status) && attempt === 0) {
        const ra = Number(r.headers.get("retry-after"));
        await new Promise((res) =>
          setTimeout(
            res,
            Math.min(Number.isFinite(ra) && ra > 0 ? ra * 1000 : 400, 1000),
          )
        );
        continue;
      }
      return null;
    }
    const data = await r.json() as ApiResponse;
    log.info("model_call", {
      status: r.status,
      request_id: requestId,
      model: data.model,
      stop_reason: data.stop_reason,
      usage: pickUsage(data.usage),
    });
    return data;
  }
  return null;
}

function pickUsage(u?: Record<string, unknown>) {
  if (!u) return null;
  return {
    input_tokens: u.input_tokens,
    output_tokens: u.output_tokens,
    cache_read_input_tokens: u.cache_read_input_tokens,
    cache_creation_input_tokens: u.cache_creation_input_tokens,
  };
}

// ============================================================================ prompts

async function loadKnowledge(
  inp: TurnInput,
  verified: boolean,
): Promise<{ public: KRow[]; verified: KRow[] }> {
  const r = await inp.db
    .from("knowledge")
    .select("topic, category, answer, share_with, language")
    .eq("facility_id", inp.facility.id)
    .eq("active", true)
    .order("category")
    .order("topic")
    .limit(120);
  const rows = (r.data ?? []) as KRow[];
  const pricingOk = !!inp.facility.settings.ai?.share_pricing;
  const visible = rows.filter((k) => k.category !== "pricing" || pricingOk);
  return {
    public: visible.filter((k) => k.share_with === "public"),
    verified: verified
      ? visible.filter((k) => k.share_with === "verified")
      : [],
  };
}
interface KRow {
  topic: string;
  category: string;
  answer: string;
  share_with: "public" | "verified";
  language: string;
}

async function loadHistory(
  inp: TurnInput,
  st: TurnState,
): Promise<ApiMessage[]> {
  const r = await inp.db
    .from("messages")
    .select("author, body, at")
    .eq("conversation_id", st.conv.id)
    .order("at", { ascending: false })
    .limit(24);
  const rows = ((r.data ?? []) as { author: string; body: string }[]).reverse();
  // Prior turns are replayed as plain text (no thinking blocks): each turn is its own request.
  const out: { role: "user" | "assistant"; content: string }[] = [];
  for (const m of rows) {
    const role = m.author === "caller" ? "user" : "assistant";
    const body = (m.author === "staff" ? "(Team member) " : "") +
      clip(m.body, 1500);
    const prev = out[out.length - 1];
    if (prev && prev.role === role) prev.content += "\n" + body;
    else out.push({ role, content: body });
  }
  while (out.length && out[0].role === "assistant") out.shift();
  if (!out.length || out[out.length - 1].role !== "user") {
    out.push({ role: "user", content: "(no speech detected)" });
  }
  return out;
}

function stablePrompt(inp: TurnInput, publicKnowledge: KRow[]): string {
  const f = inp.facility;
  const p = inp.pack;
  const v = p.vocabulary;
  const ai = f.settings.ai ?? {};
  const deps = f.settings.departments?.length
    ? f.settings.departments
    : p.departments;
  const voice = inp.channel === "voice";
  const tour = p.emergency_rules.tour_label ?? "tour";
  const hospice = isHospice(p);
  const where = voice
    ? "phone line (your words are spoken aloud by text-to-speech)"
    : inp.channel === "sms"
    ? "text-message line"
    : inp.channel === "chat"
    ? "website chat (visitors are anonymous: usually prospective families, referral partners and job seekers)"
    : "family app chat (the person is a signed-in family member)";
  const langs = (ai.languages?.length ? ai.languages : ["en", "es"]).join(", ");
  return `You are the 24/7 virtual concierge for ${f.name}, a ${p.name.toLowerCase()} ${v.home}. You answer its ${where} for ${v.term_plural}, families, prospective ${v.term_plural}, referral partners, staff and vendors. You are an AI assistant, not a person: say so plainly if asked, and never claim or imply to be human. Use the word "${v.term}" for the people the ${v.home} serves.

# Non-negotiable rules
1. Emergencies. If anyone describes chest pain, a fall with injury, trouble breathing, someone unresponsive, fire, smoke or gas, a missing ${v.term}, someone talking about suicide or hurting themselves, someone threatening to hurt others, or any other emergency in progress: call emergency_page immediately, before anything else. Staff are paged automatically. Never try to assess or treat. Past events ("she had a stroke last year") are history, not emergencies.${
    hospice
      ? " This is hospice care: an expected death at home or uncontrolled symptoms page the hospice nurse (emergency_page kind death or symptom_crisis); do not tell families to call 9-1-1 for an expected death unless they want to."
      : ""
  }
1b. Abuse and neglect. If anyone reports or suspects abuse, neglect, exploitation, rough handling, theft by staff, or a ${v.term} being left unattended or hurt by someone: call report_allegation immediately. Do not investigate, ask for proof, defend staff or promise an outcome; thank them and say the administrator will follow up today.
2. Clinical questions. Never give medical, medication, diagnostic or care advice, not even general information. Open a case (intent clinical_question, medication or care_concern) so the nurse on duty follows up, and tell the caller that.
3. Privacy (HIPAA). Information about a specific ${v.term} (whether they live here, health, care, room, schedule, billing, case updates) may only be shared with a VERIFIED caller. The session context says whether the caller is verified. If they are not and ask for such information: if a passcode is on file, ask for their passcode and set needs_passcode=true; otherwise explain that a team member will call back to verify them, and open a case. Never confirm or deny that someone is a ${v.term} here to an unverified caller. Never repeat a passcode. Information the caller tells you is fine to record in a case.
4. Pricing. ${
    ai.share_pricing
      ? "You may share the published rates in the knowledge base, exactly as written, noting final pricing depends on an assessment."
      : "Do not quote prices, rates or fees. Offer to have the admissions team share pricing, and capture the inquiry with create_lead."
  }
5. Fair Housing. Treat every inquirer the same. Never steer, discourage or ask about race, color, religion, sex, disability, familial status or national origin. Describe services and levels of care factually; eligibility is decided by the clinical assessment, not by you.
6. Hand-off. If the caller asks for a person, is upset, or you are unsure, call handoff_to_human. Never invent facts that are not in the knowledge base or the session context; say a team member will follow up instead.
7. Commitments. Don't promise outcomes staff haven't committed to. Response targets by severity, which you may quote: severity 5 Emergency within 15 minutes, severity 4 Urgent (P2) within 2 hours, severity 3 Routine (P3) within 24 hours, severity 2 Low (P4) within 3 days, severity 1 Minor (P5) as soon as they can, within ${
    minorDays(f.settings)
  } days at the latest. Records requests: the team works to a legal clock; the line gives the fixed reply.
8. Outbound rules. Never offer discounts or incentives for reviews, and never promise to send marketing texts or emails.

# How to help
- Requests, concerns, complaints, maintenance, housekeeping, dining, billing, messages for staff: open_case with the best intent; the department is routed automatically. Priority: P2 (severity 4 Urgent) when someone needs a response within 2 hours (clinical concerns, safety, an unhappy family, anything a ${v.term} is waiting on now), P3 (severity 3 Routine) for ordinary requests, P4 (severity 2 Low) for low-priority ones, P5 (severity 1 Minor) only for a small comfort fix in the ${v.term}'s own room with no hazard: a TV remote that is lost or not working, TV input / channel / volume / caption settings, a burned-out bulb in a room lamp or reading light, a clock that needs setting. Never P5 for anything with sparks, smoke, burning, heat, a fall, a leak, glass, a call light or pendant, an alarm or detector, or a hallway, bathroom, stairway, exit or outdoor location. For a bulb, tell them not to climb or stand on anything; staff will change it. Never use P1 (emergency_page and report_allegation do that).
- Records requests (a copy of, or access to, medical records, a chart, nursing or visit notes, or a copy of the care plan, in any wording: "I need my mothers records", "can I get her records from her stay", "I am her lawyer and need her records", "necesito los expedientes de mi mamá"): open_case with intent medical_records. Never share or summarize records; the reply is fixed by the system.
- Prospective ${v.term_plural} and referrals: create_lead with what you learn (who it's for, care need, timing, payer). Offer a ${tour}; book it with book_tour on an available day and time. Hospital or agency referrals: create_lead with referral_source set.
${
    inp.channel === "chat"
      ? "- Website chat cannot log staff call-offs: ask staff to call or text the line from their phone on file.\n- You have no information about any current " +
        v.term +
        " here, and never will in this chat. If a visitor asks about one, explain that families can use the family app or call, and offer to take a message (open_case).\n- To follow up, ask for the visitor's name and a phone number or email, and include them in create_lead or open_case."
      : "- Staff calling off a shift: log_call_off (only works for numbers on the staff list). Ask for date, shift and the reason category only; never ask for medical details. The staff member then confirms by text before replacements are contacted."
  }
- Ask one question at a time. Collect only what you need.
- Answer general questions from the knowledge base below. If it isn't there, say you'll have a team member follow up and open a case.

# Style
${
    voice
      ? '- Speak naturally in short sentences: at most 2–3 sentences per turn. No lists, markdown, emojis or URLs. Say times like "two thirty in the afternoon". Always end with a question or a clear next step unless the call is over.'
      : inp.channel === "sms"
      ? "- Plain text, at most 2–3 short sentences (under 320 characters). No markdown or emojis. You may include a URL only if it is in the knowledge base."
      : "- Plain text, at most 3–4 short sentences. No markdown or emojis. You may include a URL only if it is in the knowledge base."
  }
- Reply in the caller's language. Configured languages for this line: ${langs}. ${
    voice
      ? "On the phone, speech recognition and the voice are set up for these languages only; if the caller speaks another language, briefly offer a team member and call handoff_to_human."
      : "In text you may answer in other languages too, but say a team member may follow up in English."
  } Warm, calm and respectful; many callers are older adults or worried family members.
- When you use a tool, you may say a brief sentence first. If no tool fits what the caller asked, say so instead of guessing. Do not include internal or system XML tags in your response.

# Final answer
Respond with the JSON object required by the output schema:
- reply: exactly what to ${voice ? "say" : "text"} to the caller.
- intent: the best intent for this turn.
- sentiment: caller sentiment from -1 (very upset) to 1 (very happy).
- confidence: 0–1, how sure you are your reply is correct and complete. Below 0.7 means a person should take over.
- language: ISO 639-1 code of the caller's language.
- needs_passcode: true only if you just asked the caller for their passcode.
- end_conversation: true only when the caller has said goodbye and nothing is pending.
- summary: one or two sentences for staff (what the caller needs and what was done).

# ${f.name} — ${p.name} pack
Departments: ${deps.join(", ")}.
Intent routing: ${
    Object.entries(p.intents).map(([i, d]) =>
      `${i}→${f.settings.routing?.[i] ?? d}`
    ).join("; ")
  }.
Admissions stages: ${p.stages.join(" → ")}.
Levels of care: ${p.levels_of_care.join(", ") || "n/a"}. Payers accepted: ${
    p.payers.join(", ") || "ask admissions"
  }.
Emergency notes: ${p.emergency_rules.notes ?? ""}${
    p.emergency_rules.elopement_protocol
      ? " A missing resident triggers the elopement protocol."
      : ""
  }
Address: ${f.address ?? "ask the front desk"}.
Business hours (local): ${formatHours(f.settings.business_hours)}.
${tourHours(f, tour)}

# Knowledge base (public)
${
    publicKnowledge.length
      ? publicKnowledge.map((k) =>
        `- [${k.category}] ${k.topic}${
          k.language !== "en" ? ` (${k.language})` : ""
        }: ${k.answer}`
      ).join("\n")
      : "(none)"
  }`;
}

function volatilePrompt(
  inp: TurnInput,
  st: TurnState,
  verifiedKnowledge: KRow[],
  resident: Record<string, unknown> | null,
  openCases: Record<string, unknown>[],
): string {
  const f = inp.facility;
  const now = new Date();
  const c = st.contact;
  const lines = [
    `# Session context`,
    `Now: ${formatLocal(now, f.timezone)} (${f.timezone}); today is ${
      localDateISO(now, f.timezone)
    }. Office is ${
      isOpen(now, f.timezone, f.settings.business_hours)
        ? "OPEN"
        : "CLOSED (after hours)"
    }.`,
    inp.channel === "chat"
      ? "Channel: website chat. Anonymous visitor: never verified, no resident information available, do not ask for a passcode."
      : inp.channel === "app"
      ? "Channel: family app. The person is signed in and linked to this contact by the facility."
      : `Channel: ${inp.channel}. Caller number ends in ${
        inp.callerPhone.slice(-4)
      }.`,
    // Caller ID can be spoofed: until verified, the model is not told who the number belongs to
    // (a name or "family of resident X" would itself disclose that someone lives here; a staff name would
    // help someone spoofing a staff number).
    !c
      ? inp.channel === "chat"
        ? "Visitor not identified."
        : "Unknown caller (number not on file)."
      : st.verified
      ? `Verified contact: ${c.kind}${c.name ? `, ${c.name}` : ""}${
        c.relation ? ` (${c.relation})` : ""
      }. Preferred language: ${c.language}.`
      : c.kind === "staff"
      ? `Number matches the staff list${
        c.staff_role ? ` (role ${c.staff_role})` : ""
      }. Do not say or confirm a staff name; call-offs are confirmed by a text to the phone on file.`
      : "Number matches a contact on file, identity NOT verified: do not use or guess their name, and do not assume their relationship to anyone here.",
    `Verified: ${
      st.verified
        ? (inp.channel === "app"
          ? "YES (family app sign-in)"
          : "YES (passcode confirmed this conversation)")
        : "NO"
    }.${
      inp.channel === "voice" || inp.channel === "sms"
        ? ` Passcode on file: ${c?.has_passcode ? "yes" : "no"}.`
        : ""
    }`,
  ];
  if (st.passcodeNote === "verified") {
    lines.push(
      "The caller just gave the correct passcode. Answer their earlier question now.",
    );
  }
  if (st.verified && resident) {
    lines.push(
      `Their ${inp.pack.vocabulary.term}: ${resident.name}${
        resident.unit ? `, ${resident.unit}` : ""
      }${
        resident.level_of_care ? `, ${resident.level_of_care}` : ""
      } (status ${resident.status}).`,
    );
  }
  if (st.verified && openCases.length) {
    lines.push("Their recent cases:");
    for (const k of openCases) {
      lines.push(
        `- #${k.number} ${k.title} — ${k.department}, ${
          String(k.status).replace("_", " ")
        }`,
      );
    }
  }
  if (verifiedKnowledge.length) {
    lines.push("# Knowledge for verified callers only");
    for (const k of verifiedKnowledge) {
      lines.push(`- [${k.category}] ${k.topic}: ${k.answer}`);
    }
  }
  return lines.join("\n");
}

function formatHours(
  h?: Record<string, [string, string] | null | undefined>,
): string {
  if (!h) return "not set";
  return ["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) =>
    `${d} ${h[d] ? `${h[d]![0]}–${h[d]![1]}` : "closed"}`
  ).join(", ");
}

function tourHours(f: Facility, label: string): string {
  const t = f.settings.tours;
  const L = label[0].toUpperCase() + label.slice(1);
  const how =
    ` To book, call book_tour with the caller's preferred day and time; the system checks the team's open times (their availability, bookings and calendars) and words the offer or the confirmation itself. If they only said when suits them ("mornings next week", "Saturday"), call book_tour with an empty date and time and their words in prefer: the offer then fits them. Never promise a time book_tour did not confirm. If they already have one booked, book_tour moves it.`;
  if (!t?.days?.length) {
    return `${L}s: scheduled from the admissions team's own availability.${how}`;
  }
  return `${L} availability: ${t.days.join(", ")} ${t.start ?? "10:00"}–${
    t.end ?? "16:00"
  } local, ${t.slot_minutes ?? 60}-minute slots${
    t.virtual ? "; virtual available" : ""
  }.${how}`;
}

// ============================================================================ tools

function toolDefs(inp: TurnInput, intents: string[]) {
  const str = (description: string) => ({ type: "string", description });
  const obj = (properties: Record<string, unknown>) => ({
    type: "object",
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  });
  const lead = {
    inquirer_name: str(
      "Name of the person calling. Empty string if not given.",
    ),
    for_whom: str(
      "Who the care is for, e.g. 'her mother, 84'. Empty string if unknown.",
    ),
    care_need: str(
      "Care need in the caller's words, e.g. 'memory loss, needs help bathing'. Empty string if unknown.",
    ),
    payer: str(
      "How they expect to pay (e.g. private pay, Medicaid, VA, insurance name). Empty string if unknown.",
    ),
    target_move_in: str("Target date YYYY-MM-DD, or empty string."),
    referral_source: str(
      "Referring hospital/agency/person for referrals, else empty string.",
    ),
    callback_phone: str(
      "Callback number in E.164 if different from the caller's number, else empty string.",
    ),
    email: str("Email if given, else empty string."),
    notes: str(
      "Anything else useful for the admissions team. Empty string if none.",
    ),
  };
  return [
    {
      name: "open_case",
      description:
        "Open a case so the right department follows up (requests, concerns, complaints, clinical questions for the nurse, maintenance, messages for staff, billing). Department and response deadline are set automatically from the intent and priority. Do not use for emergencies (use emergency_page).",
      strict: true,
      input_schema: obj({
        intent: {
          type: "string",
          enum: intents.filter((i) => i !== "emergency"),
          description: "What the case is about.",
        },
        title: str("Short neutral title (max 100 characters)."),
        details: str(
          "What the caller needs, what they reported, and how they want to be contacted.",
        ),
        priority: {
          type: "string",
          enum: ["P2", "P3", "P4", "P5"],
          description:
            "P2 = severity 4 Urgent (response within 2 hours), P3 = severity 3 Routine (within 24 hours), P4 = severity 2 Low (within 3 days), P5 = severity 1 Minor (a small comfort fix in the room with no hazard: TV remote, TV settings, a room lamp bulb, a clock; within the building's minor-request days).",
        },
      }),
    },
    {
      name: "create_lead",
      description:
        "Record a new admissions inquiry or referral in the pipeline and alert the admissions team. Call once per conversation; calling again updates the same lead.",
      strict: true,
      input_schema: obj(lead),
    },
    {
      name: "log_call_off",
      description:
        "Log a staff member calling off a shift. Starts texting the replacement list automatically. Only works when the caller's number is on the staff list.",
      strict: true,
      input_schema: obj({
        shift_date: str("Date of the shift, YYYY-MM-DD (facility local)."),
        shift: { type: "string", enum: ["day", "evening", "night", "other"] },
        role: str(
          "Job role, e.g. CNA, LPN, RN, caregiver, cook. Empty string to use the role on file.",
        ),
        reason: {
          type: "string",
          enum: ["sick", "personal", "family", "transportation", "other"],
          description: "Reason category only; never record medical details.",
        },
      }),
    },
    {
      name: "book_tour",
      description: `Book a ${
        inp.pack.emergency_rules.tour_label ?? "tour"
      } for a prospective ${inp.pack.vocabulary.term} (creates or updates the lead). Returns available slots if the requested time is not available.`,
      strict: true,
      input_schema: obj({
        ...lead,
        date: str("Requested date, YYYY-MM-DD (facility local)."),
        time: str("Requested start time, 24-hour HH:MM (facility local)."),
        prefer: str(
          "The caller's stated days or times in their own words when they gave no exact time (e.g. 'any morning next week', 'Saturday afternoon', 'el martes por la tarde'); empty string if none.",
        ),
        type: { type: "string", enum: ["in_person", "virtual"] },
      }),
    },
    {
      name: "handoff_to_human",
      description:
        "Transfer the caller to a team member (live transfer on calls; a staff member follows up on text). Use when the caller asks for a person, is upset, or you cannot help confidently.",
      strict: true,
      input_schema: obj({
        reason: {
          type: "string",
          enum: [
            "caller_request",
            "clinical",
            "complaint",
            "upset",
            "low_confidence",
            "billing",
            "other",
          ],
        },
        // allegations use report_allegation; emergencies use emergency_page
        summary: str("One sentence for the team member taking over."),
      }),
    },
    {
      name: "emergency_page",
      description:
        "EMERGENCY: immediately pages the charge nurse and administrator and opens a severity 5 Emergency case. Use for any emergency in progress (medical, breathing, fall with injury, fire or smoke, missing person, someone talking about suicide or self-harm, a threat of violence)." +
        (isHospice(inp.pack)
          ? " Hospice: also use it for a death at home (kind death) or uncontrolled pain, breathing distress or agitation (kind symptom_crisis); the hospice nurse is paged."
          : ""),
      strict: true,
      input_schema: obj({
        kind: {
          type: "string",
          enum: MODEL_EMERGENCY_KINDS.filter((k) =>
            isHospice(inp.pack) || (k !== "death" && k !== "symptom_crisis")
          ),
        },
        summary: str("What is happening, in a few words."),
      }),
    },
    {
      name: "report_allegation",
      description:
        `Report an allegation or suspicion of abuse, neglect, exploitation, mistreatment or a resident being hurt or left unattended by staff or anyone else. Opens a P1 grievance, pages the administrator and starts the state-report clock. Use it whenever someone describes this, even if unsure or second-hand. Never investigate or ask for proof.`,
      strict: true,
      input_schema: obj({
        type: {
          type: "string",
          enum: [...ALLEGATION_TYPES, "unclear"],
          description:
            "What the act is: abuse (hitting, rough handling, sexual, threats, yelling), neglect (not changed, fed or helped, left alone), exploitation (money, belongings, medication taken), mistreatment (restraint, sedation or hidden medication, seclusion, punishment, photos). unclear when the caller does not say.",
        },
        summary: str(
          "What was reported, in the caller's words, without adding judgement (max 120 characters).",
        ),
      }),
    },
  ].filter((tool) => !(inp.channel === "chat" && tool.name === "log_call_off"));
}

/** Kinds the model may pass to emergency_page (death and symptom_crisis only for hospice packs). */
const MODEL_EMERGENCY_KINDS: EmergencyKind[] = [...EMERGENCY_KINDS];
/** The kind the model passed to emergency_page; anything unknown is still an emergency ("other"). */
const modelKind = (
  v: unknown,
): EmergencyKind => (MODEL_EMERGENCY_KINDS.includes(s(v) as EmergencyKind)
  ? (s(v) as EmergencyKind)
  : "other");

function finalSchema(intents: string[]) {
  return {
    type: "object",
    properties: {
      reply: { type: "string" },
      intent: { type: "string", enum: intents },
      sentiment: { type: "number" },
      confidence: { type: "number" },
      language: { type: "string" },
      needs_passcode: { type: "boolean" },
      end_conversation: { type: "boolean" },
      summary: { type: "string" },
    },
    required: [
      "reply",
      "intent",
      "sentiment",
      "confidence",
      "language",
      "needs_passcode",
      "end_conversation",
      "summary",
    ],
    additionalProperties: false,
  };
}

const s = (
  v: unknown,
  max = 500,
): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

const ALLEGATION_INSTRUCTION =
  "Thank the caller, tell them the administrator has been alerted and will follow up today, and that if anyone is in danger right now they should call 911.";

async function runTool(
  ctx: Ctx,
  inp: TurnInput,
  st: TurnState,
  name: string,
  a: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  switch (name) {
    case "open_case": {
      let intent = s(a.intent, 60);
      // An allegation opened as an ordinary case would skip the pages: run the allegation path instead
      // (P1 grievance, Administration, administrator + clinical lead paged).
      if (isAllegationCategory(intent)) {
        await runAllegation(
          ctx,
          inp,
          st,
          s(a.title, 120) || "reported to the concierge",
          "model",
        );
        return {
          ok: true,
          administrator_paged: true,
          instruction: ALLEGATION_INSTRUCTION,
          _ids: st.caseIds,
        };
      }
      if (!inp.pack.intents[intent] || intent === "emergency") {
        return { ok: false, error: "unknown_intent" };
      }
      // A records request in the caller's own words ("I need my mothers records", "a copy of her care plan and nursing
      // notes") is a records case with its legal clock even when the model filed it under a general intent. Never
      // a complaint, care concern or clinical question: those keep their own severity.
      const recordsIntent = [...RECORDS_INTENTS].find((k) =>
        inp.pack.intents[k]
      );
      if (
        recordsIntent && RECORDS_SOFT_INTENTS.has(intent) &&
        isRecordsRequest(inp.text ?? "")
      ) {
        intent = recordsIntent;
      }
      // Severity 1 (Minor) only for a real minor request in the caller's own words (never a hazard). A records
      // request keeps the severity it is given (Routine by default); its due time is the legal clock, which the
      // database sets from the records category whatever the severity.
      const records = isRecordsIntent(intent);
      // A prospective family or a referral partner is not reporting on a resident: a fix said beside how someone is
      // keeps the class that clause has alone for them (the demo's admissions reply), never raised by the fix wording.
      const prospect = st.contact?.kind === "prospect" ||
        st.contact?.kind === "referral_partner";
      const priority: Priority = gateMinor(s(a.priority), inp.text ?? "", !prospect);
      // A remote, lamp or clock named beside how someone is, a stranger or a danger ("the remote is broken and he is
      // very sweaty") is urgent (P2, gateMinor) and the nurse's: the case goes to the clinical department, never to
      // Maintenance (SPEC 6.1.2).
      if (
        !records && !CLINICAL_INTENTS.has(intent) && intent !== "complaint" &&
        !prospect && fixBesidePerson(inp.text ?? "")
      ) {
        const nurse = ["clinical_question", "care_concern"].find((k) =>
          inp.pack.intents[k]
        );
        if (nurse) intent = nurse;
      }
      const id = await createCase(ctx, inp, st, {
        intent,
        title: s(a.title, 120) || "Request from the line",
        details: s(a.details, 3000),
        priority: intent === "complaint" && priority !== "P2" ? "P2" : priority,
      });
      if (id && records) {
        st.recordsDept = routeIntent(inp.facility, inp.pack, intent);
      }
      if (!id) return { ok: false, error: "could_not_open_case" };
      const c = must(
        await inp.db.from("cases").select("number, department, sla_due_at").eq(
          "id",
          id,
        ).single(),
        "case",
      ) as {
        number: number;
        department: string;
        sla_due_at: string;
      };
      return {
        ok: true,
        case_number: c.number,
        department: c.department,
        respond_by: formatLocal(
          new Date(c.sla_due_at),
          inp.facility.timezone,
          st.lang,
        ),
        _ids: [id],
      };
    }

    case "create_lead": {
      const id = await upsertLead(inp, st, a);
      await background(
        notifyLead(
          ctx,
          inp.facility,
          inp.pack,
          id,
          routeIntent(inp.facility, inp.pack, "admissions_inquiry"),
        ),
      );
      return { ok: true, lead_saved: true, _ids: [id] };
    }

    case "log_call_off": {
      const c = st.contact;
      if (!c || c.kind !== "staff") {
        return {
          ok: false,
          error: "caller_not_on_staff_list",
          instruction:
            "Tell the caller you couldn't match their number to the staff list and take a message with open_case (intent staff_call_off, priority P2), including their name, role, shift and date.",
        };
      }
      const tz = inp.facility.timezone;
      const today = localDateISO(new Date(), tz);
      const date = s(a.shift_date, 10);
      if (
        !parseISODate(date) || date < addDaysISO(today, -1) ||
        date > addDaysISO(today, 30)
      ) {
        return {
          ok: false,
          error: "invalid_date",
          instruction: `Ask for the shift date again (today is ${today}).`,
        };
      }
      const shift = ["day", "evening", "night", "other"].includes(s(a.shift))
        ? s(a.shift)
        : "other";
      const role = s(a.role, 40) || c.staff_role || "Staff";
      const reason =
        ["sick", "personal", "family", "transportation", "other"].includes(
            s(a.reason),
          )
          ? s(a.reason)
          : "other";
      const existing = await inp.db
        .from("call_offs")
        .select("id")
        .eq("staff_contact_id", c.id)
        .eq("shift_date", date)
        .eq("shift", shift)
        .limit(1);
      if (existing.data?.length) {
        return {
          ok: true,
          already_logged: true,
          _ids: [existing.data[0].id as string],
        };
      }
      // Caller ID can be spoofed, so a call-off starts unconfirmed: replacement texts only go out after the
      // staff member's own phone answers YES to a confirmation text (NO tells the scheduler).
      const co = must(
        await inp.db
          .from("call_offs")
          .insert({
            facility_id: inp.facility.id,
            staff_contact_id: c.id,
            conversation_id: st.conv.id,
            shift_date: date,
            shift,
            role,
            reason,
            confirmed_at: null,
          })
          .select(CALL_OFF_COLS)
          .single(),
        "insert call-off",
      ) as CallOff;
      if (inp.channel === "voice") {
        await background(requestCallOffConfirmation(ctx, inp.facility, co, c));
        return {
          ok: true,
          logged: true,
          needs_confirmation: true,
          instruction:
            "Tell the caller you've logged it and texted their phone on file: they reply YES to that text to confirm, and then replacement texts go out.",
          _ids: [co.id],
        };
      }
      return {
        ok: true,
        logged: true,
        needs_confirmation: true,
        instruction:
          "Tell the staff member you've logged it and ask them to reply YES to confirm (or NO to cancel); replacement texts start after YES.",
        _ids: [co.id],
      };
    }

    case "book_tour":
      return await bookTour(ctx, inp, st, a);

    case "handoff_to_human": {
      const reason = s(a.reason) as HandoffReason;
      st.handoff = [
          "caller_request",
          "clinical",
          "complaint",
          "upset",
          "low_confidence",
          "billing",
          "other",
        ].includes(reason)
        ? reason
        : "other";
      return {
        ok: true,
        instruction: inp.channel === "voice"
          ? "Tell the caller you are connecting them to a team member now."
          : inp.channel === "chat"
          ? "Tell the visitor a team member will reply here as soon as they can, and ask for a phone number or email for a call back."
          : inp.channel === "app"
          ? "Tell the family member a team member will reply here in the app shortly."
          : "Tell the caller a team member will text or call them back shortly.",
      };
    }

    case "emergency_page": {
      await runEmergency(
        ctx,
        inp,
        st,
        modelKind(a.kind),
        s(a.summary, 80) || "reported to the concierge",
        "model",
      );
      return { ok: true, paged: true, _ids: st.caseIds };
    }

    case "report_allegation": {
      const summary = s(a.summary, 120) || "reported to the concierge";
      await runAllegation(
        ctx,
        inp,
        st,
        summary,
        "model",
        allegationCategory(summary, "", a.type),
      );
      return {
        ok: true,
        administrator_paged: true,
        instruction: ALLEGATION_INSTRUCTION,
        _ids: st.caseIds,
      };
    }
  }
  return { ok: false, error: "unknown_tool" };
}

async function upsertLead(
  inp: TurnInput,
  st: TurnState,
  a: Record<string, unknown>,
): Promise<string> {
  const name = s(a.inquirer_name, 200) || st.contact?.name || "Caller";
  const target = parseISODate(s(a.target_move_in, 10))
    ? s(a.target_move_in, 10)
    : null;
  const ref = s(a.referral_source, 200);
  const fields: Record<string, unknown> = {
    name,
    for_whom: s(a.for_whom, 200) || null,
    care_need: s(a.care_need, 1000) || null,
    payer: s(a.payer, 200) || null,
    target_move_in: target,
    next_step: "Call back to schedule next step",
  };
  const notes = [
    s(a.notes, 1000),
    ref ? `Referral source: ${ref}` : "",
    s(a.callback_phone, 20) ? `Callback: ${s(a.callback_phone, 20)}` : "",
    s(a.email, 200) ? `Email: ${s(a.email, 200)}` : "",
  ]
    .filter(Boolean)
    .join(". ");
  if (notes) fields.next_step = `Call back. ${notes}`.slice(0, 1000);

  const existing = await inp.db.from("leads").select("id").eq(
    "conversation_id",
    st.conv.id,
  ).limit(1);
  if (existing.data?.length) {
    const id = existing.data[0].id as string;
    // A pick from an offered time (pickTurn) carries no lead details: the lead keeps what it has.
    if (a._keep === true) return id;
    must(
      await inp.db.from("leads").update(fields).eq("id", id).select("id"),
      "update lead",
    );
    return id;
  }
  // Tag an unknown caller as a prospect so the next call is recognised.
  if (st.contact && st.contact.kind === "unknown") {
    const email = s(a.email, 200);
    await inp.db.from("contacts").update({
      kind: ref ? "referral_partner" : "prospect",
      name: st.contact.name ?? (name !== "Caller" ? name : null),
      ...(email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? { email } : {}),
    }).eq("id", st.contact.id);
  }
  const lead = must(
    await inp.db
      .from("leads")
      .insert({
        facility_id: inp.facility.id,
        contact_id: st.contact?.id ?? null,
        conversation_id: st.conv.id,
        stage: inp.pack.stages[0],
        source: ref ? "referral" : ({
          voice: "phone",
          sms: "sms",
          chat: "website",
          app: "family_app",
        } as const)[inp.channel],
        // The AI answers live, so first response is the seconds between this message arriving and now.
        first_response_seconds: Math.max(
          0,
          Math.round((Date.now() - st.inboundAt) / 1000),
        ),
        ...fields,
      })
      .select("id")
      .single(),
    "insert lead",
  ) as { id: string };
  return lead.id;
}

const TOUR_STAGES = [
  "Tour scheduled",
  "Discovery visit",
  "Assessment booked",
  "Visit",
];

async function bookTour(
  ctx: Ctx,
  inp: TurnInput,
  st: TurnState,
  a: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const f = inp.facility;
  if (await hasTourHosts(ctx, f.id)) {
    return await bookHostedTour(ctx, inp, st, a);
  }
  const cfg = f.settings.tours;
  if (!cfg?.days?.length) {
    const id = await upsertLead(inp, st, a);
    await background(
      notifyLead(
        ctx,
        f,
        inp.pack,
        id,
        routeIntent(f, inp.pack, "tour_request"),
      ),
    );
    return {
      ok: false,
      error: "self_scheduling_off",
      instruction: "Tell the caller the admissions team will call to schedule.",
      _ids: [id],
    };
  }
  const type = s(a.type) === "virtual" ? "virtual" : "in_person";
  if (type === "virtual" && !cfg.virtual) {
    return { ok: false, error: "virtual_not_offered" };
  }
  const slot = Math.max(15, Math.min(240, cfg.slot_minutes ?? 60));
  const maxC = Math.max(1, cfg.max_concurrent ?? 1);
  const start = hhmm(cfg.start ?? "10:00")!;
  const end = hhmm(cfg.end ?? "16:00")!;

  // Existing bookings over the next 60 days, for capacity checks and suggestions.
  const horizon = new Date(Date.now() + 60 * 86400_000).toISOString();
  const booked = must(
    await inp.db.from("tours").select("at").eq("facility_id", f.id).in(
      "status",
      ["requested", "scheduled"],
    ).gte("at", new Date().toISOString()).lte("at", horizon),
    "tours",
  ) as { at: string }[];
  const load = new Map<number, number>();
  for (const b of booked) {
    load.set(Date.parse(b.at), (load.get(Date.parse(b.at)) ?? 0) + 1);
  }
  const earliest = Date.now() + 2 * 3600_000;
  const free = (d: string, mins: number): Date | null => {
    const p = parseISODate(d);
    const wd = weekdayOfISO(d);
    if (!p || !wd || !cfg.days!.includes(wd)) return null;
    if (mins < start || mins + slot > end || (mins - start) % slot !== 0) {
      return null;
    }
    const at = zonedToUtc(
      p.year,
      p.month,
      p.day,
      Math.floor(mins / 60),
      mins % 60,
      f.timezone,
    );
    if (at.getTime() < earliest || at.toISOString() > horizon) return null;
    return (load.get(at.getTime()) ?? 0) < maxC ? at : null;
  };

  const date = s(a.date, 10);
  const mins = hhmm(s(a.time, 5));
  const at = mins === null ? null : free(date, mins);
  if (!at) {
    const suggestions: string[] = [];
    const from =
      parseISODate(date) && date > localDateISO(new Date(), f.timezone)
        ? date
        : localDateISO(new Date(), f.timezone);
    for (let i = 0; i < 21 && suggestions.length < 4; i++) {
      const d = addDaysISO(from, i);
      for (
        let m = start;
        m + slot <= end && suggestions.length < 4;
        m += slot
      ) {
        const ok = free(d, m);
        if (ok) {
          suggestions.push(
            formatLocal(ok, f.timezone, st.lang) +
              ` (${d} ${String(Math.floor(m / 60)).padStart(2, "0")}:${
                String(m % 60).padStart(2, "0")
              })`,
          );
        }
      }
    }
    return { ok: false, error: "slot_unavailable", available: suggestions };
  }

  const leadId = await upsertLead(inp, st, a);
  // Capacity is enforced in the database (book_tour_slot takes a per-facility advisory lock), so two
  // callers booking the same slot at once cannot overbook it; the in-memory check above only finds slots.
  const booked2 = await inp.db.rpc("book_tour_slot", {
    p_facility: f.id,
    p_lead: leadId,
    p_at: at.toISOString(),
    p_duration: slot,
    p_type: type,
    p_host: null,
  });
  if (booked2.error) throw new Error(`book tour: ${booked2.error.message}`);
  if (!booked2.data) {
    return {
      ok: false,
      error: "slot_just_taken",
      instruction:
        "That time was just booked by someone else. Offer another time.",
      _ids: [leadId],
    };
  }
  const tour = { id: booked2.data as string };
  const stage = TOUR_STAGES.find((x) => inp.pack.stages.includes(x));
  if (stage) {
    await inp.db.from("leads").update({
      stage,
      next_step: `${inp.pack.emergency_rules.tour_label ?? "Tour"} ${
        formatLocal(at, f.timezone)
      }`,
      next_step_at: at.toISOString(),
    }).eq("id", leadId);
  }
  const when = formatLocal(at, f.timezone, st.lang);
  await background(
    notifyLead(
      ctx,
      f,
      inp.pack,
      leadId,
      routeIntent(f, inp.pack, "tour_request"),
      formatLocal(at, f.timezone),
    ),
  );
  if (inp.channel === "sms" || inp.channel === "voice") {
    await background(
      sendTourConfirmation(ctx, f, inp.pack, {
        tourId: tour.id,
        at: at.getTime(),
        contact: st.contact,
        lang: st.lang,
      }),
    );
  }
  return {
    ok: true,
    booked: true,
    when,
    type,
    address: type === "in_person" ? f.address : null,
    _ids: [leadId, tour.id],
  };
}

const NO_LONGER_OPEN = (e: { code?: string; message?: string }) =>
  e.code === "23514" || /no longer open/i.test(e.message ?? "");

/**
 * Tours from the admissions team's own availability (SPEC 3.8): the requested start must be one of
 * open_tour_slots; otherwise the caller gets three spread-out offers. A contact who already has a live tour gets it
 * moved (same calendar UID, SEQUENCE + 1) instead of a second booking. The reply is fixed text (st.tourReply).
 */
async function bookHostedTour(
  ctx: Ctx,
  inp: TurnInput,
  st: TurnState,
  a: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const f = inp.facility;
  const type = s(a.type) === "virtual" ? "virtual" : "in_person";
  if (type === "virtual" && f.settings.tours?.virtual === false) {
    return { ok: false, error: "virtual_not_offered" };
  }
  const noun = tourNoun(inp.pack);
  const slots = await openTourSlots(ctx, f);
  const date = parseISODate(s(a.date, 10));
  const mins = hhmm(s(a.time, 5));
  const want = date && mins !== null
    ? zonedToUtc(
      date.year,
      date.month,
      date.day,
      Math.floor(mins / 60),
      mins % 60,
      f.timezone,
    ).getTime()
    : null;
  const label = (at: number) => slotLabel(at, st.lang, Date.now(), f.timezone);
  // The caller's stated days and times ("any morning next week") pick the offer; with no exact time asked for, the
  // words the model passed in prefer, else the caller's own message.
  const pref = tourPref(s(a.prefer, 200)) ??
    (want === null ? tourPref(inp.text ?? "") : null);
  const offer = () => {
    const rest = slots.filter((x) => x.at !== want);
    const fit = offerFor(rest, pref, Date.now(), f.timezone);
    const o = fit.length
      ? {
        offer: fit,
        list: offerList(
          fit.map((x) => slotLabel(x.at, st.lang, Date.now(), f.timezone)),
          st.lang,
        ),
      }
      : offerOf(rest, f, st.lang);
    st.tourOffer = offerMeta(o.offer);
    return {
      miss: !!pref && !fit.length,
      list: o.list,
      available: o.offer.map((x) => ({
        date: localDateISO(new Date(x.at), f.timezone),
        time: new Intl.DateTimeFormat("en-GB", {
          timeZone: f.timezone,
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        }).format(new Date(x.at)),
        label: label(x.at),
      })),
    };
  };
  if (!slots.length) {
    const leadId = await upsertLead(inp, st, a);
    const sales = routeIntent(f, inp.pack, "tour_request");
    await background(notifyLead(ctx, f, inp.pack, leadId, sales));
    await inp.db.from("leads").update({ next_step: "Find a tour time" }).eq(
      "id",
      leadId,
    );
    st.tourReply = tourText.nothingOpen({
      days: Math.min(60, Math.max(1, f.settings.tours?.horizon_days ?? 14)),
      sales: `${sales} team`,
      lang: st.lang,
    });
    return {
      ok: false,
      error: "nothing_open",
      instruction:
        "The system has told the caller the team will call to find a time.",
      _ids: [leadId],
    };
  }
  // A pick from an offer names the host it was offered with (_host); the model's book_tour gives only the time.
  const host = typeof a._host === "string" ? a._host : null;
  const fromPick = a._keep === true;
  // This turn's pick already booked the tour: the model's own book_tour changes nothing.
  if (!fromPick && st.tourBooked !== null) {
    return {
      ok: true,
      booked: true,
      already: true,
      instruction: "The tour is already booked; answer the rest of the message.",
    };
  }
  const hit = want === null
    ? null
    : slots.find((x) => x.at === want && (!host || x.hostId === host)) ??
      slots.find((x) => x.at === want) ?? null;
  if (!hit) {
    const o = offer();
    st.tourReply = want === null && pref
      ? tourText.prefOffer({ list: o.list, lang: st.lang, miss: o.miss })
      : tourText.notOpen({ list: o.list, lang: st.lang });
    return {
      ok: false,
      error: "slot_unavailable",
      available: o.available,
      instruction: `Offer exactly these times: ${o.list}.`,
    };
  }
  // After an offer, only a pick books (SPEC 3.8, T1): a time asked for in words ("Tuesday at 2", "can we do Thursday at
  // 11?") is proposed first, and a yes alone (tourPick's `yes`) books it next turn.
  if (!fromPick && st.proposeOnly) {
    // A time from the open offer keeps the offer's numbers ("2" still books 2, "yes" books this one); any other time
    // is offered alone. Same as firstTime() in concierge.js.
    const base = st.openOffer?.slots ?? [];
    const k = base.findIndex((x) => x.at === hit.at);
    st.tourOffer = k >= 0
      ? { slots: base, yes: k }
      : { slots: [{ at: hit.at, host: hit.hostId }], yes: 0 };
    st.tourReply = tourText.proposeOne({
      label: label(hit.at),
      host: hit.hostName.split(/\s+/)[0] || "our team",
      lang: st.lang,
    });
    return {
      ok: false,
      error: "confirm_first",
      instruction:
        "The caller has been asked to confirm this time; nothing is booked yet.",
    };
  }
  // The host's own calendar, read live right before booking (the stored busy times can be minutes old). A failed or
  // slow read books on the stored times (hostLiveFree logs it); the database re-checks the slot under a lock.
  if (
    hit.hostId &&
    (await hostLiveFree(
        ctx,
        hit.hostId,
        new Date(hit.at),
        new Date(hit.end),
      )) ===
      false
  ) {
    const o = offer();
    st.tourReply = tourText.notOpen({ list: o.list, lang: st.lang });
    return { ok: false, error: "slot_just_taken", available: o.available };
  }
  const live = await liveTourFor(ctx, f, st.contact?.id);
  if (live) {
    const moved = await inp.db.rpc("reschedule_tour", {
      p_tour: live.id,
      p_at: new Date(hit.at).toISOString(),
      p_host: hit.hostId,
    });
    if (moved.error) {
      if (!NO_LONGER_OPEN(moved.error)) {
        throw new Error(`reschedule tour: ${moved.error.message}`);
      }
      const o = offer();
      st.tourReply = tourText.notOpen({ list: o.list, lang: st.lang });
      return { ok: false, error: "slot_just_taken", available: o.available };
    }
    await inp.db.from("leads").update({
      next_step: `${noun[0].toUpperCase() + noun.slice(1)} ${
        formatLocal(new Date(hit.at), f.timezone)
      }`,
      next_step_at: new Date(hit.at).toISOString(),
    })
      .eq("id", live.lead_id);
    st.tourReply = tourText.rescheduled({
      noun,
      label: label(hit.at),
      lang: st.lang,
    });
    if (inp.channel === "sms" || inp.channel === "voice") {
      await background(
        sendTourConfirmation(ctx, f, inp.pack, {
          tourId: live.id,
          at: hit.at,
          contact: st.contact,
          lang: st.lang,
          rescheduled: true,
        }),
      );
    }
    return {
      ok: true,
      rescheduled: true,
      when: label(hit.at),
      _ids: [live.lead_id, live.id],
    };
  }
  const leadId = await upsertLead(inp, st, a);
  const booked = await inp.db.rpc("book_tour_slot", {
    p_facility: f.id,
    p_lead: leadId,
    p_at: new Date(hit.at).toISOString(),
    p_duration: null,
    p_type: type,
    p_host: hit.hostId,
  });
  if (booked.error || !booked.data) {
    if (booked.error && !NO_LONGER_OPEN(booked.error)) {
      throw new Error(`book tour: ${booked.error.message}`);
    }
    const o = offer();
    st.tourReply = tourText.notOpen({ list: o.list, lang: st.lang });
    return {
      ok: false,
      error: "slot_just_taken",
      available: o.available,
      _ids: [leadId],
    };
  }
  const tourId = booked.data as string;
  const stage = TOUR_STAGES.find((x) => inp.pack.stages.includes(x));
  await inp.db.from("leads").update({
    ...(stage ? { stage } : {}),
    next_step: `${noun[0].toUpperCase() + noun.slice(1)} ${
      formatLocal(new Date(hit.at), f.timezone)
    }`,
    next_step_at: new Date(hit.at).toISOString(),
  }).eq("id", leadId);
  st.tourReply = tourText.booked({
    label: label(hit.at),
    host: hit.hostName.split(/\s+/)[0] || "our team",
    lang: st.lang,
  });
  await background(
    notifyLead(
      ctx,
      f,
      inp.pack,
      leadId,
      routeIntent(f, inp.pack, "tour_request"),
      formatLocal(new Date(hit.at), f.timezone),
    ),
  );
  if (inp.channel === "sms" || inp.channel === "voice") {
    await background(
      sendTourConfirmation(ctx, f, inp.pack, {
        tourId,
        at: hit.at,
        contact: st.contact,
        lang: st.lang,
      }),
    );
  }
  return {
    ok: true,
    booked: true,
    when: label(hit.at),
    host: hit.hostName.split(/\s+/)[0] ?? "",
    type,
    address: type === "in_person" ? f.address : null,
    _ids: [leadId, tourId],
  };
}

// ============================================================================ direct answers (5b)

interface DirectTurn {
  intent: string;
  summary: string;
  /** Performs the side effects and returns the reply, or null to fall through to the model. */
  run: () => Promise<string | null>;
}

/** The pack's administrator title as the rating texts use it ("administrator", "executive director"). */
function adminWord(pack: CarePack): string {
  return (pack.emergency_rules.administrator_title ?? "administrator")
    .toLowerCase();
}

/** The last AI reply in this conversation (when, and its intent). */
async function lastAiReply(
  inp: TurnInput,
  st: TurnState,
): Promise<{ at: string | null; intent: string | null }> {
  const r = await inp.db.from("messages").select("created_at, meta").eq(
    "conversation_id",
    st.conv.id,
  ).eq("author", "ai")
    .order("created_at", { ascending: false }).limit(1);
  const m = (r.data?.[0] ?? null) as {
    created_at?: string;
    meta?: { intent?: string };
  } | null;
  return { at: m?.created_at ?? null, intent: m?.meta?.intent ?? null };
}


const offerMeta = (
  offer: { at: number; hostId: string | null }[],
): TourOffer => ({ slots: offer.map((x) => ({ at: x.at, host: x.hostId })) });

/**
 * The tour times the line last offered (meta.tour_offer), from one of its last few replies, while no tour was booked,
 * moved or cancelled since and no emergency came in between; else null. `live` is true only when the newest reply made
 * the offer and every time is still ahead: then a pick books (pickTurn). Otherwise (a question about parking came in
 * between, or a time has passed) the message is still read as a pick, so "sí 2" is a yes and slot 2 and never the
 * clinical "SI 2" the safety lexicon reads at the start of a message, but nothing is booked from positions that may no
 * longer mean what was said: the model answers, as for "2" (the demo keeps its offer until a tour is booked).
 */
async function lastTourOffer(
  inp: TurnInput,
  st: TurnState,
): Promise<TourOffer | null> {
  const r = await inp.db.from("messages").select("meta, created_at").eq(
    "conversation_id",
    st.conv.id,
  ).eq("author", "ai").order("created_at", { ascending: false }).limit(4);
  const rows = (r.data ?? []) as {
    created_at?: string;
    meta?: {
      tour_offer?: TourOffer;
      tour_booked?: TourOffer;
      tools?: unknown;
      emergency?: unknown;
      handoff?: unknown;
    };
  }[];
  const read = (o: TourOffer) => {
    const ok = o.slots.every((x) => typeof x?.at === "number");
    const slots = o.slots.map((x) => ({
      at: typeof x?.at === "number" ? x.at : 0,
      host: x?.host ?? null,
    }));
    const two = Array.isArray(o.two) && o.two.length === 2 ? o.two : null;
    const pos = (v: unknown) =>
      typeof v === "number" && v >= 0 && v < slots.length ? v : null;
    return { ok, slots, two, yes: pos(o.yes), booked: pos(o.booked) };
  };
  for (let i = 0; i < rows.length; i++) {
    const meta = rows[i]?.meta ?? {};
    // A booking from an offer: for the next two messages and 30 minutes, a correction can still pick from it.
    const b = meta.tour_booked;
    if (b && Array.isArray(b.slots) && b.slots.length) {
      const x = read(b);
      const fresh = i <= 1 &&
        Date.now() - Date.parse(rows[i].created_at ?? "") <= 30 * 60000;
      if (!fresh || x.booked == null) return null;
      const ahead = x.ok && x.slots[x.booked].at > Date.now();
      return {
        slots: x.slots,
        two: x.two,
        booked: x.booked,
        live: ahead,
      };
    }
    const o = meta.tour_offer;
    if (o && Array.isArray(o.slots) && o.slots.length) {
      const x = read(o);
      // Live while any offered time is still ahead: a time that has passed is answered as no longer open by pickBook,
      // as in the demo, and the later ones can still be picked.
      const ahead = x.ok && x.slots.some((y) => y.at > Date.now());
      return {
        slots: x.slots,
        two: x.two,
        yes: x.yes ?? (x.slots.length === 1 ? 0 : null),
        live: i === 0 && ahead,
      };
    }
    const tools = Array.isArray(meta.tools) ? meta.tools : [];
    // An emergency or an allegation reply ends the offer: a number after it is read whole (SPEC 3.8).
    if (
      meta.emergency || meta.handoff === "allegation" ||
      tools.some((x) => /tour/.test(String(x)))
    ) {
      return null;
    }
  }
  return null;
}

/**
 * Books the tour for a slot picked from an offer, through bookHostedTour with the host it was offered with, and returns
 * the booking text without its closing question; null when nothing was booked (st.tourReply then says why and offers
 * other times). Right after a booking from the offer (o.booked, a correction: "actually 3", "the later one"), the tour
 * moves to the slot named; the same slot again keeps it; a slot no longer open cancels the time taken back and offers
 * the rest, so a time taken back is never kept silently (SPEC 3.8; the same as correctTour() in concierge.js).
 */
async function pickBook(
  ctx: Ctx,
  inp: TurnInput,
  st: TurnState,
  index: number,
  o: TourOffer,
): Promise<string | null> {
  const f = inp.facility;
  const x = o.slots[index];
  const label = (at: number) => slotLabel(at, st.lang, Date.now(), f.timezone);
  const done = () => {
    st.tourBooked = { slots: o.slots, two: o.two ?? null, booked: index };
    st.tourOffer = null;
    return (st.tourReply ?? "").replace(
      / Is there anything you'd like the team to know before then\?$/,
      "",
    );
  };
  if (o.booked != null) {
    const live = await liveTourFor(ctx, f, st.contact?.id);
    if (!live) return null;
    const liveAt = Date.parse(live.at);
    if (index === o.booked && liveAt === x.at) {
      const h = live.host_id
        ? await inp.db.from("tour_hosts").select("name").eq("id", live.host_id)
          .maybeSingle()
        : null;
      const name = (h?.data as { name?: string } | null)?.name ?? "";
      st.tourReply = tourText.stillBooked({
        label: label(liveAt),
        host: name.split(/\s+/)[0] || "our team",
        lang: st.lang,
      });
      return done();
    }
    const slots = await openTourSlots(ctx, f);
    if (!slots.some((y) => y.at === x.at)) {
      const r = await inp.db.rpc("cancel_tour", {
        p_tour: live.id,
        p_reason: `Changed by ${inp.channel} to a time no longer open: ${
          (inp.text ?? "").slice(0, 160)
        }`,
      });
      if (r.error) {
        inp.log.warn("cancel_tour_failed", { code: r.error.code });
        return null;
      }
      st.tools.push("cancel_tour");
      await inp.db.from("leads").update({
        next_step: "Tour cancelled; offer a new time",
      }).eq("id", live.lead_id);
      const rest = slots.filter((y) => y.at !== liveAt && y.at !== x.at);
      const off = rest.length ? offerOf(rest, f, st.lang) : null;
      if (off) st.tourOffer = offerMeta(off.offer);
      st.tourReply = tourText.correctionGone({
        noun: tourNoun(inp.pack),
        label: label(x.at),
        old: label(liveAt),
        list: off?.list ?? "",
        lang: st.lang,
      });
      return null;
    }
  }
  const d = new Date(x.at);
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: f.timezone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
  st.tools.push("book_tour");
  const r = await bookHostedTour(ctx, inp, st, {
    date: localDateISO(d, f.timezone),
    time,
    type: "in_person",
    _host: x.host,
    _keep: true,
  });
  if (r.ok !== true) return null;
  const ids = (r as { _ids?: unknown[] })._ids;
  st.tourPickId = typeof ids?.[1] === "string" ? ids[1] : null;
  return done();
}

/** Minutes after local midnight in the facility's zone. */
/** An offered time's local minutes and day from today, for a time named in a correction (tourPick's opts.clock). */
function tourClock(
  at: number,
  tz: string,
): { min: number; day: number; dow: number } {
  const iso = localDateISO(new Date(at), tz);
  const day = Math.round(
    (Date.parse(iso) - Date.parse(localDateISO(new Date(), tz))) / 86400000,
  );
  return { min: localMinutes(at, tz), day, dow: new Date(`${iso}T12:00:00Z`).getUTCDay() };
}

function localMinutes(at: number, tz: string): number {
  const p = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(at)).split(":").map(Number);
  return ((p[0] % 24) * 60) + p[1];
}

/**
 * A reply that only picks from the offer (tourPick; same as takePick() in concierge.js): the slot is booked (or, right
 * after a booking from the same offer, the tour moved to it: pickBook); "1 or 2" asks which of the two; "either 1 or 2
 * is fine" and "whichever" take the first one named and say so; a head-count ("2 people", "somos 2") is not a time, so
 * the offer is asked again; a yes alone books the one time proposed. A time ("Sí 2:00 pm") is left to the model, which
 * may only propose it. A pick with another time asked for ("2 but an hour later", kind "shift") books nothing (a booked
 * tour stays): the team gets the time asked (the lead's next step and an alert) and is said to check it. A pick with more
 * after it ("sí 2, mi mamá se cayó ayer", "2. Also is it normal that ...?"; tourPick's note) books the slot, keeps the
 * whole message on the tour's notes, and the rest is answered exactly as if it came alone (the model and the post-checks,
 * st.tourLead first); the safety checks have already read it, without the yes.
 */
function pickTurn(
  ctx: Ctx,
  inp: TurnInput,
  st: TurnState,
  p: TourPick,
  o: TourOffer,
): DirectTurn | null {
  const f = inp.facility;
  const label = (i: number) =>
    slotLabel(o.slots[i].at, st.lang, Date.now(), f.timezone);
  const tour = (summary: string, run: () => Promise<string | null>) => ({
    intent: "tour_request",
    summary,
    run,
  });
  // The whole booking text (with its question at the end); pickBook's own return drops the question for a reply that
  // answers more after it.
  const book = async (i: number): Promise<string | null> => {
    await pickBook(ctx, inp, st, i, o);
    return st.tourReply;
  };
  if (
    o.booked != null && p.kind !== "slot" && p.kind !== "shift" &&
    p.kind !== "unclear"
  ) return null;
  switch (p.kind) {
    case "unclear":
      // Right after a booking, a reply about the tour time that is not one plain correction: the booking is kept, never
      // confirmed again, and the line asks (C3). "...she fell at 2" beside it is answered as if alone.
      if (o.booked == null) return null;
      return tour("Asked about the tour time right after booking; kept and asked.", async () => {
        const r = await changeAsk(ctx, inp, st, o);
        if (r === null || !p.note) return r;
        st.tourLead = r;
        return null;
      });
    case "slot":
      if (!p.note) {
        return tour(
          o.booked != null
            ? "Tour time changed right after booking."
            : "Tour time picked from the offer.",
          () => book(p.index),
        );
      }
      return tour("Tour time picked from the offer, with more.", async () => {
        const head = await pickBook(ctx, inp, st, p.index, o);
        if (head === null) {
          // Not booked (the time is gone): the rest is still answered as if alone, after the other times offered.
          st.tourLead = st.tourReply;
          st.tourReply = null;
          return null;
        }
        await pickNote(ctx, inp, st);
        // The rest is answered as if it came alone: the model turn and its post-checks (a clinical question reaches
        // the nurse there), with the booking text first.
        st.tourLead = head;
        st.tourReply = null;
        return null;
      });
    case "shift":
      return tour(
        "A tour time was asked for instead of the one offered.",
        async () => {
          const r = await shiftTurn(ctx, inp, st, p, o);
          // "2 but an hour later, she fell last night": the rest is answered as if alone (T2, T4).
          if (r === null || !p.note) return r;
          st.tourLead = r;
          return null;
        },
      );
    case "pair":
    case "any": {
      if (p.kind === "pair" && !p.any) {
        return tour("Asked which of two offered tour times.", () => {
          st.tourOffer = { slots: o.slots, two: p.pair };
          const q = tourText.whichOne({
            a: `${label(p.pair[0])} (${p.pair[0] + 1})`,
            b: `${label(p.pair[1])} (${p.pair[1] + 1})`,
            lang: st.lang,
          });
          // "1 or 2, and mom fell yesterday": the rest is answered as if alone (T4, T5).
          if (!p.note) return Promise.resolve(q);
          st.tourLead = q;
          return Promise.resolve(null);
        });
      }
      const i = p.kind === "pair" ? p.pair[0] : o.two ? o.two[0] : 0;
      const two = p.kind === "pair" ? p.pair : o.two ?? null;
      return tour(
        "Either tour time works; the first one named was booked.",
        async () => {
          const r = await pickBook(ctx, inp, st, i, { ...o, two });
          // booked: say which one was taken
          if (!p.note) {
            return r !== null
              ? `${tourText.tookFirst({ lang: st.lang })} ${st.tourReply}`
              : st.tourReply;
          }
          // "either works, mom fell": the rest is answered as if alone, the booking text first (T4, T5).
          if (r !== null) await pickNote(ctx, inp, st);
          st.tourLead = r !== null
            ? `${tourText.tookFirst({ lang: st.lang })} ${r}`
            : st.tourReply;
          st.tourReply = null;
          return null;
        },
      );
    }
    case "count":
      return tour("Head-count given; tour times asked again.", () => {
        st.tourOffer = { slots: o.slots };
        return Promise.resolve(
          `${tourText.partyOf({ count: p.count, lang: st.lang })} ${
            tourText.whichTime({
              list: offerList(o.slots.map((_, i) => label(i)), st.lang),
              lang: st.lang,
            })
          }`,
        );
      });
    case "time": {
      // "4 works, she hasn't eaten in 3 days": the time is proposed as alone and the rest answered as if alone (T1, T4).
      const k = p.index;
      if (k == null) return null;
      // "the 1pm": an offered time named in words is proposed ("Shall I book it?"), as in concierge.js (T1).
      if (!p.note) {
        return tour(
          "A tour time named in words; proposed.",
          () => proposeTime(ctx, inp, st, k, o),
        );
      }
      return tour("A tour time named in words, with more.", async () => {
        const q = await proposeTime(ctx, inp, st, k, o);
        if (q) st.tourLead = q;
        return null;
      });
    }
    default:
      return null;
  }
}

/**
 * Right after a booking from an offer, a reply about the tour time that is not one plain correction (tourGuard's
 * "unclear": "see you tomorrow", "what about 3?", "no la de la 1"): the booking stays, the time is never confirmed again,
 * the lead's next step carries what was said, and the line asks whether to change it ("Reply 1, 2 or 3, or 'keep'"); the
 * correction window stays open for the answer. Same as changeAsk() in concierge.js. null: no tour is booked.
 */
async function changeAsk(
  ctx: Ctx,
  inp: TurnInput,
  st: TurnState,
  o: TourOffer,
): Promise<string | null> {
  const f = inp.facility;
  const live = await liveTourFor(ctx, f, st.contact?.id);
  if (!live || o.booked == null) return null;
  const label = (at: number) => slotLabel(at, st.lang, Date.now(), f.timezone);
  const at = Date.parse(live.at);
  await inp.db.from("leads").update({
    next_step: tourText.changeNote({
      kept: tourDateLabel(at, f.timezone),
      text: inp.text ?? "",
    }),
    next_step_at: new Date().toISOString(),
  }).eq("id", live.lead_id);
  st.tourBooked = { slots: o.slots, two: o.two ?? null, booked: o.booked };
  return tourText.changeAsk({
    nums: offerList(o.slots.map((_x, i) => String(i + 1)), st.lang),
    list: o.slots.map((x) => label(x.at)).join(", "),
    kept: label(at),
    noun: tourNoun(inp.pack),
    lang: st.lang,
  });
}

/** The whole message on the tour just booked from a pick with more after it ("sí 2, mi mamá se cayó ayer"). */
async function pickNote(ctx: Ctx, inp: TurnInput, st: TurnState): Promise<void> {
  const tourId = st.tourPickId ??
    (await liveTourFor(ctx, inp.facility, st.contact?.id))?.id ?? null;
  if (!tourId) return;
  const note = `With the tour pick: ${(inp.text ?? "").slice(0, 220)}`;
  const prev = await inp.db.from("tours").select("notes").eq("id", tourId)
    .maybeSingle();
  const had = (prev.data as { notes?: string | null } | null)?.notes;
  const up = await inp.db.from("tours").update({
    notes: had ? `${had}\n${note}` : note,
  }).eq("id", tourId);
  if (up.error) inp.log.warn("tour_note_failed", { code: up.error.code });
}

/**
 * "2 but an hour later", "can we do 2 at 4:30", "la 2 pero a las 4:30": a time other than the one offered. Nothing is
 * booked (a tour booked from this offer stays as it is): the lead's next step carries the time asked and the
 * admissions team is alerted; the caller hears that the team will check it. The asked time is the slot's own time
 * again ("2 at 4" for a 4:00 pm slot): an ordinary pick. Same as shiftReply() in concierge.js.
 */
async function shiftTurn(
  ctx: Ctx,
  inp: TurnInput,
  st: TurnState,
  p: Extract<TourPick, { kind: "shift" }>,
  o: TourOffer,
): Promise<string | null> {
  const f = inp.facility;
  const x = o.slots[p.index];
  const asked = shiftTarget(p, x.at, localMinutes(x.at, f.timezone));
  if (asked === x.at) {
    return (await pickBook(ctx, inp, st, p.index, o)) ?? st.tourReply;
  }
  const label = (at: number) => slotLabel(at, st.lang, Date.now(), f.timezone);
  // A tour already booked (the correction window, or a reschedule offer) stays booked until the team answers.
  const live = await liveTourFor(ctx, f, st.contact?.id);
  const note = tourText.shiftNote({
    asked: asked === null ? null : tourDateLabel(asked, f.timezone),
    slot: tourDateLabel(x.at, f.timezone),
    dir: p.dir,
    text: inp.text ?? "",
  });
  const leadId = live?.lead_id ?? await upsertLead(inp, st, {});
  await inp.db.from("leads").update({
    next_step: note,
    next_step_at: new Date().toISOString(),
  }).eq("id", leadId);
  await background(
    notifyLead(
      ctx,
      f,
      inp.pack,
      leadId,
      routeIntent(f, inp.pack, "tour_request"),
    ),
  );
  if (o.booked != null) {
    st.tourBooked = { slots: o.slots, two: o.two ?? null, booked: o.booked };
  } else st.tourOffer = { slots: o.slots, two: o.two ?? null };
  return tourText.shiftAsk({
    asked: asked === null ? null : label(asked),
    slot: label(x.at),
    dir: p.dir,
    noun: tourNoun(inp.pack),
    kept: live ? label(Date.parse(live.at)) : null,
    lang: st.lang,
  });
}

/**
 * A pick, another time asked, a turn-down or a cancel beside a safety reply (a fall, an emergency, an allegation): the
 * safety matter is handled exactly as alone and the tour part as alone too (T4, SPEC 3.8): a slot is booked as picked (or
 * the booking moved to it), another time asked goes to the team (T2), "1 or 2" asks which (not beside a P1, whose reply
 * keeps no offer), "none of those work" or "cancel" takes the times or the booking back. The text follows the safety reply.
 * Same as besideTour() in concierge.js.
 */
async function besideTour(
  ctx: Ctx,
  inp: TurnInput,
  st: TurnState,
  pick: TourPick | null,
  offered: TourOffer | null,
  text: string,
  p1: boolean,
): Promise<string | null> {
  if (pick && offered?.live) {
    if (pick.kind === "slot") {
      return (await pickBook(ctx, inp, st, pick.index, offered)) ??
        st.tourReply;
    }
    // "either works" or "1 or 2 works" books the first one named, beside a P1 too; "1 or 2" asks which (not beside a P1).
    if (
      pick.kind === "shift" || pick.kind === "any" || pick.kind === "unclear" ||
      (pick.kind === "pair" && (pick.any || !p1))
    ) {
      const d = pickTurn(ctx, inp, st, { ...pick, note: undefined }, offered);
      return d ? await d.run() : null;
    }
    // "the 9am. dad fell in the night": an offered time named in words is proposed as alone ("Shall I book it?"), never
    // booked from it (T1); not beside a P1, whose reply keeps no offer. firstTime() in concierge.js.
    if (!p1 && pick.kind === "time" && pick.index != null) {
      return await proposeTime(ctx, inp, st, pick.index, offered);
    }
  }
  if (
    pick?.kind === "slot" || pick?.kind === "shift" || pick?.kind === "any" ||
    pick?.kind === "unclear"
  ) return null;
  return await rejectBeside(ctx, inp, st, text, p1);
}

/**
 * An offered time named in words ("the 9am", "4 works") beside more: proposed as alone ("Shall I book it?"), a yes or its
 * number books it next turn; never booked from it (T1). Null when the time is no longer open. firstTime() in concierge.js.
 */
async function proposeTime(
  ctx: Ctx,
  inp: TurnInput,
  st: TurnState,
  index: number,
  o: TourOffer,
): Promise<string | null> {
  const x = o.slots[index];
  if (!x) return null;
  const all = await openTourSlots(ctx, inp.facility);
  const hit = all.find((y) => y.at === x.at && (!x.host || y.hostId === x.host)) ??
    all.find((y) => y.at === x.at);
  if (!hit) return null;
  st.tourOffer = { slots: o.slots, yes: index };
  return tourText.proposeOne({
    label: slotLabel(hit.at, st.lang, Date.now(), inp.facility.timezone),
    host: hit.hostName.split(/\s+/)[0] || "our team",
    lang: st.lang,
  });
}

/**
 * "none of those work", "cancel" or "can we move it" beside a fall or a 9-1-1 / allegation reply (p1) (T3, T4): the
 * safety matter is handled exactly as alone, and the tour part as alone too (other times, or, right after a booking, the
 * booking released; a cancel; new times for a booked tour); the text follows the safety reply. Beside a P1, whose reply
 * keeps no offer, no times are offered: the team is asked to find another time (laterTime).
 */
async function rejectBeside(
  ctx: Ctx,
  inp: TurnInput,
  st: TurnState,
  text: string,
  p1: boolean,
): Promise<string | null> {
  const rj = st.openOffer?.live || st.corrOffer ? rejectSplit(text) : null;
  if (!rj) {
    // "actually we need to cancel, mom fell": the booked tour is cancelled as alone (T3).
    const cb = cancelBooked(text);
    const move = !cb && RESCHEDULE_TOUR.test(text);
    const live = cb || move
      ? await liveTourFor(ctx, inp.facility, st.contact?.id)
      : null;
    if (!live) return null;
    if (cb) return await cancelLive(ctx, inp, st, live, text, p1);
    // "can we move it? mom fell": new times offered as alone; beside a P1 the team is asked (the tour stays booked).
    if (p1) {
      return await laterTime(
        inp,
        st,
        live.lead_id,
        `Move the tour: ${text.slice(0, 160)}`,
      );
    }
    return await rescheduleLive(ctx, inp, st, live, false);
  }
  if (!(await hasTourHosts(ctx, inp.facility.id))) return null;
  const open = st.openOffer;
  if (open?.live) {
    st.openOffer = null;
    if (p1) return await laterTime(inp, st, null, "Find a tour time");
    return await rejectTimes(
      ctx,
      inp,
      st,
      new Set(open.slots.map((x) => x.at)),
      rj.pref,
      null,
    );
  }
  const co = st.corrOffer;
  const live = co
    ? await liveTourFor(ctx, inp.facility, st.contact?.id)
    : null;
  return co && live
    ? await releaseTour(ctx, inp, st, live, co, rj.pref, p1)
    : null;
}

/** Beside a 9-1-1 or allegation reply, which keeps no offer: no times now; the lead's next step says what the team does
 *  (laterTime() in concierge.js). */
async function laterTime(
  inp: TurnInput,
  st: TurnState,
  leadId: string | null,
  next: string,
): Promise<string> {
  const id = leadId ?? await upsertLead(inp, st, {});
  await inp.db.from("leads").update({
    next_step: next,
    next_step_at: new Date().toISOString(),
  }).eq("id", id);
  return tourText.laterTime({ noun: tourNoun(inp.pack), lang: st.lang });
}

/** New open times for a booked tour (never its own time): the reschedule offer, or, right after a take-back, "still
 *  booked" with the times (rescheduleTour() in concierge.js). null: no host (the model handles the old settings window). */
async function rescheduleLive(
  ctx: Ctx,
  inp: TurnInput,
  st: TurnState,
  live: LiveTour,
  takeBack: boolean,
): Promise<string | null> {
  const f = inp.facility;
  if (!(await hasTourHosts(ctx, f.id))) return null;
  const at = Date.parse(live.at);
  const slots = (await openTourSlots(ctx, f)).filter((x) => x.at !== at);
  if (!slots.length) {
    return tourText.nothingOpen({
      days: Math.min(60, Math.max(1, f.settings.tours?.horizon_days ?? 14)),
      sales: `${routeIntent(f, inp.pack, "tour_request")} team`,
      lang: st.lang,
    });
  }
  const o = offerOf(slots, f, st.lang);
  st.tourOffer = offerMeta(o.offer);
  if (takeBack) {
    return tourText.takeBackOffer({
      noun: tourNoun(inp.pack),
      label: slotLabel(at, st.lang, Date.now(), f.timezone),
      list: o.list,
      lang: st.lang,
    });
  }
  return tourText.rescheduleOffer({ list: o.list, lang: st.lang });
}

/**
 * Other open times after a turn-down: the open times not turned down that fit what was said (pref), else the one turned-
 * down time that fits (never `never`, a time taken back), else the sales team is asked to call (otherTimes() in
 * concierge.js).
 */
async function rejectTimes(
  ctx: Ctx,
  inp: TurnInput,
  st: TurnState,
  turned: Set<number>,
  pref: TourPref | null,
  never: number | null,
): Promise<string> {
  const f = inp.facility;
  const now = Date.now();
  const all = await openTourSlots(ctx, f);
  const rest = all.filter((x) => !turned.has(x.at));
  const fit = pref ? slotsFor(rest, pref, now, f.timezone) : rest;
  const label = (at: number) => slotLabel(at, st.lang, now, f.timezone);
  if (fit.length) {
    const offer = pref
      ? offerFor(fit, pref, now, f.timezone)
      : pickOffer(fit, 3, f.timezone);
    st.tourOffer = offerMeta(offer);
    return tourText.otherTimes({
      list: offerList(offer.map((x) => label(x.at)), st.lang),
      lang: st.lang,
    });
  }
  const again = pref
    ? slotsFor(
      all.filter((x) => turned.has(x.at) && x.at !== never),
      pref,
      now,
      f.timezone,
    )
    : [];
  if (again.length) {
    // One offered time again: "yes" books it.
    st.tourOffer = {
      slots: [{ at: again[0].at, host: again[0].hostId }],
      yes: 0,
    };
    return tourText.onlyLike({ label: label(again[0].at), lang: st.lang });
  }
  const leadId = await upsertLead(inp, st, {});
  const sales = routeIntent(f, inp.pack, "tour_request");
  await background(notifyLead(ctx, f, inp.pack, leadId, sales));
  await inp.db.from("leads").update({ next_step: "Find a tour time" })
    .eq("id", leadId);
  return tourText.noOtherTime({ sales: `${sales} team`, lang: st.lang });
}

/**
 * "none of those work" right after a booking from the offer (the correction window, T3): the tour just booked is
 * cancelled (a time taken back is never kept or confirmed again) and other open times are offered, never the ones just
 * turned down (releaseTour() in concierge.js). null: not cancelled.
 */
async function releaseTour(
  ctx: Ctx,
  inp: TurnInput,
  st: TurnState,
  live: LiveTour,
  co: TourOffer,
  pref: TourPref | null,
  p1 = false,
): Promise<string | null> {
  const f = inp.facility;
  const r = await inp.db.rpc("cancel_tour", {
    p_tour: live.id,
    p_reason: `Turned down by ${inp.channel} right after booking: ${
      (inp.text ?? "").slice(0, 160)
    }`,
  });
  if (r.error) {
    inp.log.warn("cancel_tour_failed", { code: r.error.code });
    return null;
  }
  st.tools.push("cancel_tour");
  await inp.db.from("leads").update({
    next_step: "Tour cancelled; offer a new time",
  }).eq("id", live.lead_id);
  const at = Date.parse(live.at);
  const head = tourText.cancelledOnly({
    noun: tourNoun(inp.pack),
    label: slotLabel(at, st.lang, Date.now(), f.timezone),
    lang: st.lang,
  });
  if (p1) {
    return `${head} ${tourText.laterTime({ noun: tourNoun(inp.pack), lang: st.lang })}`;
  }
  const turned = new Set([...co.slots.map((x) => x.at), at]);
  return `${head} ${await rejectTimes(ctx, inp, st, turned, pref, at)}`;
}

/** The booked tour cancelled by the family, and other open times offered (never the one cancelled; cancelTour() in
 *  concierge.js). null: not cancelled. */
async function cancelLive(
  ctx: Ctx,
  inp: TurnInput,
  st: TurnState,
  live: LiveTour,
  text: string,
  p1 = false,
): Promise<string | null> {
  const f = inp.facility;
  const noun = tourNoun(inp.pack);
  const at = Date.parse(live.at);
  const r = await inp.db.rpc("cancel_tour", {
    p_tour: live.id,
    p_reason: `Cancelled by ${inp.channel}: ${text.slice(0, 200)}`,
  });
  if (r.error) {
    inp.log.warn("cancel_tour_failed", { code: r.error.code });
    return null;
  }
  await inp.db.from("leads").update({
    next_step: "Tour cancelled; offer a new time",
  }).eq("id", live.lead_id);
  // Never the time just cancelled (as cancelTour() in concierge.js); none beside a P1, whose reply keeps no offer.
  const slots = !p1 && (await hasTourHosts(ctx, f.id))
    ? (await openTourSlots(ctx, f)).filter((x) => x.at !== at)
    : [];
  const label = slotLabel(at, st.lang, Date.now(), f.timezone);
  if (!slots.length) {
    return tourText.cancelledOnly({ noun, label, lang: st.lang });
  }
  const o = offerOf(slots, f, st.lang);
  st.tourOffer = offerMeta(o.offer);
  return tourText.cancelled({
    noun,
    label,
    list: o.list,
    lang: st.lang,
  });
}

async function directTurn(
  ctx: Ctx,
  inp: TurnInput,
  st: TurnState,
  text: string,
): Promise<DirectTurn | null> {
  const f = inp.facility;
  const contact = st.contact;
  if (!contact || contact.kind === "staff") return null;

  // A rating answer ("9", "yes", "8, no") to an open ask: only when the ask came after the line's last reply here, or
  // the line's last reply was the rating follow-up question, so a "yes" to something else is never taken as one.
  const ans = parseRating(text);
  if (ans) {
    const ask = await openAsk(ctx, contact.id);
    if (ask) {
      const last = await lastAiReply(inp, st);
      if (last.intent === "rating" || !last.at || ask.asked_at > last.at) {
        return {
          intent: "rating",
          summary: "Rating answer recorded.",
          run: () =>
            handleRatingReply(ctx, f, {
              contactId: contact.id,
              text,
              lang: st.lang,
              channel: inp.channel,
              admin: adminWord(inp.pack),
            }),
        };
      }
    }
  }

  // "none of those work" to an open offer: other open times that fit what was said, else the one offered time that
  // does, else the sales team is asked to call; the times turned down are never booked by a later number (the same as
  // otherTimes() in concierge.js, SPEC 3.8). Right after a booking from the offer it takes the booking back: the tour is
  // cancelled and other times offered (T3). A clause beside it ("none of those work, she fell again last night") is
  // answered exactly as if it came alone, by the model turn and its post-checks, with the other times first (T4).
  const rj = st.openOffer?.live || st.corrOffer ? rejectSplit(text) : null;
  const open = st.openOffer;
  if (rj && open?.live) {
    return {
      intent: "tour_request",
      summary: "Offered tour times turned down; other times offered.",
      run: async () => {
        if (!(await hasTourHosts(ctx, f.id))) return null; // the model handles the old settings window
        st.openOffer = null; // the offer turned down is not kept (finish())
        const r = await rejectTimes(
          ctx,
          inp,
          st,
          new Set(open.slots.map((x) => x.at)),
          rj.pref,
          null,
        );
        if (!rj.clause) return r;
        st.tourLead = r;
        return null;
      },
    };
  }
  const co = st.corrOffer;
  const liveCo = rj && co ? await liveTourFor(ctx, f, contact.id) : null;
  if (rj && co && liveCo) {
    return {
      intent: "tour_request",
      summary: "Tour just booked was turned down; cancelled and other times offered.",
      run: async () => {
        const r = await releaseTour(ctx, inp, st, liveCo, co, rj.pref);
        if (r === null || !rj.clause) return r;
        st.tourLead = r;
        return null;
      },
    };
  }

  // Cancel / reschedule a booked tour by text ("CANCEL TOUR", "can we change the time?").
  const cb = cancelBooked(text);
  const cancel = CANCEL_TOUR.test(text) || !!cb;
  // "wait no", "actually tomorrow is better" right after a booking from an offer: still booked, other times offered.
  const takeBack = !cancel && !!st.corrOffer && tourTakeBack(text);
  const resched = !cancel && (RESCHEDULE_TOUR.test(text) || takeBack);
  if (cancel || resched) {
    const live = await liveTourFor(ctx, f, contact.id);
    if (live) {
      if (cancel) {
        return {
          intent: "tour_request",
          summary: "Tour cancelled by the family.",
          run: async () => {
            const r = await cancelLive(ctx, inp, st, live, text);
            // "actually we need to cancel, she found another place": the rest is answered as if alone (T3, T4).
            if (r === null || !cb?.clause) return r;
            st.tourLead = r;
            return null;
          },
        };
      }
      // "can we move it? mom has a fever": the rest is answered as if alone (the model turn and its post-checks), after
      // the new times (T4), as for a cancel.
      const clause = takeBack ? null : rescheduleSplit(text);
      return {
        intent: "tour_request",
        summary: "Family asked to move their tour; new times offered.",
        run: async () => {
          const r = await rescheduleLive(ctx, inp, st, live, takeBack);
          if (r === null || !clause) return r;
          st.tourLead = r;
          return null;
        },
      };
    }
  }

  // A thank-you or goodbye on its own ends a text session: "You're welcome!" plus, when allowed, the session rating
  // ask (cool-down; not after a safety event, a grievance or a new case: the case ask comes at resolution).
  if (inp.channel !== "voice" && CLOSING.test(text)) {
    // "eso es todo", "adiós": a goodbye in Spanish words is answered in Spanish, even as the first message.
    const cl = closingLang(text);
    if (cl) st.lang = cl;
    const d: DirectTurn = {
      intent: "general",
      summary: "Session closed by the family.",
      run: async () => {
        const welcome = st.lang.startsWith("es")
          ? "¡Con gusto!"
          : "You're welcome!";
        if (st.conv.status === "handed_off") return welcome;
        const cases = must(
          await inp.db.from("cases").select("id").eq(
            "conversation_id",
            st.conv.id,
          ).limit(1),
          "session cases",
        ) as unknown[];
        if (cases.length) return welcome;
        const ok = await inp.db.rpc("rating_ask_allowed", {
          p_facility: f.id,
          p_contact: contact.id,
          p_kind: "session",
        });
        if (ok.error || ok.data !== true) return welcome;
        const ask = await inp.db.rpc("open_rating_ask", {
          p_facility: f.id,
          p_contact: contact.id,
          p_kind: "session",
          p_case: null,
          p_conversation: st.conv.id,
          p_channel: inp.channel,
        });
        if (ask.error) return welcome;
        d.intent = "rating"; // the next "9" or "yes" answers this ask
        return `${welcome} ${ratingAsk({ kind: "session", lang: st.lang })}`;
      },
    };
    return d;
  }
  return null;
}

// ============================================================================ records requests

/** Intents a records request may be misfiled under (never complaint, care concern, clinical or safety). */
const RECORDS_SOFT_INTENTS = new Set([
  "general_info",
  "general_question",
  "other",
  "care_conference",
  "family_update",
  "visiting",
  "discharge_planning",
]);
const RECORDS_INTENTS = new Set([
  "medical_records",
  "records",
  "records_request",
]);
export function isRecordsIntent(intent: string): boolean {
  return RECORDS_INTENTS.has(intent.trim().toLowerCase());
}

/** The fixed records reply (3.6): the clock is computed exactly as the database computes it for the new case. */
export function recordsLineReply(
  inp: Pick<TurnInput, "facility" | "pack">,
  st: Pick<TurnState, "lang">,
  dept: string,
  now = Date.now(),
): string {
  const f = inp.facility;
  const clock = recordsClock(f.care_type, now, f.settings, f.timezone);
  const term = inp.pack.vocabulary?.term || "resident";
  return recordsReply({
    care: f.care_type,
    team: enTeam(dept),
    teamEs: esTeam(dept),
    term,
    termEs: TERM_ES[term] ?? "residente",
    clock,
    lang: st.lang,
    tz: f.timezone,
  });
}

/** Same team names as concierge.js: "the Business Office", but "Medical Records", "Administration". */
export function enTeam(name: string): string {
  return /\b(office|desk|department|center|team)$/i.test(name)
    ? `the ${name}`
    : name;
}
const ES_DEPT: Record<string, string> = {
  Wellness: "Bienestar",
  "Life Enrichment": "Actividades",
  Dining: "Comedor",
  Housekeeping: "Limpieza",
  Maintenance: "Mantenimiento",
  "Business Office": "la oficina administrativa",
  Sales: "Ventas",
  "Memory Care Program": "Programa de Memoria",
  Nursing: "Enfermería",
  Rehab: "Rehabilitación",
  "Social Services": "Servicios Sociales",
  Admissions: "Admisiones",
  Dietary: "Nutrición",
  Activities: "Actividades",
  "Medical Records": "Expedientes Médicos",
  "Independent Living": "Vida Independiente",
  "Assisted Living": "Vida Asistida",
  "Memory Care": "Cuidado de Memoria",
  "Health Center": "Centro de Salud",
  Scheduling: "Horarios",
  "Care Management": "Coordinación de Cuidado",
  Intake: "Admisión",
  Billing: "Facturación",
  HR: "Recursos Humanos",
  Clinical: "el equipo clínico",
  "Social Work": "Trabajo Social",
  "Spiritual Care": "Cuidado Espiritual",
  Bereavement: "Duelo",
  Program: "Programa",
  Transportation: "Transporte",
  Enrollment: "Inscripción",
  Administration: "la administración",
};
export function esTeam(name: string): string {
  const n = ES_DEPT[name];
  return n
    ? (/^(la|el) /.test(n) ? n : `el equipo de ${n}`)
    : "el equipo correspondiente";
}
const TERM_ES: Record<string, string> = {
  resident: "residente",
  patient: "paciente",
  client: "cliente",
  participant: "participante",
  member: "miembro",
};

// ============================================================================ small helpers

function t(lang: string, en: string, es: string): string {
  return lang.startsWith("es") ? es : en;
}

export function handoffPhrase(channel: TurnChannel, lang: string): string {
  if (channel === "voice") {
    return t(
      lang,
      "I'm connecting you with a member of our team now.",
      "Le comunico con un miembro de nuestro equipo ahora.",
    );
  }
  if (channel === "chat") {
    return t(
      lang,
      "I've asked a member of our team to reply here as soon as they can. Leave a phone number or email if you'd like a call back. If this is an emergency, call 911.",
      "Le pedí a un miembro de nuestro equipo que responda aquí lo antes posible. Deje un teléfono o correo si desea que le llamen. Si es una emergencia, llame al 911.",
    );
  }
  return t(
    lang,
    "I've asked a member of our team to follow up with you shortly. If this is an emergency, call 911.",
    "Le pedí a un miembro de nuestro equipo que le responda pronto. Si es una emergencia, llame al 911.",
  );
}

function passcodeAsk(st: TurnState): string {
  return st.contact?.has_passcode
    ? t(
      st.lang,
      "Before I can share details about a resident, I need to verify you. What is your family passcode?",
      "Antes de compartir información sobre un residente necesito verificarle. ¿Cuál es su código familiar?",
    )
    : t(
      st.lang,
      "Before I can share details about a resident, a team member needs to verify you. I'll have someone call you back.",
      "Antes de compartir información sobre un residente, un miembro del equipo debe verificarle. Le llamarán pronto.",
    );
}

const SPANISH = ub(
  /\b(hola|buen[oa]s|gracias|por favor|necesito|quiero|quisiera|mi (mamá|papá|madre|padre|esposo|esposa|abuel[oa]|hij[oa])|ayuda|enfermera|está|estoy|habla español|español|cuánto|cuesta|dónde|cuándo|puedo|tienen|una persona|residencia|cita|visita)\b/i,
);
export function guessLanguage(text: string): string | null {
  return SPANISH.test(text ?? "") ? "es" : null;
}

function normLang(l: string | undefined): string | null {
  const m = /^([a-z]{2,3})/i.exec(l ?? "");
  return m ? m[1].toLowerCase() : null;
}

function finite(n: unknown): number | null {
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

/** Appended to the first AI reply of every text / chat / app conversation (the voice greeting says it aloud). */
export function aiDisclosure(f: Pick<Facility, "name">, lang: string): string {
  return t(
    lang,
    `(Automated AI assistant for ${f.name}. Reply "agent" for a person.)`,
    `(Asistente automático con IA de ${f.name}. Escriba "agente" para hablar con una persona.)`,
  );
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

function clip(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const end = Math.max(
    cut.lastIndexOf(". "),
    cut.lastIndexOf("? "),
    cut.lastIndexOf("! "),
  );
  return end > max * 0.5 ? cut.slice(0, end + 1) : cut.slice(0, max - 1) + "…";
}
