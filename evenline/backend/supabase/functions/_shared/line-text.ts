// Fixed caller-facing texts for the phone/SMS line, kept apart from line-inbound so they can be unit-tested.
// The 911 notice (SPEC 3.2) is in every greeting, the first text reply of a conversation, HELP, START and STOP.
import type { CarePack, Facility } from "./types.ts";

/** Hospice pack (care type hospice, or rules that say not to advise 9-1-1 for an expected death at home). */
export function isHospicePack(pack: Pick<CarePack, "care_type" | "emergency_rules"> | null | undefined): boolean {
  return !!pack && (pack.care_type === "hospice" || pack.emergency_rules?.advise_911 === false);
}

/** The standing 911 sentence for text (first reply, HELP, START, STOP). */
export function notice911(lang: string): string {
  return lang.startsWith("es") ? "Si es una emergencia, llame al 911." : "If this is an emergency, call 911.";
}

/** The hospice addendum after the standing notice (text), or "" for other packs. */
export function hospiceNotice(lang: string, pack: Pick<CarePack, "care_type" | "emergency_rules"> | null | undefined, f: Pick<Facility, "phone">): string {
  if (!isHospicePack(pack)) return "";
  const phone = f.phone ?? (lang.startsWith("es") ? "el número principal" : "our main number");
  return lang.startsWith("es")
    ? `Si hay un cambio de salud o un fallecimiento en casa, llame primero a la enfermera de hospicio, las 24 horas: ${phone}.`
    : `For a change in condition or a death at home, call the hospice nurse first, 24/7: ${phone}.`;
}

/** The full text notice: the 911 sentence, plus the hospice addendum for hospice packs. */
export function textNotice(lang: string, pack: Pick<CarePack, "care_type" | "emergency_rules"> | null | undefined, f: Pick<Facility, "phone">): string {
  return [notice911(lang), hospiceNotice(lang, pack, f)].filter(Boolean).join(" ");
}

/**
 * The call greeting (SPEC 3.2): the 911 sentence first, then the hospice voice addendum (hospice packs), then the AI
 * disclosure and the question. A custom greeting only replaces the question.
 */
export function voiceGreeting(
  f: Pick<Facility, "name" | "settings">,
  lang: "en" | "es",
  pack?: Pick<CarePack, "care_type" | "emergency_rules"> | null,
): string {
  const custom = f.settings.ai?.greeting?.trim();
  const hospice = isHospicePack(pack);
  if (lang === "es") {
    return [
      "Si es una emergencia, cuelgue y llame al 9-1-1.",
      hospice ? "Si hay un cambio de salud o un fallecimiento en casa, quédese en la línea y avisaré a la enfermera de hospicio." : "",
      `Gracias por llamar a ${f.name}. Le atiende el asistente virtual, un sistema automático con inteligencia artificial.`,
      "¿En qué le puedo ayudar?",
    ].filter(Boolean).join(" ");
  }
  return [
    "If this is an emergency, hang up and call 9-1-1.",
    hospice ? "For a change in condition or a death at home, stay on the line and I'll page the hospice nurse." : "",
    `Thank you for calling ${f.name}. This is the virtual concierge, an automated AI assistant.`,
    custom || "How can I help you today?",
  ].filter(Boolean).join(" ");
}

/** Twilio's own opt-out handling answers these exact keywords; anything else we confirm ourselves. */
const TWILIO_OPTOUT_KEYWORDS = new Set(["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT", "REVOKE", "OPTOUT"]);
export function twilioHandlesKeyword(body: string): boolean {
  return TWILIO_OPTOUT_KEYWORDS.has(body.trim().replace(/[.!]+$/, "").toUpperCase());
}
/** Twilio's own opt-in handling answers these exact keywords (its reply text is set in the Twilio console). */
const TWILIO_OPTIN_KEYWORDS = new Set(["START", "UNSTOP", "YES"]);
export function twilioHandlesOptIn(body: string): boolean {
  return TWILIO_OPTIN_KEYWORDS.has(body.trim().replace(/[.!]+$/, "").toUpperCase());
}

export function smsHelpText(f: Pick<Facility, "name" | "phone">, spanish: boolean): string {
  return spanish
    ? `Línea de ${f.name}. Escriba su pregunta a cualquier hora o llame al ${f.phone ?? "número principal"}. Si es una emergencia, llame al 911. Responda PARAR (o STOP) para no recibir mensajes. Pueden aplicar tarifas de mensajes y datos.`
    : `${f.name} concierge line. Text your question anytime, or call ${f.phone ?? "us"}. If this is an emergency, call 911. Reply STOP to opt out. Msg & data rates may apply.`;
}

/**
 * STOP confirmation we send ourselves (SPEC 3.2, 3.8). `tourLabel` is the contact's next booked tour, worked out at
 * STOP time in the building's time zone ("today 10:00 am"): a booked tour stays booked, so the prospect is told.
 */
export function smsStopConfirmation(
  f: Pick<Facility, "name">,
  spanish: boolean,
  tourLabel?: string | null,
): string {
  const tour = tourLabel
    ? spanish
      ? ` Su visita (${tourLabel}) sigue reservada; llámenos si quiere cancelarla.`
      : ` Your tour (${tourLabel}) is still booked; call us if you'd like to cancel it.`
    : "";
  return (spanish
    ? `${f.name}: no recibirá más mensajes de este número. Responda INICIAR (o START) para volver a recibirlos. Si es una emergencia, llame al 911.`
    : `${f.name}: you're unsubscribed and won't get more texts from this number. Reply START to resubscribe. If this is an emergency, call 911.`) +
    tour;
}

/** START / UNSTOP / INICIAR confirmation we send ourselves (SPEC 3.2: carries the 911 sentence). */
export function smsStartConfirmation(f: Pick<Facility, "name">, spanish: boolean): string {
  return spanish
    ? `Volvió a suscribirse a los mensajes de ${f.name}. Si es una emergencia, llame al 911. Responda STOP para no recibir más mensajes o AYUDA para ayuda.`
    : `You're resubscribed to ${f.name} texts. If this is an emergency, call 911. Reply STOP to opt out or HELP for help.`;
}
