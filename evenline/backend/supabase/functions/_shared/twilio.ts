// Twilio: webhook signature validation, TwiML builders, and REST calls (SMS + outbound voice).
import { env } from "./env.ts";
import { timingSafeEqual } from "./http.ts";

// ----------------------------------------------------------------------------- signatures

/**
 * X-Twilio-Signature = base64(HMAC-SHA1(authToken, url + concat(sorted(key + value)))).
 * For form-encoded POSTs every body parameter is appended, sorted by key (repeated keys: values sorted too).
 * For GETs (and JSON bodies) params is empty and the URL (with its query string) is signed as-is.
 */
export async function computeSignature(
  authToken: string,
  url: string,
  params: URLSearchParams | Record<string, string>,
): Promise<string> {
  const pairs: [string, string][] = params instanceof URLSearchParams ? [...params.entries()] : Object.entries(params);
  pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  let data = url;
  for (const [k, v] of pairs) data += k + v;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(authToken),
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"],
  );
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data)));
  let bin = "";
  for (const b of mac) bin += String.fromCharCode(b);
  return btoa(bin);
}

/**
 * URLs Twilio may have signed. Behind Supabase's gateway req.url is not the public URL, so the configured
 * public base (PUBLIC_FUNCTIONS_URL) comes first; req.url (forced to https, with and without an explicit
 * :443) is kept as a fallback for local `supabase functions serve` + tunnel setups.
 */
export function candidateUrls(req: Request, fnName: string, publicBase?: string): string[] {
  const u = new URL(req.url);
  const out = new Set<string>();
  if (publicBase) out.add(`${publicBase.replace(/\/+$/, "")}/${fnName}${u.search}`);
  const https = new URL(req.url);
  https.protocol = "https:";
  https.port = "";
  out.add(https.toString());
  out.add(https.toString().replace(https.host, `${https.hostname}:443`));
  const fwdHost = req.headers.get("x-forwarded-host");
  if (fwdHost) out.add(`https://${fwdHost}${u.pathname}${u.search}`);
  return [...out];
}

export async function validateTwilioRequest(
  req: Request,
  params: URLSearchParams,
  fnName: string,
  publicBase?: string,
): Promise<boolean> {
  const sig = req.headers.get("x-twilio-signature");
  if (!sig) return false;
  const token = env("TWILIO_AUTH_TOKEN");
  for (const url of candidateUrls(req, fnName, publicBase)) {
    if (timingSafeEqual(await computeSignature(token, url, params), sig)) return true;
  }
  return false;
}

// ----------------------------------------------------------------------------- TwiML

export function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

// Strip characters that are illegal in XML 1.0 (control chars other than tab/newline/CR).
// deno-lint-ignore no-control-regex
const XML_ILLEGAL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;

function attrs(a: Record<string, string | number | boolean | undefined>): string {
  return Object.entries(a)
    .filter(([, v]) => v !== undefined && v !== "")
    .map(([k, v]) => ` ${k}="${escapeXml(String(v))}"`)
    .join("");
}

/** A TwiML verb or noun. Text content is escaped; nested elements are passed through. */
export function el(
  name: string,
  a: Record<string, string | number | boolean | undefined> = {},
  ...children: (string | TwimlNode)[]
): TwimlNode {
  const inner = children.map((c) => (typeof c === "string" ? escapeXml(c.replace(XML_ILLEGAL, "")) : c.xml)).join("");
  return { xml: inner ? `<${name}${attrs(a)}>${inner}</${name}>` : `<${name}${attrs(a)}/>` };
}
export interface TwimlNode {
  xml: string;
}

export function twiml(...verbs: TwimlNode[]): string {
  return `<?xml version="1.0" encoding="UTF-8"?><Response>${verbs.map((v) => v.xml).join("")}</Response>`;
}

export interface VoiceLang {
  /** BCP-47 used for <Say language> and <Gather language>. */
  code: "en-US" | "es-US";
  voice: string;
}

export function voiceLang(lang: string | null | undefined, voiceEn?: string, voiceEs?: string): VoiceLang {
  return (lang ?? "").toLowerCase().startsWith("es")
    ? { code: "es-US", voice: voiceEs || "Polly.Lupe-Neural" }
    : { code: "en-US", voice: voiceEn || "Polly.Joanna-Neural" };
}

export const say = (text: string, l: VoiceLang) => el("Say", { voice: l.voice, language: l.code }, text);

/** Speech gather. actionOnEmptyResult makes Twilio call `action` even on silence, so the loop never dead-ends. */
export function gather(action: string, l: VoiceLang, prompt?: TwimlNode | TwimlNode[], hints?: string): TwimlNode {
  return el(
    "Gather",
    {
      input: "speech",
      action,
      method: "POST",
      language: l.code,
      speechModel: "phone_call",
      enhanced: true,
      speechTimeout: "auto",
      timeout: 6,
      actionOnEmptyResult: true,
      profanityFilter: false,
      hints,
    },
    ...(prompt ? (Array.isArray(prompt) ? prompt : [prompt]) : []),
  );
}

/**
 * <Dial> one number. With `screenUrl`, Twilio runs that TwiML on the answered leg before bridging (call
 * screening): a voicemail greeting cannot press 1, so an unattended phone is not counted as answered.
 */
export function dial(number: string, opts: { action: string; timeout?: number; callerId?: string; screenUrl?: string }): TwimlNode {
  return el(
    "Dial",
    { action: opts.action, method: "POST", timeout: opts.timeout ?? 25, callerId: opts.callerId, answerOnBridge: true },
    el("Number", opts.screenUrl ? { url: opts.screenUrl, method: "POST" } : {}, number),
  );
}

/** <Gather> for one key press (call screening). */
export function gatherDigits(action: string, prompt: TwimlNode | TwimlNode[], timeout = 8): TwimlNode {
  return el("Gather", { input: "dtmf", numDigits: 1, action, method: "POST", timeout, actionOnEmptyResult: true }, ...(Array.isArray(prompt) ? prompt : [prompt]));
}

export const redirect = (url: string) => el("Redirect", { method: "POST" }, url);

export const hangup = () => el("Hangup");
export const message = (body: string) => el("Message", {}, body);
export const pause = (seconds: number) => el("Pause", { length: seconds });

// ----------------------------------------------------------------------------- REST

export class TwilioError extends Error {
  constructor(public status: number, public code: number | undefined, detail: string) {
    super(`Twilio ${status}${code ? ` (${code})` : ""}: ${detail}`);
    this.name = "TwilioError";
  }
}

async function twilioPost(path: string, form: URLSearchParams, signal?: AbortSignal): Promise<{ sid: string; status?: string }> {
  const sid = env("TWILIO_ACCOUNT_SID");
  const token = env("TWILIO_AUTH_TOKEN");
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/${path}`, {
    method: "POST",
    headers: {
      Authorization: "Basic " + btoa(`${sid}:${token}`),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: form,
    signal: signal ?? AbortSignal.timeout(8000),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new TwilioError(r.status, d?.code, d?.message ?? "request failed");
  return { sid: d.sid, status: d.status };
}

/** Sends an SMS. `from` is the facility's Twilio number (or TWILIO_MESSAGING_SERVICE_SID if set). */
export async function sendSms(p: { to: string; from: string; body: string; statusCallback?: string }) {
  const f = new URLSearchParams();
  f.set("To", p.to);
  const mss = Deno.env.get("TWILIO_MESSAGING_SERVICE_SID");
  if (mss) f.set("MessagingServiceSid", mss);
  else f.set("From", p.from);
  f.set("Body", p.body.slice(0, 1500));
  if (p.statusCallback) f.set("StatusCallback", p.statusCallback);
  return await twilioPost("Messages.json", f);
}

/** Places an outbound call that plays inline TwiML (used for emergency voice pages). */
export async function placeCall(p: { to: string; from: string; twiml: string; timeoutSeconds?: number }) {
  const f = new URLSearchParams();
  f.set("To", p.to);
  f.set("From", p.from);
  f.set("Twiml", p.twiml);
  f.set("Timeout", String(p.timeoutSeconds ?? 30));
  return await twilioPost("Calls.json", f);
}
