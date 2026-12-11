// OAuth for tour hosts' calendars and the Business Profile (SPEC 6.4.7). Least privilege: Google Calendar asks only
// for free/busy, Microsoft only for Calendars.ReadBasic (+ offline_access for the refresh token), the Business
// Profile for business.manage (the only scope its reviews API accepts). Refresh tokens are encrypted with AES-GCM
// (CALENDAR_TOKEN_KEY) before they reach oauth_secrets; access tokens are never stored. Never log tokens or codes.

export type Provider =
  | "google_calendar"
  | "microsoft_calendar"
  | "google_business";
export const PROVIDERS: readonly Provider[] = [
  "google_calendar",
  "microsoft_calendar",
  "google_business",
];

export const SCOPES: Record<Provider, readonly string[]> = {
  google_calendar: ["https://www.googleapis.com/auth/calendar.freebusy"],
  google_business: ["https://www.googleapis.com/auth/business.manage"],
  microsoft_calendar: ["offline_access", "Calendars.ReadBasic"],
};

export const GOOGLE_AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
export const MS_AUTH =
  "https://login.microsoftonline.com/common/oauth2/v2.0/authorize";
export const MS_TOKEN =
  "https://login.microsoftonline.com/common/oauth2/v2.0/token";

const isMs = (p: Provider) => p === "microsoft_calendar";

// ---------------------------------------------------------------------------------------------- base64url / HMAC
const enc = new TextEncoder();
export function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function fromB64url(s: string): Uint8Array {
  const b = atob(
    s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4),
  );
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const toB64 = (u: Uint8Array) => {
  let s = "";
  for (const b of u) s += String.fromCharCode(b);
  return btoa(s);
};

export async function hmacSha256(
  secret: string,
  data: string,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(
    await crypto.subtle.sign("HMAC", key, enc.encode(data)),
  );
}
export const hex = (u: Uint8Array) =>
  [...u].map((b) => b.toString(16).padStart(2, "0")).join("");
export async function sha256Hex(s: string): Promise<string> {
  return hex(
    new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s))),
  );
}
/** Constant-time compare of two strings of the same length. */
export function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}

// ---------------------------------------------------------------------------------------------- state
export interface OAuthState {
  /** The member who started the connection. */
  user: string;
  /** tour_hosts.id, or the facility id for a Business Profile connection. */
  host: string;
  provider: Provider;
  account_kind?: "work" | "personal";
  /** Unix seconds. */
  exp: number;
}

export async function signState(
  s: OAuthState,
  secret: string,
): Promise<string> {
  const body = b64url(enc.encode(JSON.stringify(s)));
  return `${body}.${b64url(await hmacSha256(secret, body))}`;
}

/** The state if the signature is right and it has not expired, else null. */
export async function verifyState(
  state: string,
  secret: string,
  nowSec = Math.floor(Date.now() / 1000),
): Promise<OAuthState | null> {
  const [body, sig] = String(state ?? "").split(".");
  if (!secret || !body || !sig) return null; // no secret configured: nothing verifies
  if (!sameText(sig, b64url(await hmacSha256(secret, body)))) return null;
  try {
    const s = JSON.parse(
      new TextDecoder().decode(fromB64url(body)),
    ) as OAuthState;
    if (
      !s || typeof s.exp !== "number" || s.exp < nowSec ||
      !PROVIDERS.includes(s.provider)
    ) return null;
    return s;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------- URLs and tokens
export function consentUrl(
  o: {
    provider: Provider;
    clientId: string;
    redirectUri: string;
    state: string;
    loginHint?: string | null;
  },
): string {
  const p = new URLSearchParams({
    client_id: o.clientId,
    redirect_uri: o.redirectUri,
    response_type: "code",
    scope: SCOPES[o.provider].join(" "),
    state: o.state,
  });
  if (isMs(o.provider)) {
    p.set("response_mode", "query");
    p.set("prompt", "select_account");
  } else {
    p.set("access_type", "offline");
    p.set("prompt", "consent");
    p.set("include_granted_scopes", "false");
  }
  if (o.loginHint) p.set("login_hint", o.loginHint);
  return `${isMs(o.provider) ? MS_AUTH : GOOGLE_AUTH}?${p.toString()}`;
}

export interface TokenSet {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
}

export class OAuthError extends Error {
  constructor(public status: number, public code: string) {
    super(`oauth ${status} ${code}`); // never the response body: it can echo tokens
  }
}

async function tokenCall(
  provider: Provider,
  form: Record<string, string>,
): Promise<TokenSet> {
  const res = await globalThis.fetch(isMs(provider) ? MS_TOKEN : GOOGLE_TOKEN, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: new URLSearchParams(form).toString(),
  });
  let j: Record<string, unknown> = {};
  try {
    j = await res.json();
  } catch { /* not JSON */ }
  if (!res.ok || typeof j.access_token !== "string") {
    throw new OAuthError(
      res.status,
      typeof j.error === "string" ? j.error : "token_failed",
    );
  }
  return j as unknown as TokenSet;
}

export function exchangeCode(
  o: {
    provider: Provider;
    code: string;
    redirectUri: string;
    clientId: string;
    clientSecret: string;
  },
): Promise<TokenSet> {
  const form: Record<string, string> = {
    grant_type: "authorization_code",
    code: o.code,
    redirect_uri: o.redirectUri,
    client_id: o.clientId,
    client_secret: o.clientSecret,
  };
  if (isMs(o.provider)) form.scope = SCOPES[o.provider].join(" ");
  return tokenCall(o.provider, form);
}

export function refreshAccessToken(
  o: {
    provider: Provider;
    refreshToken: string;
    clientId: string;
    clientSecret: string;
  },
): Promise<TokenSet> {
  const form: Record<string, string> = {
    grant_type: "refresh_token",
    refresh_token: o.refreshToken,
    client_id: o.clientId,
    client_secret: o.clientSecret,
  };
  if (isMs(o.provider)) form.scope = SCOPES[o.provider].join(" ");
  return tokenCall(o.provider, form);
}

// ---------------------------------------------------------------------------------------------- encryption at rest
function aesKey(keyB64: string): Promise<CryptoKey> {
  const raw = fromB64(keyB64);
  if (raw.length !== 32) {
    throw new Error("CALENDAR_TOKEN_KEY must be 32 bytes, base64");
  }
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}
export async function encryptSecret(
  plain: string,
  keyB64: string,
): Promise<{ ciphertext: string; iv: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      await aesKey(keyB64),
      enc.encode(plain),
    ),
  );
  return { ciphertext: toB64(ct), iv: toB64(iv) };
}
export async function decryptSecret(
  s: { ciphertext: string; iv: string },
  keyB64: string,
): Promise<string> {
  const pt = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromB64(s.iv) },
    await aesKey(keyB64),
    fromB64(s.ciphertext),
  );
  return new TextDecoder().decode(pt);
}
