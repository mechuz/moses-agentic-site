// line-chat — chat ingress for the website widget (anonymous prospects) and the family app (signed-in family
// members). Both run the same concierge turn as the phone and SMS line (handleTurn in _shared/concierge.ts):
// emergency and allegation detectors, PHI rules, clinical hand-off, cases, leads and tours are shared, not forked.
//
// POST {PUBLIC_FUNCTIONS_URL}/line-chat?facility=<uuid>   JSON body:
//   Website widget (no Authorization header, or only the project's anon / publishable key):
//     { "session": "<widget token>", "message": "…", "client_msg_id"?: "…" }  -> one concierge turn
//     { "session": "<widget token>", "poll": true, "after"?: "<ISO time>" }    -> new AI / team replies
//   Family app (Authorization: Bearer <signed-in user's JWT>):
//     { "message": "…", "client_msg_id"?: "…" }  |  { "poll": true, "after"?: "<ISO time>" }
//   Response: { conversation_id, reply, action, with_team, messages? }
//
// Website chat is anonymous: it is never verified, the model never gets resident data or "verified"
// knowledge, call-offs are refused, and every session is rate limited (per session, per IP and per facility,
// atomically in public.chat_take_turn). The widget's session token is hashed; the raw token is never stored.
// The family app is verified by the sign-in itself: the user's family membership points at a contact in this
// facility (members.contact_id), so no passcode is asked.
//
// verify_jwt is off in config.toml (anonymous visitors have no JWT); this function checks the user JWT itself.
import { type Db, loadCarePack, loadFacility, must, serviceClient, userClient } from "../_shared/db.ts";
import { optEnv } from "../_shared/env.ts";
import { bearer, json } from "../_shared/http.ts";
import { logger } from "../_shared/log.ts";
import { CONCIERGE_ACTOR, handleTurn } from "../_shared/concierge.ts";
import { CHAT_LIMITS, chatCors, cleanChatText, clientIp, sha256Hex, validClientMsgId, validSessionToken } from "../_shared/chat.ts";
import type { Contact, Conversation, Facility } from "../_shared/types.ts";
import { CONTACT_COLS, CONVERSATION_COLS } from "../_shared/types.ts";

const log = logger("line-chat");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TURN_BUDGET_MS = 25_000;

Deno.serve(async (req) => {
  const started = Date.now();
  const url = new URL(req.url);
  const facilityId = url.searchParams.get("facility") ?? "";
  const origin = req.headers.get("origin");
  const envOrigins = (optEnv("EVENLINE_CHAT_ORIGINS") ?? "").split(",").map((s) => s.trim()).filter(Boolean);

  // Preflight: the facility's own origin list needs the facility, which the widget passes in the query.
  const db = serviceClient(CONCIERGE_ACTOR);
  let facility: Facility | null = null;
  if (UUID.test(facilityId)) {
    try {
      facility = await loadFacility(db, facilityId);
    } catch (e) {
      log.error("facility_load_failed", { err: e instanceof Error ? e.message : String(e) });
      return json({ error: "unavailable" }, 503);
    }
  }
  const h = chatCors(origin, [...envOrigins, ...(facility?.settings.chat?.origins ?? [])]);
  if (req.method === "OPTIONS") return new Response(null, { status: h["Access-Control-Allow-Origin"] ? 204 : 403, headers: h });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405, h);
  if (!facility || !facility.active) return json({ error: "unknown_facility" }, 404, h);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "invalid_json" }, 400, h);
  }

  // ---- who is asking? --------------------------------------------------------------------------------
  const token = bearer(req);
  const anon = !token || token === optEnv("SUPABASE_ANON_KEY") || token.startsWith("sb_publishable_");
  try {
    if (anon) {
      if (origin && !h["Access-Control-Allow-Origin"]) return json({ error: "origin_not_allowed" }, 403, h);
      if (facility.settings.chat?.enabled === false) return json({ error: "chat_disabled" }, 403, h);
      return await webChat(db, req, facility, body, h, started);
    }
    const uc = userClient(token!);
    const { data: u, error } = await uc.auth.getUser(token!);
    if (error || !u.user) return json({ error: "unauthorized" }, 401, h);
    return await appChat(db, u.user.id, facility, body, h, started);
  } catch (e) {
    log.error("chat_failed", { facility_id: facility.id, err: e instanceof Error ? e.message : String(e) });
    return json({
      error: "unavailable",
      reply: `Sorry, something went wrong on our side. If this is an emergency, call 911. You can also call ${facility.phone ?? "us"}.`,
    }, 503, h);
  }
});

// ============================================================================ website widget

async function webChat(db: Db, req: Request, f: Facility, body: Record<string, unknown>, h: Record<string, string>, started: number): Promise<Response> {
  if (!validSessionToken(body.session)) return json({ error: "invalid_session" }, 400, h);
  const sid = await sha256Hex(`${f.id}:${body.session}`);
  const ref = `web:${sid}`;

  if (body.poll === true) {
    const conv = await chatConversation(db, ref);
    return json({ conversation_id: conv?.id ?? null, messages: conv ? await newReplies(db, conv.id, body.after) : [] }, 200, h);
  }

  const text = cleanChatText(body.message);
  if (!text) return json({ error: "empty_message" }, 400, h);
  // Keyed with a server secret: a bare SHA-256 of an IPv4 address could be reversed by brute force.
  const ipKey = `ip:${await sha256Hex(`${optEnv("SUPABASE_SERVICE_ROLE_KEY") ?? ""}:${clientIp(req.headers)}`)}`;
  for (const [key, l] of [[`web:${sid}`, CHAT_LIMITS.session], [ipKey, CHAT_LIMITS.ip], [`fac:${f.id}`, CHAT_LIMITS.facility]] as const) {
    if (!(await takeTurn(db, key, f, l))) {
      log.warn("chat_rate_limited", { facility_id: f.id, scope: key.split(":")[0] });
      return json({
        error: "rate_limited",
        reply: `You're sending messages faster than we can answer. Please wait a few minutes, or call ${f.phone ?? "us"}. If this is an emergency, call 911.`,
      }, 429, h);
    }
  }

  let conv = await chatConversation(db, ref);
  if (!conv) {
    const ins = await db.from("conversations").insert({ facility_id: f.id, channel: "chat", contact_id: null, external_ref: ref, language: "en" })
      .select(CONVERSATION_COLS).single();
    conv = ins.error?.code === "23505" ? await chatConversation(db, ref) : must(ins, "create chat conversation") as Conversation;
  }
  if (!conv) throw new Error("chat conversation missing");
  return await turn(db, f, conv, null, "chat", text, body, h, started);
}

async function chatConversation(db: Db, ref: string): Promise<Conversation | null> {
  return must(await db.from("conversations").select(CONVERSATION_COLS).eq("channel", "chat").eq("external_ref", ref).maybeSingle(), "chat conversation") as Conversation | null;
}

// ============================================================================ family app

async function appChat(db: Db, userId: string, f: Facility, body: Record<string, unknown>, h: Record<string, string>, started: number): Promise<Response> {
  // Verified by membership: a family member's members row points at their contact in this facility.
  const ms = must(
    await db.from("members").select("contact_id").eq("user_id", userId).eq("org_id", f.org_id).eq("role", "family").not("contact_id", "is", null),
    "family membership",
  ) as { contact_id: string }[];
  const contact = ms.length
    ? (must(
      await db.from("contacts").select(CONTACT_COLS).in("id", ms.map((m) => m.contact_id)).eq("facility_id", f.id).limit(1),
      "family contact",
    ) as Contact[])[0]
    : undefined;
  if (!contact) return json({ error: "not_linked", detail: "This account is not linked to a family contact at this facility." }, 403, h);

  if (body.poll === true) {
    const conv = await appConversation(db, f, contact, false);
    return json({ conversation_id: conv?.id ?? null, messages: conv ? await newReplies(db, conv.id, body.after) : [] }, 200, h);
  }
  const text = cleanChatText(body.message);
  if (!text) return json({ error: "empty_message" }, 400, h);
  if (!(await takeTurn(db, `app:${userId}`, f, CHAT_LIMITS.app))) {
    return json({ error: "rate_limited", reply: `You're sending messages quickly. Please wait a few minutes, or call ${f.phone ?? "us"}.` }, 429, h);
  }
  const conv = (await appConversation(db, f, contact, true))!;
  return await turn(db, f, conv, contact, "app", text, body, h, started, userId);
}

/** One app thread per contact: reuse the open one if it was active in the last 24 hours. */
async function appConversation(db: Db, f: Facility, contact: Contact, create: boolean): Promise<Conversation | null> {
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const hit = (must(
    await db.from("conversations").select(CONVERSATION_COLS).eq("facility_id", f.id).eq("channel", "app").eq("contact_id", contact.id)
      .in("status", ["open", "handed_off"]).gte("last_message_at", since).order("last_message_at", { ascending: false }).limit(1),
    "app conversation",
  ) as Conversation[])[0];
  if (hit || !create) return hit ?? null;
  return must(
    await db.from("conversations").insert({ facility_id: f.id, channel: "app", contact_id: contact.id, language: contact.language ?? "en" })
      .select(CONVERSATION_COLS).single(),
    "create app conversation",
  ) as Conversation;
}

// ============================================================================ shared

async function turn(
  db: Db,
  f: Facility,
  conv: Conversation,
  contact: Contact | null,
  channel: "chat" | "app",
  text: string,
  body: Record<string, unknown>,
  h: Record<string, string>,
  started: number,
  userId?: string,
): Promise<Response> {
  const pack = await loadCarePack(db, f.care_type);
  const clientId = validClientMsgId(body.client_msg_id) ? body.client_msg_id : crypto.randomUUID();
  const result = await handleTurn({
    db,
    log,
    facility: f,
    pack,
    conversation: conv,
    contact,
    channel,
    text,
    callerPhone: "",
    externalRef: `${channel}:${conv.id}:${clientId}`,
    deadline: started + TURN_BUDGET_MS,
    preVerified: channel === "app" && !!userId,
  });
  log.info("chat_turn", { conversation_id: conv.id, channel, action: result.action, silent: result.silent, ms: Date.now() - started });
  return json({
    conversation_id: conv.id,
    reply: result.silent ? null : result.reply,
    action: result.action,
    // The conversation is with a team member now: the client polls for their reply.
    with_team: result.silent || result.action === "handoff" || result.action === "emergency",
    ...(result.silent ? { notice: "A team member is handling this conversation and will reply here." } : {}),
  }, 200, h);
}

/** AI and team replies after `after` (ISO), oldest first. */
async function newReplies(db: Db, conversationId: string, after: unknown) {
  const since = typeof after === "string" && !Number.isNaN(Date.parse(after)) ? new Date(after).toISOString() : new Date(0).toISOString();
  return must(
    await db.from("messages").select("id, at, author, body").eq("conversation_id", conversationId).in("author", ["ai", "staff"])
      .gt("at", since).order("at").limit(50),
    "new replies",
  );
}

async function takeTurn(db: Db, key: string, f: Facility, l: { limit: number; windowSeconds: number; total: number }): Promise<boolean> {
  const r = await db.rpc("chat_take_turn", {
    p_key: key,
    p_facility: f.id,
    p_limit: l.limit,
    p_window_seconds: l.windowSeconds,
    p_max_total: l.total,
  });
  if (r.error) {
    // Fail closed for anonymous traffic (cost and abuse), open for signed-in family members.
    log.error("rate_check_failed", { code: r.error.code, scope: key.split(":")[0] });
    return key.startsWith("app:");
  }
  return r.data === true;
}
