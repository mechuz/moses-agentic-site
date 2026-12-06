// Fixed caller-facing texts for the phone/SMS line, kept apart from line-inbound so they can be unit-tested.
import type { Facility } from "./types.ts";

export function voiceGreeting(f: Pick<Facility, "name" | "settings">, lang: "en" | "es"): string {
  // The AI disclosure and the 9-1-1 line are always spoken; a custom greeting only replaces the question.
  const custom = f.settings.ai?.greeting?.trim();
  if (lang === "es") {
    return `Gracias por llamar a ${f.name}. Le atiende el asistente virtual, un sistema automático con inteligencia artificial. Si es una emergencia médica, cuelgue y llame al 9-1-1. ¿En qué le puedo ayudar?`;
  }
  return `Thank you for calling ${f.name}. This is the virtual concierge, an automated AI assistant. If this is a medical emergency, please hang up and dial 9-1-1. ${
    custom || "How can I help you today?"
  }`;
}

/** Twilio's own opt-out handling answers these exact keywords; anything else we confirm ourselves. */
const TWILIO_OPTOUT_KEYWORDS = new Set(["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT", "REVOKE", "OPTOUT"]);
export function twilioHandlesKeyword(body: string): boolean {
  return TWILIO_OPTOUT_KEYWORDS.has(body.trim().replace(/[.!]+$/, "").toUpperCase());
}

export function smsHelpText(f: Pick<Facility, "name" | "phone">, spanish: boolean): string {
  return spanish
    ? `Línea de ${f.name}. Escriba su pregunta a cualquier hora o llame al ${f.phone ?? "número principal"}. En emergencias llame al 911. Responda PARAR (o STOP) para no recibir mensajes. Pueden aplicar tarifas de mensajes y datos.`
    : `${f.name} concierge line. Text your question anytime, or call ${f.phone ?? "us"}. For emergencies call 911. Reply STOP to opt out. Msg & data rates may apply.`;
}

export function smsStopConfirmation(f: Pick<Facility, "name">, spanish: boolean): string {
  return spanish
    ? `${f.name}: no recibirá más mensajes de este número. Responda INICIAR (o START) para volver a recibirlos.`
    : `${f.name}: you're unsubscribed and won't get more texts from this number. Reply START to resubscribe.`;
}

