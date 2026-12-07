// The Evenline concierge brain: one caller turn in, one reply out.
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

  // ---- 3. emergencies and allegations first ----------------------------------------------------------
  // In a hospice pack a death at home or a physical crisis is a hospice event (symptom_crisis): the hospice nurse first.
  const hit: EmergencyHit | null = detectEmergency(text, {
    hospice: isHospice(inp.pack),
  });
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
    return await finish(ctx, inp, st, {
      reply: emergencyScript(
        hit.kind,
        st.lang,
        scriptOpts(inp, st, hit.kind, hit.matched),
      ),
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
  const allegation = detectAllegation(text);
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
    return await finish(ctx, inp, st, {
      reply: allegationScript(
        st.lang,
        inp.channel === "voice",
        staffCaller(inp, st),
      ) +
        chatContactAsk(inp, st),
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
      : detectFallCheck(text);
  if (fall) {
    if (fall.lang === "es") st.lang = "es";
    await runFallCheck(ctx, inp, st, fall.matched);
    return await finish(ctx, inp, st, {
      reply: fallCheckScript(st.lang, {
        voice: inp.channel === "voice",
        hospice: isHospice(inp.pack),
        pronoun: fallPronoun(text),
        staff: st.contact?.kind === "staff",
      }),
      intent: "clinical_question",
      sentiment: null,
      confidence: 1,
      summary: "Fall reported with no injury stated; nurse on duty paged (P2).",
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

  if (!st.handoff && out.confidence < confFloor) {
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

  // AI disclosure: the voice greeting always says it; on text channels the first reply of each conversation does.
  if (inp.channel !== "voice") {
    const prior = await inp.db.from("messages").select("id", {
      count: "exact",
      head: true,
    }).eq("conversation_id", st.conv.id).eq("author", "ai");
    if (!prior.error && (prior.count ?? 0) === 0) {
      reply = `${reply} ${aiDisclosure(inp.facility, st.lang)}`;
    }
  }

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
7. Commitments. Don't promise outcomes staff haven't committed to. Response targets, which you may quote: emergencies 15 minutes, urgent (P2) within 2 hours, routine (P3) within 24 hours, low priority (P4) within 3 days.
8. Outbound rules. Never offer discounts or incentives for reviews, and never promise to send marketing texts or emails.

# How to help
- Requests, concerns, complaints, maintenance, housekeeping, dining, billing, messages for staff: open_case with the best intent; the department is routed automatically. Priority: P2 when someone needs a response within 2 hours (clinical concerns, safety, an unhappy family, anything a ${v.term} is waiting on now), P3 routine, P4 low. Never use P1 (emergency_page and report_allegation do that).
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
  if (!t?.days?.length) {
    return `${
      label[0].toUpperCase() + label.slice(1)
    }s: booked by the team (no self-scheduling).`;
  }
  return `${label[0].toUpperCase() + label.slice(1)} availability: ${
    t.days.join(", ")
  } ${t.start ?? "10:00"}–${t.end ?? "16:00"} local, ${
    t.slot_minutes ?? 60
  }-minute slots${t.virtual ? "; virtual available" : ""}.`;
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
          enum: ["P2", "P3", "P4"],
          description:
            "P2 urgent (response within 2 hours), P3 routine (within 24 hours), P4 low (within 3 days).",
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
        "EMERGENCY: immediately pages the charge nurse and administrator and opens a P1 case. Use for any emergency in progress (medical, breathing, fall with injury, fire or smoke, missing person, someone talking about suicide or self-harm, a threat of violence)." +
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
      const intent = s(a.intent, 60);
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
      const priority =
        (["P2", "P3", "P4"].includes(s(a.priority))
          ? s(a.priority)
          : "P3") as Priority;
      const id = await createCase(ctx, inp, st, {
        intent,
        title: s(a.title, 120) || "Request from the line",
        details: s(a.details, 3000),
        priority: intent === "complaint" && priority !== "P2" ? "P2" : priority,
      });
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
    p_max: maxC,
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
  return {
    ok: true,
    booked: true,
    when,
    type,
    address: type === "in_person" ? f.address : null,
    _ids: [leadId, tour.id],
  };
}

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
