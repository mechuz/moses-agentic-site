// line-inbound — Twilio webhook for every facility phone number (voice + SMS).
//
// Configure each Twilio number (see README):
//   A call comes in      POST {PUBLIC_FUNCTIONS_URL}/line-inbound
//   Call status changes  POST {PUBLIC_FUNCTIONS_URL}/line-inbound?step=status
//   A message comes in   POST {PUBLIC_FUNCTIONS_URL}/line-inbound
//   Fallback URL         a TwiML Bin that <Dial>s the front desk (used if this function is down)
//
// Voice loop:  greet (9-1-1 sentence first, hospice addendum, AI disclosure; always) -> <Gather input="speech"> -> ?step=gather ->
//              concierge -> <Say> + <Gather> ... If the concierge needs more than ~3.5 s (tool calls), the
//              caller hears "One moment" and a <Redirect> to ?step=wait picks the reply up when it is ready.
//              Hand-off/emergency -> <Dial> on-call with call screening: the person answering hears who is
//              calling and presses 1 to accept (?step=screen / ?step=screen-accept). A voicemail never
//              presses 1, so ?step=dial-status walks the rest of the ladder and then opens a call-back case.
// SMS:         STOP (keywords and plain-language revocations), START, HELP (English and Spanish; HELP and START
//              carry the 911 sentence), an answer to an open rating ask, tour cancel / reschedule, call-off
//              confirmations and shift-offer YES/NO replies (matched by phone across all of a person's
//              contact rows), then the concierge; the reply is TwiML <Message>.
//
// Every request must carry a valid X-Twilio-Signature (HMAC-SHA1 with TWILIO_AUTH_TOKEN). verify_jwt is off
// for this function in config.toml because Twilio cannot send a Supabase JWT.
import {
  type Db,
  loadCarePack,
  loadFacility,
  loadFacilityByPhone,
  must,
  routeIntent,
  serviceClient,
} from "../_shared/db.ts";
import { ConfigError, functionsBaseUrl, optEnv } from "../_shared/env.ts";
import { background, detach, xml } from "../_shared/http.ts";
import { logger, maskPhone } from "../_shared/log.ts";
import { audit } from "../_shared/audit.ts";
import {
  CONCIERGE_ACTOR,
  guessLanguage,
  handleTurn,
  isHospice,
  transferNumberFor,
  type TurnAction,
  type TurnResult,
  worthScreening,
} from "../_shared/concierge.ts";
import {
  confirmCallOff,
  type Ctx,
  handleOfferReply,
  notifyDepartment,
} from "../_shared/notify-core.ts";
import {
  detectOfferReply,
  hasSafetySignal,
  isSpanishKeyword,
  smsKeywordDecision,
} from "../_shared/safety.ts";
import {
  dial,
  gather,
  gatherDigits,
  hangup,
  message,
  redirect,
  say,
  twiml,
  type TwimlNode,
  validateTwilioRequest,
  type VoiceLang,
  voiceLang,
} from "../_shared/twilio.ts";
import type {
  CarePack,
  CaseRow,
  Contact,
  Conversation,
  Facility,
} from "../_shared/types.ts";
import {
  CASE_COLS,
  CONTACT_COLS,
  CONVERSATION_COLS,
} from "../_shared/types.ts";
import { alertOptOutWithTour, liveTourFor } from "../_shared/tour-line.ts";
import { slotLabel } from "../_shared/tours.ts";
import {
  smsHelpText,
  smsStartConfirmation,
  smsStopConfirmation,
  twilioHandlesKeyword,
  twilioHandlesOptIn,
  voiceGreeting,
} from "../_shared/line-text.ts";

const FN = "line-inbound";
const log = logger(FN);
const E164 = /^\+[1-9]\d{6,14}$/;
/** Twilio gives a webhook 15 s. SMS turns run inside it; we budget ~11.5 s for the concierge. */
const TURN_BUDGET_MS = 11_500;
/** Voice turns run detached from the webhook (see FILLER_AFTER_MS), so they may take longer. */
const VOICE_TURN_BUDGET_MS = 20_000;
/** If the voice concierge has not answered by then, say "One moment" and poll from ?step=wait. */
const FILLER_AFTER_MS = 3_500;
/** How long one ?step=wait request polls for the reply before saying "still checking" and redirecting. */
const WAIT_POLL_MS = 8_000;

Deno.serve(async (req) => {
  const started = Date.now();
  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }
  const url = new URL(req.url);
  const step = url.searchParams.get("step") ?? "";

  let params: URLSearchParams;
  try {
    params = new URLSearchParams(await req.text());
  } catch {
    return new Response("Bad Request", { status: 400 });
  }

  try {
    if (
      !(await validateTwilioRequest(
        req,
        params,
        FN,
        optEnv("PUBLIC_FUNCTIONS_URL"),
      ))
    ) {
      log.warn("bad_signature", { step });
      return new Response("Forbidden", { status: 403 });
    }
  } catch (e) {
    log.error("config", { err: e instanceof Error ? e.message : String(e) });
    return new Response("Service Unavailable", { status: 503 });
  }

  const db = serviceClient(CONCIERGE_ACTOR);
  const isSms = !!params.get("MessageSid") && !params.get("CallSid");
  try {
    if (step === "sms-status") return await smsStatus(db, params);
    if (isSms) return await handleSms(db, params, started);
    if (step === "status") return await callStatus(db, params);
    if (step === "screen") return await screen(db, url);
    if (step === "screen-accept") return await screenAccept(db, params, url);
    if (step === "dial-status") return await dialStatus(db, params, url);
    if (step === "wait") return await voiceWait(db, params, url);
    if (step === "gather") return await voiceGather(db, params, url, started);
    return await voiceStart(db, params);
  } catch (e) {
    log.error("unhandled", {
      step,
      sms: isSms,
      err: e instanceof Error ? e.message : String(e),
      config: e instanceof ConfigError,
    });
    // A failure while screening must not connect or strand the on-call person.
    if (step === "screen" || step === "screen-accept") {
      return xml(twiml(hangup()));
    }
    return await failSafe(db, params, isSms);
  }
});

// ============================================================================ helpers

function selfUrl(
  step: string,
  extra: Record<string, string | number> = {},
): string {
  const q = new URLSearchParams({
    step,
    ...Object.fromEntries(
      Object.entries(extra).map(([k, v]) => [k, String(v)]),
    ),
  });
  return `${functionsBaseUrl()}/${FN}?${q}`;
}

/** Contact for a caller number. A number can be on file more than once (e.g. family of two residents and staff). */
async function findOrCreateContact(
  db: Db,
  f: Facility,
  phone: string | null,
): Promise<Contact | null> {
  if (!phone || !E164.test(phone)) return null; // blocked / anonymous caller ID
  const rows = await contactsByPhone(db, f, phone);
  const rank = (c: Contact) =>
    (c.kind === "family" || c.kind === "resident"
      ? 0
      : c.kind === "staff"
      ? 1
      : c.kind === "unknown"
      ? 3
      : 2) - (c.has_passcode ? 0.5 : 0);
  if (rows.length) return rows.sort((a, b) => rank(a) - rank(b))[0];
  const ins = await db.from("contacts").insert({
    facility_id: f.id,
    kind: "unknown",
    phone,
  }).select(CONTACT_COLS).single();
  return must(ins, "create contact") as Contact;
}

async function contactsByPhone(
  db: Db,
  f: Facility,
  phone: string,
): Promise<Contact[]> {
  return must(
    await db.from("contacts").select(CONTACT_COLS).eq("facility_id", f.id).eq(
      "phone",
      phone,
    ).limit(10),
    "contacts by phone",
  ) as Contact[];
}

async function conversationByCall(
  db: Db,
  callSid: string,
): Promise<Conversation | null> {
  const r = await db.from("conversations").select(CONVERSATION_COLS).eq(
    "channel",
    "voice",
  ).eq("external_ref", callSid).maybeSingle();
  return must(r, "conversation by call") as Conversation | null;
}

async function loadContact(db: Db, id: string | null): Promise<Contact | null> {
  if (!id) return null;
  return must(
    await db.from("contacts").select(CONTACT_COLS).eq("id", id).maybeSingle(),
    "contact",
  ) as Contact | null;
}

function voiceFor(f: Facility, lang: string | null | undefined) {
  return voiceLang(lang, f.settings.ai?.voice, f.settings.ai?.voice_es);
}

const es = (l: VoiceLang) => l.code === "es-US";

/** Opens (once) a P2 call-back case when a live transfer could not reach anyone. */
async function ensureCallbackCase(
  db: Db,
  f: Facility,
  pack: CarePack,
  conv: Conversation,
) {
  const open = must(
    await db.from("cases").select("id").eq("conversation_id", conv.id).in(
      "status",
      ["new", "assigned", "in_progress"],
    ).limit(1),
    "open cases",
  ) as unknown[];
  if (open.length) return;
  const intent =
    conv.intent && pack.intents[conv.intent] && conv.intent !== "emergency"
      ? conv.intent
      : "other";
  const c = must(
    await db
      .from("cases")
      .insert({
        facility_id: f.id,
        conversation_id: conv.id,
        contact_id: conv.contact_id,
        title: "Call back: transfer not answered",
        description:
          "A live transfer from the line was not answered (or only reached voicemail). Call the caller back; see the conversation transcript.",
        category: intent,
        department: routeIntent(f, pack, intent),
        priority: "P2",
        source: "ai",
      })
      .select(CASE_COLS)
      .single(),
    "callback case",
  ) as CaseRow;
  const ctx: Ctx = { db, actor: CONCIERGE_ACTOR, log };
  await background(notifyDepartment(ctx, f, pack, c));
}

/** Last-resort TwiML when something unexpected fails: never leave a caller in silence. */
async function failSafe(
  db: Db,
  params: URLSearchParams,
  isSms: boolean,
): Promise<Response> {
  let f: Facility | null = null;
  try {
    const to = params.get("To");
    if (to) f = await loadFacilityByPhone(db, to);
  } catch { /* fall through */ }
  if (isSms) {
    return xml(twiml(message(
      `Thanks for your message${
        f ? ` to ${f.name}` : ""
      }. A team member will follow up. If this is an emergency, call 911.`,
    )));
  }
  const l = voiceLang("en");
  const number = f
    ? (f.settings.oncall?.transfer_number ??
      f.settings.oncall?.charge_nurse?.phone)
    : null;
  if (number) {
    let node: TwimlNode;
    try {
      node = transferTo(number);
    } catch {
      node = dial(number, { action: "" }); // PUBLIC_FUNCTIONS_URL missing: plain transfer, no ladder
    }
    return xml(
      twiml(
        say(
          "I'm sorry, I'm having trouble right now. Connecting you to our team.",
          l,
        ),
        node,
      ),
    );
  }
  return xml(
    twiml(
      say(
        "I'm sorry, we're having technical trouble. If this is an emergency, hang up and dial 9-1-1. Please call back shortly.",
        l,
      ),
      hangup(),
    ),
  );
}

/**
 * <Dial> a responder. The numbers already tried travel in the (signed) action URL so dial-status can walk
 * the rest of the on-call ladder without repeating anyone. With a conversation id the transfer is screened:
 * the person answering must press 1, so a voicemail pickup does not count as answered.
 */
function transferTo(
  number: string,
  tried: string[] = [],
  convId?: string,
): TwimlNode {
  const x = [...tried, number];
  return dial(number, {
    action: selfUrl("dial-status", {
      x: x.join(","),
      s: Date.now(),
      ...(convId ? { c: convId } : {}),
    }),
    ...(convId ? { screenUrl: selfUrl("screen", { c: convId }) } : {}),
  });
}

// ============================================================================ voice

async function voiceStart(db: Db, p: URLSearchParams): Promise<Response> {
  const callSid = p.get("CallSid") ?? "";
  const facility = await loadFacilityByPhone(db, p.get("To") ?? "");
  if (!facility || !callSid) {
    return xml(
      twiml(
        say("We're sorry, this number is not in service.", voiceLang("en")),
        hangup(),
      ),
    );
  }
  const contact = await findOrCreateContact(db, facility, p.get("From"));
  const lang = contact?.language?.startsWith("es") ? "es" : "en";

  let conv = await conversationByCall(db, callSid);
  if (!conv) {
    const ins = await db
      .from("conversations")
      .insert({
        facility_id: facility.id,
        channel: "voice",
        contact_id: contact?.id ?? null,
        external_ref: callSid,
        language: lang,
      })
      .select(CONVERSATION_COLS)
      .single();
    if (ins.error?.code === "23505") {
      conv = await conversationByCall(db, callSid); // Twilio retried the webhook
    } else conv = must(ins, "create voice conversation") as Conversation;
  }
  if (!conv) throw new Error("voice conversation missing");

  const l = voiceFor(facility, lang);
  const greeting = voiceGreeting(
    facility,
    lang,
    await loadCarePack(db, facility.care_type),
  );
  await db.from("messages").insert({
    conversation_id: conv.id,
    author: "ai",
    body: greeting,
    meta: { kind: "greeting" },
  });
  log.info("call_start", {
    facility_id: facility.id,
    conversation_id: conv.id,
    known: !!contact && contact.kind !== "unknown",
    from: maskPhone(p.get("From")),
  });

  const prompts: TwimlNode[] = [say(greeting, l)];
  const offersSpanish = (facility.settings.ai?.languages ?? ["en", "es"])
    .includes("es");
  if (lang === "en" && offersSpanish) {
    prompts.push(
      say(
        "Para español, diga español.",
        voiceLang("es", undefined, facility.settings.ai?.voice_es),
      ),
    );
  }
  return xml(
    twiml(
      gather(selfUrl("gather", { n: 0, t: 1 }), l, prompts),
      ...noInputTail(l),
    ),
  );
}

/** Only reached if Twilio cannot fetch the Gather action; keeps the call from dropping silently. */
function noInputTail(l: VoiceLang): TwimlNode[] {
  return [
    say(
      es(l)
        ? "Lo siento, no le escuché. Adiós."
        : "Sorry, I didn't hear anything. Goodbye.",
      l,
    ),
    hangup(),
  ];
}

async function voiceGather(
  db: Db,
  p: URLSearchParams,
  url: URL,
  started: number,
): Promise<Response> {
  const callSid = p.get("CallSid") ?? "";
  const conv = await conversationByCall(db, callSid);
  if (!conv) return await voiceStart(db, p);
  const facility = (await loadFacility(db, conv.facility_id))!;
  const pack = await loadCarePack(db, facility.care_type);
  const contact = await loadContact(db, conv.contact_id);
  const n = Number(url.searchParams.get("n") ?? 0) || 0;
  const turn = Number(url.searchParams.get("t") ?? 1) || 1;
  const speech = (p.get("SpeechResult") ?? "").trim();
  let lang = conv.language ?? "en";

  // Silence: re-prompt twice, then hand to a person.
  if (!speech) {
    const l = voiceFor(facility, lang);
    if (n < 2) {
      const again = lang.startsWith("es")
        ? "Disculpe, no le escuché. ¿En qué le puedo ayudar?"
        : "Sorry, I didn't catch that. How can I help you?";
      return xml(
        twiml(
          gather(
            selfUrl("gather", { n: n + 1, t: turn + 1 }),
            l,
            say(again, l),
          ),
          ...noInputTail(l),
        ),
      );
    }
    const number = transferNumberFor(facility, {
      emergency: null,
      handoff: "other",
    });
    if (number) {
      const msg = lang.startsWith("es")
        ? "Le comunico con un miembro de nuestro equipo."
        : "Let me connect you with a member of our team.";
      return xml(twiml(say(msg, l), transferTo(number, [], conv.id)));
    }
    return xml(
      twiml(say(lang.startsWith("es") ? "Adiós." : "Goodbye.", l), hangup()),
    );
  }

  // "Español" switches the call language. A short Spanish phrase that reports danger ("¡fuego!", "se cayó") is a turn.
  if (
    /^\W*(español|espanol|en español|spanish)\W*$/i.test(speech) ||
    (lang === "en" && guessLanguage(speech) === "es" &&
      speech.split(/\s+/).length <= 3 &&
      !hasSafetySignal(speech, { hospice: isHospice(pack) }))
  ) {
    lang = "es";
    await db.from("conversations").update({ language: "es" }).eq("id", conv.id);
    const l = voiceFor(facility, "es");
    return xml(
      twiml(
        gather(
          selfUrl("gather", { n: 0, t: turn + 1 }),
          l,
          say("Claro. ¿En qué le puedo ayudar?", l),
        ),
        ...noInputTail(l),
      ),
    );
  }

  // The concierge runs detached from this webhook. If it answers within FILLER_AFTER_MS the caller hears the
  // reply straight away; otherwise they hear a short acknowledgement and ?step=wait delivers the reply.
  const turnP = handleTurn({
    db,
    log,
    facility,
    pack,
    conversation: conv,
    contact,
    channel: "voice",
    text: speech,
    callerPhone: p.get("From") ?? "",
    externalRef: `${callSid}:${turn}`,
    deadline: started + VOICE_TURN_BUDGET_MS,
  });
  const timer = new Promise<"slow">((r) =>
    setTimeout(() => r("slow"), FILLER_AFTER_MS)
  );
  const first = await Promise.race([
    turnP.then((r) => r, (e) => ({ error: e as unknown })),
    timer,
  ]);

  if (first === "slow") {
    detach(
      turnP.catch((e) =>
        log.error("voice_turn_failed", {
          conversation_id: conv.id,
          err: e instanceof Error ? e.message : String(e),
        })
      ),
    );
    const l = voiceFor(facility, guessLanguage(speech) ?? lang);
    // Same checks as the turn itself (emergency, allegation, a fall to check on), so the filler never sounds routine.
    const urgent = hasSafetySignal(speech, { hospice: isHospice(pack) });
    const filler = urgent
      ? (es(l)
        ? "Estoy avisando al personal ahora mismo. Por favor no cuelgue."
        : "I'm alerting our staff right now. Please stay on the line.")
      : (es(l) ? "Un momento, por favor." : "One moment while I check that.");
    log.info("turn_filler", {
      conversation_id: conv.id,
      turn,
      ms: Date.now() - started,
    });
    return xml(
      twiml(say(filler, l), redirect(selfUrl("wait", { t: turn, k: 0 }))),
    );
  }
  if ("error" in first) throw first.error;
  return await voiceOutcome(db, facility, pack, conv, first, turn, started);
}

/** Polls for the reply of a voice turn that outlived FILLER_AFTER_MS (see voiceGather). */
async function voiceWait(
  db: Db,
  p: URLSearchParams,
  url: URL,
): Promise<Response> {
  const started = Date.now();
  const callSid = p.get("CallSid") ?? "";
  const turn = Number(url.searchParams.get("t") ?? 1) || 1;
  const k = Number(url.searchParams.get("k") ?? 0) || 0;
  const conv = await conversationByCall(db, callSid);
  if (!conv) return xml(twiml(hangup()));
  const facility = (await loadFacility(db, conv.facility_id))!;
  const pack = await loadCarePack(db, facility.care_type);
  const ref = `${callSid}:${turn}`;

  while (Date.now() - started < WAIT_POLL_MS) {
    const r = await db
      .from("messages")
      .select("body, meta")
      .eq("conversation_id", conv.id)
      .eq("author", "ai")
      .eq("meta->>reply_to", ref)
      .limit(1);
    const m = r.data?.[0] as
      | { body: string; meta: Record<string, unknown> }
      | undefined;
    if (m) {
      const meta = m.meta ?? {};
      const handoff = typeof meta.handoff === "string" ? meta.handoff : null;
      const emergency = typeof meta.emergency === "string"
        ? meta.emergency
        : null;
      const action = (["continue", "handoff", "emergency", "end"].includes(
          String(meta.action),
        )
        ? meta.action
        : "continue") as TurnAction;
      const language = typeof meta.language === "string"
        ? meta.language
        : conv.language ?? "en";
      return await voiceOutcome(
        db,
        facility,
        pack,
        conv,
        {
          reply: m.body,
          action,
          transferNumber: action === "handoff" || action === "emergency"
            ? transferNumberFor(facility, { emergency, handoff })
            : null,
          language,
          caseIds: [],
          silent: false,
        },
        turn,
        started,
      );
    }
    await new Promise((r) => setTimeout(r, 400));
  }

  const l = voiceFor(facility, conv.language);
  if (k < 1) {
    return xml(
      twiml(
        say(
          es(l)
            ? "Sigo en ello, gracias por esperar."
            : "Still working on that, thanks for holding.",
          l,
        ),
        redirect(selfUrl("wait", { t: turn, k: k + 1 })),
      ),
    );
  }
  // The turn failed or is far too slow: never strand the caller.
  log.error("voice_turn_timeout", { conversation_id: conv.id, turn });
  const number = transferNumberFor(facility, {
    emergency: null,
    handoff: "error",
  });
  if (number) {
    return xml(
      twiml(
        say(
          es(l)
            ? "Le comunico con un miembro de nuestro equipo."
            : "Let me connect you with a member of our team.",
          l,
        ),
        transferTo(number, [], conv.id),
      ),
    );
  }
  await ensureCallbackCase(db, facility, pack, conv);
  return xml(twiml(
    say(
      es(l)
        ? "Lo siento, tengo problemas en este momento. Un miembro del equipo le llamará pronto. Si es una emergencia, cuelgue y llame al 9-1-1."
        : "I'm sorry, I'm having trouble right now. A team member will call you back soon. If this is an emergency, hang up and dial 9-1-1.",
      l,
    ),
    hangup(),
  ));
}

/** TwiML for a finished concierge turn (from voiceGather directly, or from voiceWait). */
async function voiceOutcome(
  db: Db,
  facility: Facility,
  pack: CarePack,
  conv: Conversation,
  result: TurnResult,
  turn: number,
  started: number,
): Promise<Response> {
  const l = voiceFor(facility, result.language);

  if (result.silent) {
    // Twilio retried this turn (our first answer was too slow). Repeat the last reply if there is one.
    const last = await db.from("messages").select("body").eq(
      "conversation_id",
      conv.id,
    ).eq("author", "ai").order("at", { ascending: false }).limit(1);
    const body = (last.data?.[0]?.body as string | undefined) ??
      (es(l) ? "¿En qué más le puedo ayudar?" : "How else can I help?");
    return xml(
      twiml(
        gather(selfUrl("gather", { n: 0, t: turn + 1 }), l, say(body, l)),
        ...noInputTail(l),
      ),
    );
  }

  log.info("turn", {
    conversation_id: conv.id,
    action: result.action,
    cases: result.caseIds.length,
    ms: Date.now() - started,
  });
  switch (result.action) {
    case "end":
      return xml(twiml(say(result.reply, l), hangup()));
    case "handoff":
    case "emergency": {
      if (result.transferNumber) {
        return xml(
          twiml(
            say(result.reply, l),
            transferTo(result.transferNumber, [], conv.id),
          ),
        );
      }
      await ensureCallbackCase(db, facility, pack, conv);
      const sorry = es(l)
        ? "Un miembro de nuestro equipo le llamará lo antes posible. Si es una emergencia, cuelgue y llame al 9-1-1."
        : "A member of our team will call you back as soon as possible. If this is an emergency, hang up and dial 9-1-1.";
      return xml(twiml(say(result.reply, l), say(sorry, l), hangup()));
    }
    default:
      return xml(
        twiml(
          gather(
            selfUrl("gather", { n: 0, t: turn + 1 }),
            l,
            say(result.reply, l),
          ),
          ...noInputTail(l),
        ),
      );
  }
}

const SCREEN_REASON: Record<string, string> = {
  caller_request: "a caller asked for a team member",
  clinical: "a clinical question",
  complaint: "a complaint",
  upset: "an upset caller",
  low_confidence: "a question the concierge could not answer",
  billing: "a billing question",
  passcode: "a caller who could not be verified",
  allegation: "an allegation of abuse or neglect",
  error: "a caller the concierge could not help",
};

/** Played to the person answering a transfer, before the caller is connected: press 1 to accept. */
async function screen(db: Db, url: URL): Promise<Response> {
  const convId = url.searchParams.get("c") ?? "";
  const r = await db.from("conversations").select("facility_id, handoff_reason")
    .eq("id", convId).maybeSingle();
  const row = r.data as
    | { facility_id: string; handoff_reason: string | null }
    | null;
  const facility = row ? await loadFacility(db, row.facility_id) : null;
  const l = voiceLang("en");
  const why = row?.handoff_reason?.startsWith("emergency:")
    ? `an EMERGENCY: ${row.handoff_reason.slice(10).replace(/_/g, " ")}`
    : SCREEN_REASON[row?.handoff_reason ?? ""] ??
      "a caller who needs a team member";
  const prompt = say(
    `${
      facility?.name ?? "Family Concierge"
    } line, transferring ${why}. Press 1 to accept the call.`,
    l,
  );
  return xml(twiml(
    gatherDigits(selfUrl("screen-accept", { c: convId }), [prompt, prompt], 6),
    hangup(),
  ));
}

async function screenAccept(
  db: Db,
  p: URLSearchParams,
  url: URL,
): Promise<Response> {
  const convId = url.searchParams.get("c") ?? "";
  if ((p.get("Digits") ?? "").trim() !== "1") return xml(twiml(hangup()));
  await db.from("conversations").update({
    transfer_accepted_at: new Date().toISOString(),
  }).eq("id", convId);
  return xml(twiml()); // empty response: Twilio bridges the call
}

/**
 * After a <Dial>: if nobody accepted (no answer, busy, or answered by voicemail without pressing 1), try
 * the next rung of the on-call ladder, then promise a call-back.
 */
async function dialStatus(
  db: Db,
  p: URLSearchParams,
  url: URL,
): Promise<Response> {
  const status = p.get("DialCallStatus") ?? "";
  const conv = await conversationByCall(db, p.get("CallSid") ?? "");
  if (!conv) return xml(twiml(hangup()));
  if (status === "completed" || status === "answered") {
    const screened = !!url.searchParams.get("c");
    if (!screened) return xml(twiml(hangup()));
    const since = Number(url.searchParams.get("s") ?? 0) || 0;
    const acc = await db.from("conversations").select("transfer_accepted_at")
      .eq("id", conv.id).maybeSingle();
    const at = (acc.data as { transfer_accepted_at: string | null } | null)
      ?.transfer_accepted_at;
    if (at && Date.parse(at) >= since - 2000) return xml(twiml(hangup())); // a person accepted and talked
  }
  const facility = (await loadFacility(db, conv.facility_id))!;
  const pack = await loadCarePack(db, facility.care_type);
  const l = voiceFor(facility, conv.language);
  const tried = (url.searchParams.get("x") ?? "").split(",").filter(Boolean);
  const oc = facility.settings.oncall ?? {};
  const numbers = [
    oc.transfer_number,
    oc.charge_nurse?.phone,
    oc.administrator?.phone,
    ...(oc.ladder ?? []).map((r) => r.phone),
  ].filter((x): x is string => !!x);
  const next = numbers.find((x) => !tried.includes(x));
  await audit(db, CONCIERGE_ACTOR, {
    org_id: facility.org_id,
    facility_id: facility.id,
    action: "transfer_unanswered",
    entity: "conversations",
    entity_id: conv.id,
    detail: {
      dial_status: status === "completed" || status === "answered"
        ? "not_accepted"
        : status,
      attempts: tried.length,
    },
  }, log);
  if (next && tried.length < 3) {
    const hold = es(l)
      ? "Sigo intentando comunicarle con el equipo. Por favor espere."
      : "I'm still trying to reach a team member. Please hold.";
    return xml(twiml(say(hold, l), transferTo(next, tried, conv.id)));
  }
  await ensureCallbackCase(db, facility, pack, conv);
  const sorry = es(l)
    ? "Lo siento, nadie está disponible en este momento. Registré su solicitud y un miembro del equipo le llamará lo antes posible. Si es una emergencia, cuelgue y llame al 9-1-1."
    : "I'm sorry, no one is available right now. I've logged your request and a team member will call you back as soon as possible. If this is an emergency, hang up and dial 9-1-1.";
  return xml(twiml(say(sorry, l), hangup()));
}

/** Call status callback: close the conversation when the call ends. */
async function callStatus(db: Db, p: URLSearchParams): Promise<Response> {
  const st = p.get("CallStatus") ?? "";
  if (["completed", "busy", "failed", "no-answer", "canceled"].includes(st)) {
    const callSid = p.get("CallSid") ?? "";
    const now = new Date().toISOString();
    await db.from("conversations").update({ ended_at: now }).eq(
      "channel",
      "voice",
    ).eq("external_ref", callSid).is("ended_at", null);
    await db.from("conversations").update({ status: "closed" }).eq(
      "channel",
      "voice",
    ).eq("external_ref", callSid).eq("status", "open");
  }
  return xml(twiml());
}

// ============================================================================ SMS

async function smsStatus(db: Db, p: URLSearchParams): Promise<Response> {
  const sid = p.get("MessageSid");
  const st = p.get("MessageStatus");
  const map: Record<string, string> = {
    delivered: "delivered",
    undelivered: "failed",
    failed: "failed",
  };
  if (sid && st && map[st]) {
    await db
      .from("outbound_messages")
      .update({
        status: map[st],
        ...(map[st] === "failed"
          ? { error: `twilio:${p.get("ErrorCode") ?? "unknown"}` }
          : {}),
      })
      .eq("provider_id", sid);
  }
  return xml(twiml());
}

async function handleSms(
  db: Db,
  p: URLSearchParams,
  started: number,
): Promise<Response> {
  const sid = p.get("MessageSid")!;
  const from = p.get("From");
  const facility = await loadFacilityByPhone(db, p.get("To") ?? "");
  if (!facility) return xml(twiml());
  let body = (p.get("Body") ?? "").trim();
  if (!body && Number(p.get("NumMedia") ?? 0) > 0) {
    body = "(sent a photo or attachment)";
  }
  if (!body) return xml(twiml());

  // Idempotency: Twilio may retry a webhook; a MessageSid is processed once.
  const seen = await db.from("messages").select("id").eq(
    "facility_id",
    facility.id,
  ).eq("external_ref", sid).limit(1);
  if (seen.data?.length) return xml(twiml());

  const contact = await findOrCreateContact(db, facility, from);
  const pack = await loadCarePack(db, facility.care_type);

  // Opt-out / opt-in / help (TCPA). Revocations in plain words ("please stop texting me") count too
  // (FCC 2024 rule); we confirm those ourselves because Twilio only handles the exact keywords.
  // A bare YES opts back in only a number that is opted out; otherwise it is an ordinary reply (a call-off YES).
  // Safety comes first (SPEC §5): "stop he can't breathe" is not an opt-out at all, and a message that revokes
  // consent and also reports an emergency ("stop texting me, there's a fire") is recorded as an opt-out but still
  // goes through the concierge turn below, so staff are paged; the opt-out is confirmed after the safety reply.
  const decision = smsKeywordDecision(body, {
    optedOut: !!contact?.sms_opted_out_at,
    hospice: isHospice(pack),
  });
  const kw = decision.keyword;
  let stopAfterTurn: string | null = null;
  let stopTourLabel: string | null = null;
  if (kw && contact) {
    const spanish = isSpanishKeyword(body) ||
      (contact.language ?? "en").startsWith("es") ||
      guessLanguage(body) === "es";
    const now = new Date().toISOString();
    if (kw === "stop") {
      await db.from("contacts").update({
        sms_opted_out_at: now,
        consent_sms: false,
      }).eq("facility_id", facility.id).eq("phone", contact.phone!);
      // A booked tour stays booked: when we answer the STOP ourselves the prospect is told so, with the time worked out
      // now in the building's time zone (an exact STOP is answered by Twilio's own text instead).
      const live = await liveTourFor(
        { db, actor: CONCIERGE_ACTOR, log },
        facility,
        contact.id,
      ).catch(() => null);
      if (live) {
        stopTourLabel = slotLabel(
          Date.parse(live.at),
          spanish ? "es" : "en",
          Date.now(),
          facility.timezone,
        );
      }
      // A booked tour stays booked, but the reminder can no longer go out: tell the sales team (SPEC 3.8).
      await background(
        alertOptOutWithTour(
          { db, actor: CONCIERGE_ACTOR, log },
          facility,
          pack,
          contact,
          { body, exact: twilioHandlesKeyword(body) },
        ),
      );
    } else if (kw === "start") {
      await db.from("contacts").update({
        sms_opted_out_at: null,
        consent_sms: true,
        consent_sms_at: now,
      }).eq("facility_id", facility.id).eq("phone", contact.phone!);
    }
    await audit(db, CONCIERGE_ACTOR, {
      org_id: facility.org_id,
      facility_id: facility.id,
      action: `sms_keyword_${kw}`,
      entity: "contacts",
      entity_id: contact.id,
      detail: {
        exact_keyword: twilioHandlesKeyword(body),
        spanish,
        safety_first: decision.safetyFirst,
      },
    }, log);
    if (decision.safetyFirst) {
      stopAfterTurn = smsStopConfirmation(facility, spanish, stopTourLabel);
    } else {
      // More words than the keyword ("stop texting me, nobody has seen my dad since breakfast"): the model screens
      // it once (SPEC §5, the second net) and, if staff were paged, the safety reply goes before the keyword answer.
      const paged = worthScreening(body)
        ? (await screenText(
          db,
          facility,
          pack,
          contact,
          body,
          sid,
          from,
          started,
        )) ?? ""
        : "";
      const answer = kw === "help"
        ? smsHelpText(facility, spanish)
        : kw === "stop" && !twilioHandlesKeyword(body)
        ? smsStopConfirmation(facility, spanish, stopTourLabel)
        : kw === "start" && !twilioHandlesOptIn(body)
        ? smsStartConfirmation(facility, spanish)
        : "";
      const out = [paged, answer].filter(Boolean).join(" ");
      return xml(out ? twiml(message(out)) : twiml());
    }
  }

  // A staff member confirming a call-off or answering a shift offer. Checked for every contact row with this
  // phone, so a CNA who is also on file as a family member still reaches the call-off flow. A reply that also
  // reports danger ("nope, still no sign of Mr. Aldana anywhere") goes to the concierge turn: safety comes first.
  const yn =
    stopAfterTurn || hasSafetySignal(body, { hospice: isHospice(pack) })
      ? null
      : detectOfferReply(body);
  if (yn && from && E164.test(from)) {
    const ctx: Ctx = { db, actor: CONCIERGE_ACTOR, log };
    const staffRows = (await contactsByPhone(db, facility, from)).filter((c) =>
      c.kind === "staff"
    );
    for (const staff of staffRows) {
      const reply = (await confirmCallOff(ctx, facility, staff, yn)) ??
        (await handleOfferReply(ctx, facility, staff, yn));
      if (reply) {
        const conv = await smsConversation(db, facility, staff, body);
        // A longer reply ("yes I'll take it, and the man in 12 is on the floor") is also screened by the model,
        // which stores the inbound message and pages staff if it reports danger.
        const paged = worthScreening(body)
          ? await screenText(
            db,
            facility,
            pack,
            staff,
            body,
            sid,
            from,
            started,
            conv,
          )
          : null;
        await db.from("messages").insert([
          ...(paged === null
            ? [{
              conversation_id: conv.id,
              author: "caller",
              body,
              external_ref: sid,
              meta: { channel: "sms", kind: "offer_reply" },
            }]
            : []),
          {
            conversation_id: conv.id,
            author: "ai",
            body: reply,
            meta: { kind: "offer_reply", answer: yn },
          },
        ]);
        await db.from("conversations").update({ intent: "staff_call_off" }).eq(
          "id",
          conv.id,
        );
        return xml(twiml(message([paged, reply].filter(Boolean).join(" "))));
      }
    }
  }

  const conv = await smsConversation(db, facility, contact, body);
  const result = await handleTurn({
    db,
    log,
    facility,
    pack,
    conversation: conv,
    contact,
    channel: "sms",
    text: body,
    callerPhone: from ?? "",
    externalRef: sid,
    deadline: started + TURN_BUDGET_MS,
  });
  log.info("sms_turn", {
    conversation_id: conv.id,
    action: result.action,
    silent: result.silent,
    ms: Date.now() - started,
  });
  const reply = [result.silent ? "" : result.reply, stopAfterTurn ?? ""].filter(
    Boolean,
  ).join(" ");
  return xml(reply ? twiml(message(reply)) : twiml());
}

/**
 * The concierge's safety screen for a text this function answers itself (an opt-out, HELP, a shift-offer reply):
 * the message is stored in the contact's thread, and the reply is the safety script if staff were paged, else "".
 * null if the screen itself failed (the message may not be stored); the keyword or offer answer still goes out.
 */
async function screenText(
  db: Db,
  facility: Facility,
  pack: CarePack,
  contact: Contact | null,
  body: string,
  sid: string,
  from: string | null,
  started: number,
  conv?: Conversation,
): Promise<string | null> {
  try {
    const conversation = conv ??
      (await smsConversation(db, facility, contact, body));
    const r = await handleTurn({
      db,
      log,
      facility,
      pack,
      conversation,
      contact,
      channel: "sms",
      text: body,
      callerPhone: from ?? "",
      externalRef: sid,
      deadline: started + TURN_BUDGET_MS,
      screenOnly: true,
    });
    log.info("sms_screen", {
      conversation_id: conversation.id,
      action: r.action,
      silent: r.silent,
      ms: Date.now() - started,
    });
    return r.silent ? "" : r.reply;
  } catch (e) {
    log.error("sms_screen_failed", {
      err: e instanceof Error ? e.message : String(e),
    });
    return null;
  }
}

/** One SMS thread per contact: reuse the open thread if it was active in the last 24 hours. */
async function smsConversation(
  db: Db,
  f: Facility,
  contact: Contact | null,
  firstText: string,
): Promise<Conversation> {
  if (contact) {
    const since = new Date(Date.now() - 24 * 3600_000).toISOString();
    const r = await db
      .from("conversations")
      .select(CONVERSATION_COLS)
      .eq("facility_id", f.id)
      .eq("channel", "sms")
      .eq("contact_id", contact.id)
      .in("status", ["open", "handed_off"])
      .gte("last_message_at", since)
      .order("last_message_at", { ascending: false })
      .limit(1);
    const hit = (must(r, "sms conversation") as Conversation[])[0];
    if (hit) return hit;
  }
  const lang = guessLanguage(firstText) ?? contact?.language ?? "en";
  return must(
    await db
      .from("conversations")
      .insert({
        facility_id: f.id,
        channel: "sms",
        contact_id: contact?.id ?? null,
        language: lang,
      })
      .select(CONVERSATION_COLS)
      .single(),
    "create sms conversation",
  ) as Conversation;
}
