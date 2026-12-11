// calendar-oauth: connect a tour host's own calendar (Google Calendar, Microsoft 365 / Outlook.com) or the building's
// Google Business Profile.
//   POST ?action=start   Authorization: Bearer <member JWT>; body { provider, host_id, account_kind? }
//                        (host_id = the facility id for google_business). The host themself, or an owner / admin /
//                        director of the building. Returns { url } (consent screen) with an HMAC-signed state
//                        { user, host, provider, exp } under OAUTH_STATE_SECRET (10 minutes).
//   GET  ?action=callback&code=..&state=..  exchanges the code, encrypts the refresh token into oauth_secrets
//                        (AES-GCM, CALENDAR_TOKEN_KEY) and creates / updates the oauth_connection.
// Least privilege: calendar.freebusy (Google), Calendars.ReadBasic + offline_access (Microsoft), business.manage
// (Business Profile). Never logs tokens or codes.
import { type Db, serviceClient, userClient } from "../_shared/db.ts";
import { env, functionsBaseUrl, optEnv } from "../_shared/env.ts";
import { bearer, json } from "../_shared/http.ts";
import { logger } from "../_shared/log.ts";
import {
  consentUrl,
  encryptSecret,
  exchangeCode,
  OAuthError,
  type Provider,
  PROVIDERS,
  SCOPES,
  signState,
  verifyState,
} from "../_shared/oauth.ts";

const log = logger("calendar-oauth");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface Deps {
  /** Service-role client (tests pass a fake). */
  db?: Db;
  /** Who the bearer token belongs to and what they may do (tests pass a fake). */
  whoami?: (jwt: string) => Promise<{ userId: string; client: Db } | null>;
}

const redirectUri = () =>
  `${functionsBaseUrl()}/calendar-oauth?action=callback`;
const clientFor = (p: Provider) =>
  p === "microsoft_calendar"
    ? { clientId: env("MS_CLIENT_ID"), clientSecret: env("MS_CLIENT_SECRET") }
    : {
      clientId: env("GOOGLE_CLIENT_ID"),
      clientSecret: env("GOOGLE_CLIENT_SECRET"),
    };

async function defaultWhoami(
  jwt: string,
): Promise<{ userId: string; client: Db } | null> {
  const uc = userClient(jwt);
  const { data, error } = await uc.auth.getUser(jwt);
  return error || !data.user ? null : { userId: data.user.id, client: uc };
}

const page = (status: number, text: string) =>
  new Response(`${text}\n`, {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });

export async function handle(req: Request, deps: Deps = {}): Promise<Response> {
  const url = new URL(req.url);
  const action = url.searchParams.get("action");
  if (action === "start" && req.method === "POST") {
    return await start(req, deps);
  }
  if (action === "callback" && req.method === "GET") {
    return await callback(url, deps);
  }
  return json({ error: "not_found" }, 404);
}

async function start(req: Request, deps: Deps): Promise<Response> {
  const jwt = bearer(req);
  if (!jwt) return json({ error: "unauthorized" }, 401);
  const who = await (deps.whoami ?? defaultWhoami)(jwt);
  if (!who) return json({ error: "unauthorized" }, 401);
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "invalid_json" }, 400);
  }
  const provider = String(body.provider ?? "") as Provider;
  const hostId = String(body.host_id ?? "");
  const kind = body.account_kind === "personal"
    ? "personal"
    : body.account_kind === "work"
    ? "work"
    : undefined;
  if (!PROVIDERS.includes(provider) || !UUID.test(hostId)) {
    return json({ error: "invalid_request" }, 400);
  }
  let loginHint: string | null = null;
  if (provider === "google_business") {
    const mgr = await who.client.rpc("is_facility_manager", {
      p_facility: hostId,
    });
    if (mgr.error || mgr.data !== true) {
      return json({
        error: "forbidden",
        detail:
          "Only an owner, admin or director connects the Business Profile.",
      }, 403);
    }
  } else {
    // RLS shows the row to the building's team; only the host themself or a manager may connect it.
    const h = await who.client.from("tour_hosts").select(
      "id, facility_id, user_id, email",
    ).eq("id", hostId).maybeSingle();
    if (h.error || !h.data) return json({ error: "not_found" }, 404);
    const host = h.data as {
      facility_id: string;
      user_id: string | null;
      email: string | null;
    };
    if (host.user_id !== who.userId) {
      const mgr = await who.client.rpc("is_facility_manager", {
        p_facility: host.facility_id,
      });
      if (mgr.error || mgr.data !== true) {
        return json({
          error: "forbidden",
          detail: "Only the host or a manager connects this calendar.",
        }, 403);
      }
    }
    loginHint = host.email;
  }
  const state = await signState({
    user: who.userId,
    host: hostId,
    provider,
    account_kind: kind,
    exp: Math.floor(Date.now() / 1000) + 600,
  }, env("OAUTH_STATE_SECRET"));
  const { clientId } = clientFor(provider);
  return json({
    url: consentUrl({
      provider,
      clientId,
      redirectUri: redirectUri(),
      state,
      loginHint,
    }),
    scopes: SCOPES[provider],
  });
}

async function callback(url: URL, deps: Deps): Promise<Response> {
  if (url.searchParams.get("error")) {
    return page(
      400,
      "The calendar was not connected (access was not granted). You can close this window.",
    );
  }
  const code = url.searchParams.get("code") ?? "";
  const st = await verifyState(
    url.searchParams.get("state") ?? "",
    env("OAUTH_STATE_SECRET"),
  );
  if (!st || !code) {
    return page(
      400,
      "This link has expired. Start again from Family Concierge.",
    );
  }
  const db = deps.db ?? serviceClient("svc:calendar-oauth");
  const { clientId, clientSecret } = clientFor(st.provider);
  try {
    const t = await exchangeCode({
      provider: st.provider,
      code,
      redirectUri: redirectUri(),
      clientId,
      clientSecret,
    });
    if (!t.refresh_token) {
      return page(
        400,
        "No lasting access was granted. Remove Family Concierge from the account's connected apps and try again.",
      );
    }
    let facilityId = st.host;
    let hostId: string | null = null;
    let email: string | null = null;
    if (st.provider !== "google_business") {
      const h = await db.from("tour_hosts").select("id, facility_id, email").eq(
        "id",
        st.host,
      ).maybeSingle();
      if (h.error || !h.data) {
        return page(404, "That tour host no longer exists.");
      }
      const host = h.data as {
        id: string;
        facility_id: string;
        email: string | null;
      };
      facilityId = host.facility_id;
      hostId = host.id;
      email = host.email;
    }
    const row = {
      facility_id: facilityId,
      host_id: hostId,
      provider: st.provider,
      account_email: email,
      account_kind: st.provider === "microsoft_calendar"
        ? (st.account_kind ?? "work")
        : null,
      scope: t.scope ?? SCOPES[st.provider].join(" "),
      status: "active",
      last_error: null,
      access_expires_at: new Date(Date.now() + (t.expires_in ?? 3600) * 1000)
        .toISOString(),
    };
    let q = db.from("oauth_connections").select("id").eq(
      "provider",
      st.provider,
    );
    q = hostId ? q.eq("host_id", hostId) : q.eq("facility_id", facilityId);
    const ex = await q.maybeSingle();
    let id = (ex.data as { id: string } | null)?.id;
    if (id) {
      const up = await db.from("oauth_connections").update(row).eq("id", id);
      if (up.error) throw new Error("connection update failed");
    } else {
      const ins = await db.from("oauth_connections").insert(row).select("id")
        .single();
      if (ins.error) throw new Error("connection insert failed");
      id = (ins.data as { id: string }).id;
    }
    const sec = await encryptSecret(t.refresh_token, env("CALENDAR_TOKEN_KEY"));
    const s = await db.from("oauth_secrets").upsert({
      connection_id: id,
      ...sec,
      updated_at: new Date().toISOString(),
    }, { onConflict: "connection_id" });
    if (s.error) throw new Error("secret store failed");
    log.info("connected", { provider: st.provider, connection_id: id });
    const back = optEnv("EVENLINE_CONSOLE_URL");
    if (back) {
      return new Response(null, {
        status: 303,
        headers: {
          Location: `${back.replace(/\/+$/, "")}/#/${
            st.provider === "google_business" ? "reputation" : "tours"
          }?connected=1`,
        },
      });
    }
    return page(
      200,
      "Connected. You can close this window and return to Family Concierge.",
    );
  } catch (e) {
    log.warn("connect_failed", {
      provider: st.provider,
      reason: e instanceof OAuthError
        ? e.code
        : e instanceof Error
        ? e.message
        : "error",
    });
    return page(
      502,
      "The calendar could not be connected. Try again in a minute.",
    );
  }
}
