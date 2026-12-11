// Native push: Firebase Cloud Messaging (HTTP v1) for Android and web, Apple Push Notification service
// (token-based, .p8 key) for iOS. Each sender is configured from env and is pluggable: register your own
// with setPushSender() (e.g. a hosted push service), or leave a platform unconfigured and it reports
// "not_configured" instead of throwing.
//
// Env:
//   FCM_SERVICE_ACCOUNT_JSON   the Firebase service-account JSON (raw, or base64). Needs client_email,
//                              private_key (PKCS#8 PEM) and project_id. Used for platform "android" and "web"
//                              (web tokens are FCM web registration tokens from the Firebase JS SDK).
//   APNS_KEY_ID, APNS_TEAM_ID  from the Apple Developer account (Keys → APNs auth key)
//   APNS_PRIVATE_KEY           the .p8 file contents (PKCS#8 PEM, EC P-256), raw or base64
//   APNS_BUNDLE_ID             apns-topic, e.g. com.mosesagentic.familyconcierge
//   APNS_ENV                   "production" (default) or "sandbox" (development builds)
//
// Status: the JWT signing is unit-tested (RS256 / ES256 verified against generated keys); the HTTP calls
// to Google and Apple have NOT been exercised against the live services in this repository.
import { optEnv } from "./env.ts";

export type PushPlatform = "ios" | "android" | "web";

export interface PushMessage {
  title: string;
  body: string;
  /** Small string map delivered to the app (e.g. { kind: "p1", case_id }). Never PHI. */
  data?: Record<string, string>;
  /** P1 / escalation: high priority, time-sensitive interruption level on iOS. */
  urgent?: boolean;
  /** Collapse key / thread so repeated pages for one case replace each other. */
  collapseId?: string;
}

/** sent; invalid_token (delete it); not_configured; failed (transient). */
export type PushResult = { status: "sent" | "invalid_token" | "not_configured" | "failed"; error?: string };

export interface PushSender {
  readonly name: string;
  configured(): boolean;
  send(token: string, msg: PushMessage): Promise<PushResult>;
}

// ----------------------------------------------------------------------------- base64url / PEM / JWT

const enc = new TextEncoder();

export function b64url(data: Uint8Array | string): string {
  const bytes = typeof data === "string" ? enc.encode(data) : data;
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** PEM (or base64 of a PEM) → DER bytes of the first key block. */
export function pemToDer(pem: string): Uint8Array<ArrayBuffer> {
  let text = pem.trim();
  if (!text.includes("-----BEGIN")) {
    try {
      text = atob(text);
    } catch { /* not base64: fall through */ }
  }
  const m = /-----BEGIN [A-Z ]+-----([\s\S]+?)-----END [A-Z ]+-----/.exec(text);
  const body = (m ? m[1] : text).replace(/\\n/g, "").replace(/\s+/g, "");
  const bin = atob(body);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Compact JWS. alg RS256 (RSASSA-PKCS1-v1_5 / SHA-256) or ES256 (ECDSA P-256 / SHA-256, raw r||s). */
export async function signJwt(
  header: Record<string, unknown>,
  claims: Record<string, unknown>,
  key: CryptoKey,
): Promise<string> {
  const input = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(claims))}`;
  const alg = header.alg === "ES256" ? { name: "ECDSA", hash: "SHA-256" } : { name: "RSASSA-PKCS1-v1_5" };
  const sig = new Uint8Array(await crypto.subtle.sign(alg, key, enc.encode(input)));
  return `${input}.${b64url(sig)}`;
}

export function importRsaKey(pem: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("pkcs8", pemToDer(pem), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
}

export function importEcKey(pem: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("pkcs8", pemToDer(pem), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
}

function jsonEnv(name: string): Record<string, string> | null {
  const raw = optEnv(name);
  if (!raw) return null;
  for (const text of [raw, (() => {
    try {
      return atob(raw);
    } catch {
      return "";
    }
  })()]) {
    try {
      const v = JSON.parse(text);
      if (v && typeof v === "object") return v;
    } catch { /* try next */ }
  }
  return null;
}

// ----------------------------------------------------------------------------- FCM HTTP v1

export class FcmSender implements PushSender {
  readonly name = "fcm";
  private token: { value: string; exp: number } | null = null;
  constructor(private fetchFn: typeof fetch = fetch, private sa = () => jsonEnv("FCM_SERVICE_ACCOUNT_JSON")) {}

  configured(): boolean {
    const sa = this.sa();
    return !!(sa?.client_email && sa?.private_key && sa?.project_id);
  }

  /** OAuth2 access token from a service-account JWT (cached until 5 minutes before expiry). */
  async accessToken(now = Math.floor(Date.now() / 1000)): Promise<string> {
    if (this.token && this.token.exp - 300 > now) return this.token.value;
    const sa = this.sa()!;
    const key = await importRsaKey(sa.private_key);
    const assertion = await signJwt({ alg: "RS256", typ: "JWT" }, {
      iss: sa.client_email,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: sa.token_uri || "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    }, key);
    const r = await this.fetchFn(sa.token_uri || "https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
      signal: AbortSignal.timeout(8000),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.access_token) throw new Error(`fcm oauth ${r.status}: ${d.error ?? "no token"}`);
    this.token = { value: d.access_token, exp: now + (Number(d.expires_in) || 3600) };
    return this.token.value;
  }

  async send(token: string, msg: PushMessage): Promise<PushResult> {
    if (!this.configured()) return { status: "not_configured" };
    try {
      const sa = this.sa()!;
      const bearer = await this.accessToken();
      const r = await this.fetchFn(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/messages:send`, {
        method: "POST",
        headers: { Authorization: `Bearer ${bearer}`, "Content-Type": "application/json" },
        body: JSON.stringify({ message: fcmMessage(token, msg) }),
        signal: AbortSignal.timeout(8000),
      });
      if (r.ok) return { status: "sent" };
      const d = await r.json().catch(() => ({}));
      const code = String(d?.error?.status ?? "");
      const detail = JSON.stringify(d?.error?.details ?? "");
      // UNREGISTERED (404) or an invalid registration token (400 INVALID_ARGUMENT): the token is dead.
      if (r.status === 404 || code === "NOT_FOUND" || /UNREGISTERED|INVALID_REGISTRATION/.test(detail) ||
        (code === "INVALID_ARGUMENT" && /registration token/i.test(String(d?.error?.message ?? "")))) {
        return { status: "invalid_token", error: code || String(r.status) };
      }
      return { status: "failed", error: `${r.status} ${code}`.trim() };
    } catch (e) {
      return { status: "failed", error: e instanceof Error ? e.message : String(e) };
    }
  }
}

export function fcmMessage(token: string, msg: PushMessage): Record<string, unknown> {
  return {
    token,
    notification: { title: msg.title, body: msg.body },
    data: msg.data ?? {},
    android: {
      priority: msg.urgent ? "HIGH" : "NORMAL",
      ...(msg.collapseId ? { collapse_key: msg.collapseId } : {}),
      notification: { channel_id: msg.urgent ? "urgent" : "default" },
    },
    webpush: { headers: { Urgency: msg.urgent ? "high" : "normal" } },
  };
}

// ----------------------------------------------------------------------------- APNs (token-based)

export class ApnsSender implements PushSender {
  readonly name = "apns";
  private jwt: { value: string; iat: number } | null = null;
  constructor(private fetchFn: typeof fetch = fetch, private env: (k: string) => string | undefined = optEnv) {}

  configured(): boolean {
    return !!(this.env("APNS_KEY_ID") && this.env("APNS_TEAM_ID") && this.env("APNS_PRIVATE_KEY") && this.env("APNS_BUNDLE_ID"));
  }

  /** Provider token: reused for 50 minutes (Apple rejects tokens older than 1 h and refreshes more often than every 20 min). */
  async providerToken(now = Math.floor(Date.now() / 1000)): Promise<string> {
    if (this.jwt && now - this.jwt.iat < 50 * 60) return this.jwt.value;
    const key = await importEcKey(this.env("APNS_PRIVATE_KEY")!);
    const value = await signJwt({ alg: "ES256", kid: this.env("APNS_KEY_ID") }, { iss: this.env("APNS_TEAM_ID"), iat: now }, key);
    this.jwt = { value, iat: now };
    return value;
  }

  async send(token: string, msg: PushMessage): Promise<PushResult> {
    if (!this.configured()) return { status: "not_configured" };
    try {
      const host = this.env("APNS_ENV") === "sandbox" ? "api.sandbox.push.apple.com" : "api.push.apple.com";
      const headers: Record<string, string> = {
        authorization: `bearer ${await this.providerToken()}`,
        "apns-topic": this.env("APNS_BUNDLE_ID")!,
        "apns-push-type": "alert",
        "apns-priority": msg.urgent ? "10" : "5",
        "content-type": "application/json",
      };
      if (msg.collapseId) headers["apns-collapse-id"] = msg.collapseId.slice(0, 64);
      const r = await this.fetchFn(`https://${host}/3/device/${encodeURIComponent(token)}`, {
        method: "POST",
        headers,
        body: JSON.stringify(apnsPayload(msg)),
        signal: AbortSignal.timeout(8000),
      });
      if (r.ok) return { status: "sent" };
      const d = await r.json().catch(() => ({}));
      const reason = String(d?.reason ?? "");
      if (r.status === 410 || ["BadDeviceToken", "Unregistered", "DeviceTokenNotForTopic"].includes(reason)) {
        return { status: "invalid_token", error: reason || String(r.status) };
      }
      return { status: "failed", error: `${r.status} ${reason}`.trim() };
    } catch (e) {
      return { status: "failed", error: e instanceof Error ? e.message : String(e) };
    }
  }
}

export function apnsPayload(msg: PushMessage): Record<string, unknown> {
  return {
    aps: {
      alert: { title: msg.title, body: msg.body },
      sound: "default",
      "interruption-level": msg.urgent ? "time-sensitive" : "active",
      ...(msg.collapseId ? { "thread-id": msg.collapseId } : {}),
    },
    ...(msg.data ?? {}),
  };
}

// ----------------------------------------------------------------------------- registry

const fcm = new FcmSender();
const senders: Record<PushPlatform, PushSender> = { ios: new ApnsSender(), android: fcm, web: fcm };

/** Swap the sender for a platform (tests, or a hosted push provider). */
export function setPushSender(platform: PushPlatform, sender: PushSender): void {
  senders[platform] = sender;
}

export function pushSender(platform: PushPlatform): PushSender {
  return senders[platform];
}

/** Which platforms can actually send with the current env (for health checks and the README). */
export function pushStatus(): Record<PushPlatform, boolean> {
  return { ios: senders.ios.configured(), android: senders.android.configured(), web: senders.web.configured() };
}
