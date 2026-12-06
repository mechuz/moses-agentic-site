// Pure helpers for line-chat (website chat widget + family app chat), kept separate so they are unit-tested.
const enc = new TextEncoder();

/** Per-window limits, enforced atomically in the database by public.chat_take_turn(). */
export const CHAT_LIMITS = {
  /** Anonymous website visitor: messages per session per 10 minutes, and per session lifetime. */
  session: { limit: 12, windowSeconds: 600, total: 60 },
  /** Same visitor IP (hashed) across sessions: catches a script that rotates session ids. */
  ip: { limit: 40, windowSeconds: 600, total: 0 },
  /** Whole facility, website chat only: a cost ceiling if the widget is abused. */
  facility: { limit: 600, windowSeconds: 3600, total: 0 },
  /** Signed-in family member in the app. */
  app: { limit: 30, windowSeconds: 600, total: 0 },
} as const;

export const MAX_CHAT_CHARS = 1500;

/** The widget's own random session token: 22–128 URL-safe characters (e.g. crypto.randomUUID() or 32 random bytes, base64url). */
export function validSessionToken(s: unknown): s is string {
  return typeof s === "string" && /^[A-Za-z0-9_-]{22,128}$/.test(s);
}

/** Client message id for idempotent retries: 1–64 URL-safe characters. */
export function validClientMsgId(s: unknown): s is string {
  return typeof s === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(s);
}

export async function sha256Hex(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s)));
  return Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Cleans a chat message: trims, collapses whitespace runs, strips control characters, caps the length. */
export function cleanChatText(s: unknown): string {
  if (typeof s !== "string") return "";
  // deno-lint-ignore no-control-regex
  return s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").replace(/[ \t]+/g, " ").trim().slice(0, MAX_CHAT_CHARS);
}

/** CORS headers when the request's Origin is allowed (env list + the facility's own list). */
export function chatCors(origin: string | null, allowed: string[]): Record<string, string> {
  if (!origin) return {};
  const ok = allowed.some((a) => a === "*" || a.toLowerCase() === origin.toLowerCase());
  return ok
    ? {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info",
      "Access-Control-Max-Age": "600",
      Vary: "Origin",
    }
    : {};
}

/** First address in X-Forwarded-For (the platform's edge sets it), for the per-IP limit. */
export function clientIp(h: Headers): string {
  return (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("cf-connecting-ip") || "unknown";
}
