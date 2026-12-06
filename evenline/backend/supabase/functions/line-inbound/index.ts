// line-inbound — Twilio webhook for every facility phone number (voice + SMS).
//
// Configure each Twilio number (see README):
//   A call comes in      POST {PUBLIC_FUNCTIONS_URL}/line-inbound
//   Call status changes  POST {PUBLIC_FUNCTIONS_URL}/line-inbound?step=status
//   A message comes in   POST {PUBLIC_FUNCTIONS_URL}/line-inbound
//   Fallback URL         a TwiML Bin that <Dial>s the front desk (used if this function is down)
//
// Voice loop:  greet -> <Gather input="speech"> -> ?step=gather -> concierge -> <Say> + <Gather> ... ;
//              hand-off/emergency -> <Dial> on-call (?step=dial-status walks the ladder if nobody answers).
// SMS:         STOP/START/HELP, call-off YES/NO replies, then the concierge; reply is TwiML <Message>.
//
// Every request must carry a valid X-Twilio-Signature (HMAC-SHA1 with TWILIO_AUTH_TOKEN). verify_jwt is off
// for this function in config.toml because Twilio cannot send a Supabase JWT.
import { type Db, loadCarePack, loadFacility, loadFacilityByPhone, must, routeIntent, serviceClient } from "../_shared/db.ts";
import { ConfigError, functionsBaseUrl, optEnv } from "../_shared/env.ts";
import { background, xml } from "../_shared/http.ts";
import { logger, maskPhone } from "../_shared/log.ts";
import { audit } from "../_shared/audit.ts";
import { CONCIERGE_ACTOR, guessLanguage, handleTurn, transferNumberFor } from "../_shared/concierge.ts";
import { type Ctx, handleOfferReply, notifyDepartment } from "../_shared/notify-core.ts";
import { detectOfferReply, detectSmsKeyword } from "../_shared/safety.ts";
import { dial, gather, hangup, message, say, twiml, type TwimlNode, validateTwilioRequest, type VoiceLang, voiceLang } from "../_shared/twilio.ts";
import type { CarePack, CaseRow, Contact, Conversation, Facility } from "../_shared/types.ts";
import { CASE_COLS, CONTACT_COLS, CONVERSATION_COLS } from "../_shared/types.ts";

const FN = "line-inbound";
const log = logger(FN);
const E164 = /^\+[1-9]\d{6,14}$/;
/** Twilio gives a webhook 15 s; we budget ~11.5 s for the concierge and keep the rest for I/O. */
const TURN_BUDGET_MS = 11_500;

Deno.serve(async (req) => {
  const started = Date.now();
  if (req.method !== "POST") return new Response("Method Not Allowed", { status: 405 });
  const url = new URL(req.url);
  const step = url.searchParams.get("step") ?? "";

  let params: URLSearchParams;
  try {
    params = new URLSearchParams(await req.text());
  } catch {
    return new Response("Bad Request", { status: 400 });
  }

  try {
    if (!(await validateTwilioRequest(req, params, FN, optEnv("PUBLIC_FUNCTIONS_URL")))) {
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
    if (step === "dial-status") return await dialStatus(db, params, url);
    if (step === "gather") return await voiceGather(db, params, url, started);
    return await voiceStart(db, params);
  } catch (e) {
    log.error("unhandled", { step, sms: isSms, err: e instanceof Error ? e.message : String(e), config: e instanceof ConfigError });
    return await failSafe(db, params, isSms);
  }
});

// ============================================================================ helpers

function selfUrl(step: string, extra: Record<string, string | number> = {}): string {
  const q = new URLSearchParams({ step, ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, String(v)])) });
  return `${functionsBaseUrl()}/${FN}?${q}`;
}

/** Contact for a caller number. A number can be on file more than once (e.g. family of two residents and staff). */
async function findOrCreateContact(db: Db, f: Facility, phone: string | null): Promise<Contact | null> {
  if (!phone || !E164.test(phone)) return null; // blocked / anonymous caller ID
  const rows = must(await db.from("contacts").select(CONTACT_COLS).eq("facility_id", f.id).eq("phone", phone).limit(10), "contacts by phone") as Contact[];
  const rank = (c: Contact) =>
    (c.kind === "family" || c.kind === "resident" ? 0 : c.kind === "staff" ? 1 : c.kind === "unknown" ? 3 : 2) - (c.has_passcode ? 0.5 : 0);
  if (rows.length) return rows.sort((a, b) => rank(a) - rank(b))[0];
  const ins = await db.from("contacts").insert({ facility_id: f.id, kind: "unknown", phone }).select(CONTACT_COLS).single();
  return must(ins, "create contact") as Contact;
}

async function conversationByCall(db: Db, callSid: string): Promise<Conversation | null> {
  const r = await db.from("conversations").select(CONVERSATION_COLS).eq("channel", "voice").eq("external_ref", callSid).maybeSingle();
  return must(r, "conversation by call") as Conversation | null;
}

async function loadContact(db: Db, id: string | null): Promise<Contact | null> {
  if (!id) return null;
  return must(await db.from("contacts").select(CONTACT_COLS).eq("id", id).maybeSingle(), "contact") as Contact | null;
}

function voiceFor(f: Facility, lang: string | null | undefined) {
  return voiceLang(lang, f.settings.ai?.voice, f.settings.ai?.voice_es);
}

/** Opens (once) a P2 call-back case when a live transfer could not reach anyone. */
async function ensureCallbackCase(db: Db, f: Facility, pack: CarePack, conv: Conversation) {
  const open = must(
    await db.from("cases").select("id").eq("conversation_id", conv.id).in("status", ["new", "assigned", "in_progress"]).limit(1),
    "open cases",
  ) as unknown[];
  if (open.length) return;
  const intent = conv.intent && pack.intents[conv.intent] && conv.intent !== "emergency" ? conv.intent : "other";
  const c = must(
    await db
      .from("cases")
      .insert({
        facility_id: f.id,
        conversation_id: conv.id,
        contact_id: conv.contact_id,
        title: "Call back: transfer not answered",
        description: "A live transfer from the line was not answered. Call the caller back; see the conversation transcript.",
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
async function failSafe(db: Db, params: URLSearchParams, isSms: boolean): Promise<Response> {
  let f: Facility | null = null;
  try {
    const to = params.get("To");
    if (to) f = await loadFacilityByPhone(db, to);
  } catch { /* fall through */ }
  if (isSms) {
    return xml(twiml(message(
      `Thanks for your message${f ? ` to ${f.name}` : ""}. A team member will follow up. If this is an emergency, call 911.`,
    )));
  }
  const l = voiceLang("en");
  const number = f ? (f.settings.oncall?.transfer_number ?? f.settings.oncall?.charge_nurse?.phone) : null;
  if (number) {
    let node: TwimlNode;
    try {
      node = transferTo(number);
    } catch {
      node = dial(number, { action: "" }); // PUBLIC_FUNCTIONS_URL missing: plain transfer, no ladder
    }
    return xml(twiml(say("I'm sorry, I'm having trouble right now. Connecting you to our team.", l), node));
  }
  return xml(twiml(say("I'm sorry, we're having technical trouble. If this is an emergency, hang up and dial 9-1-1. Please call back shortly.", l), hangup()));
}

/**
 * <Dial> a responder. The numbers already tried travel in the (signed) action URL so dial-status can walk
 * the rest of the on-call ladder without repeating anyone.
 */
function transferTo(number: string, tried: string[] = []): TwimlNode {
  const x = [...tried, number];
  return dial(number, { action: selfUrl("dial-status", { x: x.join(",") }) });
}

// ============================================================================ voice

async function voiceStart(db: Db, p: URLSearchParams): Promise<Response> {
  const callSid = p.get("CallSid") ?? "";
  const facility = await loadFacilityByPhone(db, p.get("To") ?? "");
  if (!facility || !callSid) {
    return xml(twiml(say("We're sorry, this number is not in service.", voiceLang("en")), hangup()));
  }
  const contact = await findOrCreateContact(db, facility, p.get("From"));
  const lang = contact?.language?.startsWith("es") ? "es" : "en";

  let conv = await conversationByCall(db, callSid);
  if (!conv) {
    const ins = await db
      .from("conversations")
      .insert({ facility_id: facility.id, channel: "voice", contact_id: contact?.id ?? null, external_ref: callSid, language: lang })
      .select(CONVERSATION_COLS)
      .single();
    if (ins.error?.code === "23505") conv = await conversationByCall(db, callSid); // Twilio retried the webhook
    else conv = must(ins, "create voice conversation") as Conversation;
  }
  if (!conv) throw new Error("voice conversation missing");

  const l = voiceFor(facility, lang);
  const greeting = facility.settings.ai?.greeting ??
    (lang === "es"
      ? `Gracias por llamar a ${facility.name}. Le atiende el asistente virtual. Si es una emergencia médica, cuelgue y llame al 9-1-1. ¿En qué le puedo ayudar?`
      : `Thank you for calling ${facility.name}. This is the virtual concierge. If this is a medical emergency, please hang up and dial 9-1-1. How can I help you today?`);
  await db.from("messages").insert({ conversation_id: conv.id, author: "ai", body: greeting, meta: { kind: "greeting" } });
  log.info("call_start", { facility_id: facility.id, conversation_id: conv.id, known: !!contact && contact.kind !== "unknown", from: maskPhone(p.get("From")) });

  const prompts: TwimlNode[] = [say(greeting, l)];
  const offersSpanish = (facility.settings.ai?.languages ?? ["en", "es"]).includes("es");
  if (lang === "en" && offersSpanish) prompts.push(say("Para español, diga español.", voiceLang("es", undefined, facility.settings.ai?.voice_es)));
  return xml(twiml(gather(selfUrl("gather", { n: 0, t: 1 }), l, prompts), ...noInputTail(l)));
}

/** Only reached if Twilio cannot fetch the Gather action; keeps the call from dropping silently. */
function noInputTail(l: VoiceLang): TwimlNode[] {
  return [say(l.code === "es-US" ? "Lo siento, no le escuché. Adiós." : "Sorry, I didn't hear anything. Goodbye.", l), hangup()];
}

async function voiceGather(db: Db, p: URLSearchParams, url: URL, started: number): Promise<Response> {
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
      const again = lang.startsWith("es") ? "Disculpe, no le escuché. ¿En qué le puedo ayudar?" : "Sorry, I didn't catch that. How can I help you?";
      return xml(twiml(gather(selfUrl("gather", { n: n + 1, t: turn + 1 }), l, say(again, l)), ...noInputTail(l)));
    }
    const number = transferNumberFor(facility, { emergency: null, handoff: "other" });
    if (number) {
      const msg = lang.startsWith("es") ? "Le comunico con un miembro de nuestro equipo." : "Let me connect you with a member of our team.";
      return xml(twiml(say(msg, l), transferTo(number)));
    }
    return xml(twiml(say(lang.startsWith("es") ? "Adiós." : "Goodbye.", l), hangup()));
  }

  // "Español" switches the call language.
  if (/^\W*(español|espanol|en español|spanish)\W*$/i.test(speech) || (lang === "en" && guessLanguage(speech) === "es" && speech.split(/\s+/).length <= 3)) {
    lang = "es";
    await db.from("conversations").update({ language: "es" }).eq("id", conv.id);
    const l = voiceFor(facility, "es");
    return xml(twiml(gather(selfUrl("gather", { n: 0, t: turn + 1 }), l, say("Claro. ¿En qué le puedo ayudar?", l)), ...noInputTail(l)));
  }

  const result = await handleTurn({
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
    deadline: started + TURN_BUDGET_MS,
  });
  const l = voiceFor(facility, result.language);

  if (result.silent) {
    // Twilio retried this turn (our first answer was too slow). Repeat the last reply if there is one.
    const last = await db.from("messages").select("body").eq("conversation_id", conv.id).eq("author", "ai").order("at", { ascending: false }).limit(1);
    const body = (last.data?.[0]?.body as string | undefined) ?? (l.code === "es-US" ? "¿En qué más le puedo ayudar?" : "How else can I help?");
    return xml(twiml(gather(selfUrl("gather", { n: 0, t: turn + 1 }), l, say(body, l)), ...noInputTail(l)));
  }

  log.info("turn", { conversation_id: conv.id, action: result.action, cases: result.caseIds.length, ms: Date.now() - started });
  switch (result.action) {
    case "end":
      return xml(twiml(say(result.reply, l), hangup()));
    case "handoff":
    case "emergency": {
      if (result.transferNumber) {
        return xml(twiml(say(result.reply, l), transferTo(result.transferNumber)));
      }
      await ensureCallbackCase(db, facility, pack, conv);
      const sorry = l.code === "es-US"
        ? "Un miembro de nuestro equipo le llamará lo antes posible. Si es una emergencia, cuelgue y llame al 9-1-1."
        : "A member of our team will call you back as soon as possible. If this is an emergency, hang up and dial 9-1-1.";
      return xml(twiml(say(result.reply, l), say(sorry, l), hangup()));
    }
    default:
      return xml(twiml(gather(selfUrl("gather", { n: 0, t: turn + 1 }), l, say(result.reply, l)), ...noInputTail(l)));
  }
}

/** After a <Dial>: if nobody answered, try the next rung of the on-call ladder, then promise a call-back. */
async function dialStatus(db: Db, p: URLSearchParams, url: URL): Promise<Response> {
  const status = p.get("DialCallStatus") ?? "";
  if (status === "completed" || status === "answered") return xml(twiml(hangup()));
  const conv = await conversationByCall(db, p.get("CallSid") ?? "");
  if (!conv) return xml(twiml(hangup()));
  const facility = (await loadFacility(db, conv.facility_id))!;
  const pack = await loadCarePack(db, facility.care_type);
  const l = voiceFor(facility, conv.language);
  const tried = (url.searchParams.get("x") ?? "").split(",").filter(Boolean);
  const oc = facility.settings.oncall ?? {};
  const numbers = [oc.transfer_number, oc.charge_nurse?.phone, ...(oc.ladder ?? []).map((r) => r.phone)].filter((x): x is string => !!x);
  const next = numbers.find((x) => !tried.includes(x));
  await audit(db, CONCIERGE_ACTOR, {
    org_id: facility.org_id,
    facility_id: facility.id,
    action: "transfer_unanswered",
    entity: "conversations",
    entity_id: conv.id,
    detail: { dial_status: status, attempts: tried.length },
  }, log);
  if (next && tried.length < 3) {
    const hold = l.code === "es-US" ? "Sigo intentando comunicarle con el equipo. Por favor espere." : "I'm still trying to reach a team member. Please hold.";
    return xml(twiml(say(hold, l), transferTo(next, tried)));
  }
  await ensureCallbackCase(db, facility, pack, conv);
  const sorry = l.code === "es-US"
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
    await db.from("conversations").update({ ended_at: now }).eq("channel", "voice").eq("external_ref", callSid).is("ended_at", null);
    await db.from("conversations").update({ status: "closed" }).eq("channel", "voice").eq("external_ref", callSid).eq("status", "open");
  }
  return xml(twiml());
}

// ============================================================================ SMS

async function smsStatus(db: Db, p: URLSearchParams): Promise<Response> {
  const sid = p.get("MessageSid");
  const st = p.get("MessageStatus");
  const map: Record<string, string> = { delivered: "delivered", undelivered: "failed", failed: "failed" };
  if (sid && st && map[st]) {
    await db
      .from("outbound_messages")
      .update({ status: map[st], ...(map[st] === "failed" ? { error: `twilio:${p.get("ErrorCode") ?? "unknown"}` } : {}) })
      .eq("provider_id", sid);
  }
  return xml(twiml());
}

async function handleSms(db: Db, p: URLSearchParams, started: number): Promise<Response> {
  const sid = p.get("MessageSid")!;
  const from = p.get("From");
  const facility = await loadFacilityByPhone(db, p.get("To") ?? "");
  if (!facility) return xml(twiml());
  let body = (p.get("Body") ?? "").trim();
  if (!body && Number(p.get("NumMedia") ?? 0) > 0) body = "(sent a photo or attachment)";
  if (!body) return xml(twiml());

  // Idempotency: Twilio may retry a webhook; a MessageSid is processed once.
  const seen = await db.from("messages").select("id").eq("facility_id", facility.id).eq("external_ref", sid).limit(1);
  if (seen.data?.length) return xml(twiml());

  const contact = await findOrCreateContact(db, facility, from);

  // Carrier keywords (TCPA). Twilio's own opt-out handling sends the STOP/START confirmations.
  const kw = detectSmsKeyword(body);
  if (kw && contact) {
    const now = new Date().toISOString();
    if (kw === "stop") {
      await db.from("contacts").update({ sms_opted_out_at: now, consent_sms: false }).eq("facility_id", facility.id).eq("phone", contact.phone!);
    } else if (kw === "start") {
      await db.from("contacts").update({ sms_opted_out_at: null, consent_sms: true, consent_sms_at: now }).eq("facility_id", facility.id).eq("phone", contact.phone!);
    }
    await audit(db, CONCIERGE_ACTOR, {
      org_id: facility.org_id,
      facility_id: facility.id,
      action: `sms_keyword_${kw}`,
      entity: "contacts",
      entity_id: contact.id,
    }, log);
    if (kw === "help") {
      return xml(twiml(message(
        `${facility.name} concierge line. Text your question anytime, or call ${facility.phone ?? "us"}. For emergencies call 911. Reply STOP to opt out. Msg & data rates may apply.`,
      )));
    }
    return xml(twiml());
  }

  const pack = await loadCarePack(db, facility.care_type);
  const conv = await smsConversation(db, facility, contact, body);

  // A staff member answering a shift offer.
  if (contact?.kind === "staff") {
    const yn = detectOfferReply(body);
    if (yn) {
      const ctx: Ctx = { db, actor: CONCIERGE_ACTOR, log };
      const reply = await handleOfferReply(ctx, facility, contact, yn);
      if (reply) {
        await db.from("messages").insert([
          { conversation_id: conv.id, author: "caller", body, external_ref: sid, meta: { channel: "sms", kind: "offer_reply" } },
          { conversation_id: conv.id, author: "ai", body: reply, meta: { kind: "offer_reply", answer: yn } },
        ]);
        await db.from("conversations").update({ intent: "staff_call_off" }).eq("id", conv.id);
        return xml(twiml(message(reply)));
      }
    }
  }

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
  log.info("sms_turn", { conversation_id: conv.id, action: result.action, silent: result.silent, ms: Date.now() - started });
  return xml(result.silent ? twiml() : twiml(message(result.reply)));
}

/** One SMS thread per contact: reuse the open thread if it was active in the last 24 hours. */
async function smsConversation(db: Db, f: Facility, contact: Contact | null, firstText: string): Promise<Conversation> {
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
      .insert({ facility_id: f.id, channel: "sms", contact_id: contact?.id ?? null, language: lang })
      .select(CONVERSATION_COLS)
      .single(),
    "create sms conversation",
  ) as Conversation;
}
