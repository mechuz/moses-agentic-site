# Evenline backend

Supabase (Postgres, Auth, Edge Functions), Twilio (voice + SMS), the Anthropic Messages API (the concierge's language model), Brevo (email) and FCM / APNs (push) for Evenline's 24/7 line. See `../SPEC.md` §3–6 for the product rules this code implements.

```
 INBOUND                                        EDGE FUNCTIONS (Deno)                     POSTGRES (RLS on every table)
 Phone call / text ─▶ Twilio number ─signed─▶  line-inbound   ─┐                       orgs, facilities, members
 Website chat widget ─────────────────────▶   line-chat (anon) ├─▶ _shared/concierge ─▶  contacts, residents
 Family app (signed in) ───── user JWT ───▶   line-chat (app)  ┘    1. deterministic      conversations, messages
                                                                       safety checks      cases, case_events, grievances
 Console (owner/admin/director) ─ JWT ────▶   broadcast-send          2. model + tools    leads, tours, partners
 Console (staff) ──────────────── JWT ────▶   notify                                     call_offs, call_off_offers
 pg_cron + pg_net (every minute) ─secret──▶   sla-sweeper                                reviews, broadcasts, knowledge
                                                    │                                    device_tokens, notification prefs
 OUTBOUND (_shared/notify-core, logged in           ▼                                    account_deletion_requests
 outbound_messages, consent + quiet hours)   Twilio REST: SMS, voice pages               outbound_messages, chat_rate_limits
                                             Brevo: email (no PHI)                       audit_log (append-only, 13 tables)
                                             FCM HTTP v1 / APNs: push (no PHI)
```

The concierge calls the model named in `ANTHROPIC_MODEL` (required; there is no default in code). Every channel runs the same turn (`handleTurn` in `_shared/concierge.ts`): emergency, crisis, allegation and clinical detectors run before the model, then the model answers with tools (`open_case`, `create_lead`, `log_call_off`, `book_tour`, `handoff_to_human`, `emergency_page`, `report_allegation`), and the code checks its output again before anything is sent.

## What is where

| Path | Purpose |
|---|---|
| `supabase/migrations/0001_evenline_core.sql` | SPEC §6 schema: enums, domains, tables, FKs (tenant-safe composite keys), indexes, `updated_at` triggers, RLS, SECURITY DEFINER helpers, SLA computation, grievance close gate, append-only `audit_log` + audit triggers, passcode RPCs, `rate_case`, `route_case` |
| `supabase/migrations/0002_care_packs.sql` | `care_packs` reference table seeded with the 7 packs (vocabulary, departments, stages, intent→department routing, payers, compliance, emergency rules); department/stage validation triggers; `route_intent()` |
| `supabase/migrations/0003_channels_and_hardening.sql` | Channels (web chat rate limits, push device tokens, notification preferences, broadcast channels, account deletion requests) and hardening (audit on 13 tables, family case rules, case-based transcript access, review approval, passcode lockouts, escalation scheduling, call-off confirmation, tour capacity lock, tenant-scoped helpers, allegation routing in every pack). Details below |
| `supabase/migrations/0004_care_rules_and_onboarding.sql` | Shared care rules: no rating or review request for sensitive cases (sticky `cases.sensitive`), no review gating, the grievance / allegation resolve-and-close gate, allegations P1 in `Administration` in every pack with the administrator and the pack's clinical lead named for paging (and able to see those cases), and locked once filed (`cases.is_allegation`); grievance and allegation records kept (no delete or truncate of the case, its grievance record or its timeline; a resolved record is never emptied) and the contract-end erasure `erase_org_records()`; `orgs.slug` / `facilities.slug` for provisioning. Details below |
| `supabase/migrations/0005_record_integrity.sql` | Record integrity: a timeline entry never moves to another case and a grievance's or allegation's timeline is append-only; "written" means a letter or digit in any script (`is_blank()`, the same under any ctype); a written investigation or decision is never emptied, whatever the case's status; the contract-end erasure bound to `erase_org_records()` (per-call token) and to the whole org (checked at commit). Details below |
| `supabase/migrations/0006_written_rule.sql` | Narrows `is_blank()`: modifier letters alone (the Arabic tatweel, the Japanese long vowel mark) are not a written record; Japanese text with them still counts |
| `supabase/seed.sql` | The fictional demo org used everywhere else (app, site, extension): "Northbrook Senior Living (demo)", plan portfolio, one building per care pack in Tennessee. Cedar Glen (SNF), The Laurel (ALF) and Juniper House (MC) carry the full fixtures; Willow Ridge (CCRC), Northbrook Home Care, Northbrook Hospice and Sunpath (adult day) are minimal. Every building names its clinical lead. Phone numbers only in the fictional block NXX-555-0100..0199 (area codes 615, 629, 901) and example.com addresses |
| `supabase/functions/line-inbound` | Twilio voice + SMS webhook |
| `supabase/functions/line-chat` | Website chat widget (anonymous) and family-app chat (signed in) |
| `supabase/functions/broadcast-send` | Send a family / staff broadcast by SMS, email and push, and record its stats |
| `supabase/functions/notify` | On-demand notifications: `case_alert`, `escalation`, `call_off_offers`, `review_request` |
| `supabase/functions/sla-sweeper` | Scheduled: escalations, call-off waves, reputation, scheduled broadcasts and deferred texts, passcode notices, housekeeping |
| `supabase/functions/_shared/concierge.ts` | The concierge brain (model + tools + deterministic safety), shared by every channel |
| `supabase/functions/_shared/care-rules.ts` | The shared care rules in code (mirror of migration 0004): which cases never get rating or review text, allegation categories and department, who an allegation pages per pack |
| `supabase/functions/_shared/safety.ts` | Deterministic detectors (en + es): emergencies, self-harm and threats, hospice deaths and symptom crises, abuse/neglect allegations, clinical questions, "human" requests, STOP/HELP, volunteered passcodes, shift-offer replies; scripted replies |
| `supabase/functions/_shared/notify-core.ts` | Outbound engine: SMS / voice / email / push with logging, consent, recipient quiet hours; pages; escalations; call-off offers; reputation; security alerts |
| `supabase/functions/_shared/push.ts` | FCM HTTP v1 (android, web) and APNs token auth (ios) senders; pluggable registry |
| `supabase/functions/_shared/broadcast.ts` | Broadcast audience, per-channel compliance, PHI check, sending and stats |
| `supabase/functions/_shared/chat.ts`, `line-text.ts` | Chat limits and helpers; voice greeting and SMS keyword texts |
| `supabase/functions/tests` | Deno unit tests (safety, Twilio signatures vs. the official helper, time zones, escalation timing, routing, push signing and requests, chat, broadcasts, disclosures, care rules against the migrations, the outbound engine end to end on an in-memory database, call-off confirmation by text only, required settings, the provisioning generator) |
| `supabase/tests/sql` | Postgres test suite: RLS visibility matrix and business rules for 0001–0006, and the provisioning output applied twice (run against a throw-away database) |
| `tools/provision.ts` | Onboarding JSON → checked, idempotent SQL (org, facilities, on-call, departments, knowledge base, staff, memberships). See `onboarding/README.md` |
| `onboarding/` | How to onboard a customer: the file format, a fictional `example.json` with its generated `example.sql`, and the 14-day go-live checklist |
| `supabase/config.toml` | CLI config; `verify_jwt = false` for all five functions (each authenticates its callers itself, see below) |

## Environment

Set with `supabase secrets set NAME=value` (never commit values). `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are injected by the platform.

| Variable | Required | Used by | Notes |
|---|---|---|---|
| `PUBLIC_FUNCTIONS_URL` | yes | all | `https://<project-ref>.supabase.co/functions/v1`. Used to validate Twilio signatures (Twilio signs the public URL) and to build TwiML action URLs |
| `TWILIO_ACCOUNT_SID` | yes | line-inbound, outbound | |
| `TWILIO_AUTH_TOKEN` | yes | line-inbound, outbound | Signature validation + REST auth |
| `TWILIO_MESSAGING_SERVICE_SID` | no | outbound SMS | If set, outbound SMS use the Messaging Service (A2P 10DLC campaign) instead of the facility number |
| `TWILIO_PAGER_FROM` | no | voice pages | Caller ID for emergency voice pages when a facility has no number |
| `ANTHROPIC_API_KEY` | yes | concierge | Sent as `x-api-key` with `anthropic-version: 2023-06-01` |
| `ANTHROPIC_MODEL` | yes | concierge | Set it to the model your account uses. There is no default in code: if it is missing, every concierge turn fails with `Missing required environment variable ANTHROPIC_MODEL` in the function log and the caller is handed to a person, the same as a missing `ANTHROPIC_API_KEY` |
| `ANTHROPIC_SERVER_FALLBACK` | no | concierge | `on` (default) sends `fallbacks: "default"` with beta `server-side-fallback-2026-07-01`. Where the model supports it, this covers one case only: a request declined by the cyber or frontier-LLM safety classifiers is retried once, server-side, on Anthropic's recommended fallback model. Every other decline still comes back as `stop_reason: "refusal"`, and the concierge turns that into a hand-off to staff. Set `off` to disable; the code also turns it off by itself if the API rejects the parameter |
| `BREVO_API_KEY` | yes (email) | outbound email | |
| `BREVO_SENDER_EMAIL` / `BREVO_SENDER_NAME` | yes / no | outbound email | Verified sender (set up SPF/DKIM for the domain in Brevo) |
| `EVENLINE_INTERNAL_SECRET` | yes | notify, sla-sweeper, broadcast-send | ≥ 32 random chars; sent as `x-evenline-secret` by pg_cron and other servers |
| `EVENLINE_CONSOLE_URL` | no | links | Fallback when `facilities.settings.console_url` is not set |
| `EVENLINE_CONSOLE_ORIGINS` | no | notify, broadcast-send | Comma-separated CORS allowlist for browser calls from the console |
| `EVENLINE_CHAT_ORIGINS` | no | line-chat | Comma-separated CORS allowlist for the website widget, added to each facility's `settings.chat.origins` |
| `EVENLINE_UNSUBSCRIBE_EMAIL` | no | email | Mailbox for CAN-SPAM unsubscribe (`List-Unsubscribe`) on review-request and broadcast email. Default: the sender address |
| `FCM_SERVICE_ACCOUNT_JSON` | for android / web push | push | Firebase service-account JSON (raw or base64) with `client_email`, `private_key`, `project_id`. Web tokens are FCM web registration tokens |
| `APNS_KEY_ID`, `APNS_TEAM_ID` | for iOS push | push | From the Apple Developer account (Keys → APNs auth key) |
| `APNS_PRIVATE_KEY` | for iOS push | push | The `.p8` contents (PKCS#8 PEM, P-256), raw or base64 |
| `APNS_BUNDLE_ID` | for iOS push | push | `apns-topic`, the app's bundle id |
| `APNS_ENV` | no | push | `production` (default) or `sandbox` for development builds |

A push platform with no credentials reports `not_configured` and is skipped; nothing else fails.

## Deploy

```bash
cd evenline/backend
supabase link --project-ref <project-ref>
supabase db push                      # applies 0001 … 0006 (seed.sql is for local/demo only)
supabase secrets set PUBLIC_FUNCTIONS_URL=https://<project-ref>.supabase.co/functions/v1 \
  TWILIO_ACCOUNT_SID=AC… TWILIO_AUTH_TOKEN=… ANTHROPIC_API_KEY=… ANTHROPIC_MODEL=… \
  BREVO_API_KEY=… BREVO_SENDER_EMAIL=line@yourdomain.com EVENLINE_INTERNAL_SECRET="$(openssl rand -hex 32)"
for f in line-inbound line-chat broadcast-send notify sla-sweeper; do
  supabase functions deploy "$f" --no-verify-jwt
done
```

Local: `supabase start && supabase db reset` (migrations + seed), then `supabase functions serve --env-file supabase/.env.local` and expose it with a tunnel. Set `PUBLIC_FUNCTIONS_URL` to the tunnel URL (for example `https://<tunnel-host>/functions/v1`) so Twilio signatures validate, and set `ANTHROPIC_MODEL` in `.env.local` to the model your account uses.

### Schedule the sweeper (pg_cron + pg_net)

Enable the `pg_cron` and `pg_net` extensions (Dashboard → Database → Extensions), then run once in the SQL editor:

```sql
select vault.create_secret('https://<project-ref>.supabase.co/functions/v1', 'evenline_functions_url');
select vault.create_secret('<the EVENLINE_INTERNAL_SECRET value>', 'evenline_internal_secret');

select cron.schedule('evenline-sla-sweeper', '* * * * *', $$
  select net.http_post(
    url     := (select decrypted_secret from vault.decrypted_secrets where name = 'evenline_functions_url') || '/sla-sweeper',
    headers := jsonb_build_object(
                 'Content-Type', 'application/json',
                 'x-evenline-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'evenline_internal_secret')),
    body    := '{}'::jsonb,
    timeout_milliseconds := 55000);
$$);
```

## Endpoints

`verify_jwt` is off for every function (Twilio and anonymous website visitors have no Supabase JWT); each function checks its own callers.

### `line-inbound` (Twilio)

Every request must carry a valid `X-Twilio-Signature`.

| Step (`?step=`) | What it does |
|---|---|
| _(none)_ | New call: the greeting (always discloses the AI assistant and says to call 9-1-1 for emergencies, even with a custom greeting) and a speech `<Gather>`. New text: STOP / START / HELP (English and Spanish; plain-language "please stop texting me" is an opt-out too), call-off confirmations and shift-offer YES/NO, then the concierge |
| `gather` | One voice turn. If the concierge needs more than about 3.5 s (tool calls), the caller hears "One moment" and is redirected to `wait` |
| `wait` | Picks up the reply when it is ready; after about 16 s with no reply the caller is handed to a person or offered a call-back |
| `screen`, `screen-accept` | Call screening on live transfers: the person answering hears which line is calling and presses 1. A voicemail never presses 1, so it does not count as answered |
| `dial-status` | After a transfer: if nobody accepted, the next number on the on-call ladder (up to 3), then a P2 call-back case |
| `status`, `sms-status` | Call status and SMS delivery callbacks |

### `line-chat` (website widget and family app)

`POST {PUBLIC_FUNCTIONS_URL}/line-chat?facility=<facility uuid>`, JSON body:

| Caller | Body | Notes |
|---|---|---|
| Website widget: no `Authorization`, or only the anon / publishable key | `{"session": "<widget token>", "message": "…", "client_msg_id"?: "…"}` | `session` is the widget's own random token, 22–128 URL-safe characters, kept in the browser. It is hashed with the facility id; the raw token is never stored |
| Family app: `Authorization: Bearer <user JWT>` | `{"message": "…", "client_msg_id"?: "…"}` | The user's `members` row (role family) must point at a contact in this facility (`members.contact_id`). No passcode is asked: the sign-in is the verification |
| Either | `{"poll": true, "after"?: "<ISO time>", "session"?: …}` | New AI and team replies since `after`, oldest first (for hand-offs, where a person answers later) |

Response: `{conversation_id, reply, action, with_team, notice?}`. `with_team` is true once a person has the conversation (the client polls). Errors: `400 invalid_json | invalid_session | empty_message`, `401 unauthorized`, `403 origin_not_allowed | chat_disabled | not_linked`, `404 unknown_facility`, `429 rate_limited` (with a `reply` to show), `503 unavailable` (with a `reply` that gives the facility number and 9-1-1).

- **Website chat is anonymous and never verified.** The model never gets resident data, the caller's cases or "verified" knowledge; call-offs are refused; the first reply says it is an automated AI assistant and how to reach a person; the AI asks for a name and phone number or email before it can open a request or lead. Emergencies, crises and allegations still page the team.
- **Limits** (atomic, in `chat_take_turn`): 12 messages per 10 minutes and 60 per lifetime per widget session, 40 per 10 minutes per client IP (hashed), 600 per hour per facility; 30 per 10 minutes per family-app user; 1,500 characters per message. Anonymous traffic fails closed if the limit check itself fails.
- **CORS**: browser origins must be in `EVENLINE_CHAT_ORIGINS` or the facility's `settings.chat.origins`. `settings.chat.enabled: false` turns the website widget off for a facility.
- Family-app conversations are one thread per contact, reused while active in the last 24 hours.

### `broadcast-send` (console)

`POST {PUBLIC_FUNCTIONS_URL}/broadcast-send`, JSON body `{"broadcast_id": "<uuid>", "channels"?: ["sms","email","push"], "urgent"?: bool, "dry_run"?: bool, "send_now"?: bool}`.

- **Auth**: the console user's JWT, and the user must be an owner, admin or director of the broadcast's facility (`is_facility_manager`), or `x-evenline-secret` for servers. Everyone else gets `403`.
- **Channels**: from the request, else `broadcasts.channels`, else the legacy `broadcasts.channel` (`app` = push).
- **No PHI, any channel**: title and body are checked for current residents' names (full, first + last initial, first + middle initial + last), dates of birth and record numbers (MRN, Medicare / Medicaid / SSN). A hit returns `422 possible_phi` with the kinds found (never the text).
- **SMS**: only contacts with recorded SMS consent and no STOP; one text per phone number; the facility name first and "Reply STOP to opt out." (Spanish for Spanish-speaking contacts) last. Between 20:00 and 08:00 in the recipient's time zone (`contacts.timezone`, else the facility's) texts are queued and the sweeper sends them after 08:00 (they expire after 36 hours); `urgent` (closures, safety notices) sends now. Consent and STOP are checked again when a queued text goes out.
- **Email**: only contacts with recorded email consent; CAN-SPAM footer with the facility's postal address and an unsubscribe route (`List-Unsubscribe`). A facility without `address` sends no broadcast email (counted as blocked).
- **Push**: registered devices of family members linked to the audience's contacts (or of staff members, for a staff audience), unless the member turned "broadcasts" off.
- **Responses**: `200 {ok, dry_run, channels, …counts}` for a dry run; `202` when `scheduled_for` is in the future (the sweeper sends it then; `send_now` overrides); `409 already_sent` or when another sender holds the claim; `200 {ok, stats}` after sending. A broadcast is sent once (`send_started_at` claim), `sent_at` and `stats` (`{contacts, sms|email|push: {recipients, sent, failed, blocked, deferred}}`) are written by the server only, and an audit row records the counts.

### `notify` (console and servers)

`{"type": "case_alert" | "escalation" | "call_off_offers" | "review_request", "case_id" | "call_off_id": …}` with the user's JWT or `x-evenline-secret`.

- Cases the concierge opens already alert their department. For cases staff create in the console, call `case_alert`.
- Manual "Escalate": `{"type":"escalation","case_id":…,"level"?:n}`. The level can only go up, within the ladder (P1/P2 may re-page the top rung); staff and on-call get a 5-minute cooldown per case, owners, admins and directors do not.
- Call-offs entered by hand: `call_off_offers`; the sweeper also starts any confirmed call-off still un-offered after 2 minutes.
- Family ratings go through the `rate_case(case_id, rating)` RPC; the sweeper sends the review request or the service-recovery alert. A director re-routes a case with `route_case(case_id, department, note)`.

### RPCs for the apps (PostgREST, user JWT)

| RPC / table | Purpose |
|---|---|
| `register_device_token(p_platform 'ios'\|'android'\|'web', p_token)` → uuid | Save this device's push token for the signed-in user (moves the token if another user had it; keeps the 20 most recent per user) |
| `unregister_device_token(p_token)` → boolean | On sign-out |
| `set_my_notification_prefs(p_prefs jsonb, p_org uuid default null)` | Per category (`p1`, `new_cases`, `sla_breaches`, `leads`, `call_offs`, `family_messages`, `broadcasts`) a `{push, sms, email}` map of booleans. P1 emergency alerts cannot be turned off |
| `insert into account_deletion_requests (org_id, note)` | In-app account deletion request (App Store 5.1.1(v), Google Play). The user sees their own requests; owners and admins see and close them (`status` completed / rejected, `note`). Closing a request records the decision; deleting the auth user and the member row is done by the admin (Dashboard → Authentication, or the Auth admin API) |

## Migration 0003 in short

- **Audit** on 13 tables (cases, leads, grievances, call_offs, orgs, facilities, members, contacts, residents, knowledge, broadcasts, account_deletion_requests, device_tokens). Values are recorded only for whitelisted, non-free-text columns; for `settings` only the names of the changed keys; contact phone, email and notes, and every push token, are never copied into the log.
- **Cases**: signed-in users cannot backdate a case or touch server-owned bookkeeping (escalation level, SLA breach, review and recovery stamps); a family member can open requests only about their own resident, only on their own conversation, at most 5 a day. `next_escalation_at` drives the sweeper (cleared when the ladder is used up), and `reputation_processed_at` makes each rating processed once.
- **Access follows cases**: owners and admins see every transcript; directors and on-call also see conversations handed to a person; other staff see a transcript, a resident or a contact only through a case they can see (assigned to them, or their department's). Families see their own.
- **Reviews**: the review itself (rating, text, author, source) cannot be edited; changing an approved reply to a low-star review clears the approval.
- **Passcodes**: only owners, admins and directors set or reset them, and the family is told by text or email when that happens. 5 wrong tries lock for 30 minutes; a third lockout within 24 hours locks until staff reset it and alerts the administrator (SMS, email, push; no PHI).
- **Call-offs** logged by the AI wait for the staff member's text confirmation (`confirmed_at`) before replacement offers go out, so a spoofed caller ID alone cannot start them.
- **Tours** are booked with `book_tour_slot` (advisory lock + capacity check in one transaction), so two callers cannot overbook a slot.
- **Routing helpers** (`facility_departments`, `route_intent`, `facility_stages`) answer only members of the facility's org.
- **Care packs**: SNF and ALF packs now run the elopement protocol (secure units); every pack routes `abuse_allegation` to a department it has (0004 moves them all to `Administration`).
- **Channels**: `device_tokens`, `members.notification_prefs`, `account_deletion_requests`, `chat_rate_limits` (service role only), `broadcasts.channels / urgent / send_started_at`, `contacts.timezone`, `outbound_messages` channel `push` and purposes `allegation_page`, `call_off_confirm`, `security_alert`.

## Migration 0004 in short: shared care rules

These rules hold in the database (triggers and RPCs, so the console, the apps and the functions all obey them), in the outbound engine (`_shared/care-rules.ts`, used by `notify-core.ts` and the concierge) and in the console demo. Change all three together.

- **No rating, no review request for sensitive cases.** A grievance; an allegation of abuse, neglect, exploitation or mistreatment; any P1; a crisis or self-harm case (`crisis`, `behavioral_crisis`, `self_harm`, `suicide`, `suicide_risk`, `mental_health_crisis`); a death, possible death or end-of-life case (`death`, `death_notification`, `possible_death`, `end_of_life`, `symptom_crisis`, `bereavement`; the hospice "possible death at home" page is filed as `death_notification`); or a case staff flagged. `cases.sensitive` / `sensitive_reason` are set by the server and are sticky (a P1 lowered to P2 stays excluded; staff can set the flag, nobody can clear it). `rate_case` refuses these cases with a plain reason; a satisfaction score or a `review_requested_at` stamp cannot be written on them by anyone, the service role included; and an outbound `review_request` must name a resolved, rated, non-sensitive case or the insert fails (so does an update that changes what a logged row is or sends: purpose, the case it names, facility, channel, recipient, contact or text; delivery status updates are not re-checked). `reputationFollowUp` checks first and records `review_request_blocked` instead of trying.
- **No review gating.** Every family that rates any other resolved case gets the same review request, whatever the score: `settings.reputation.ask_all` cannot be `false` (check constraint) and `min_rating` is ignored. No `review_url`, no review requests. A rating of 1 or 2 also alerts the administrator for service recovery.
- **Grievance and allegation gate.** Resolving or closing a grievance or an allegation (by any path: a direct update, an RPC, the console) needs the grievance record's written investigation summary and decision. "Written" means `is_blank()` is false (the 0001 close gate uses the same test); 0005 defines it as at least one letter or digit, in any script, and 0006 leaves out modifier letters. The record can be reworded (the audit log records which fields changed) but, once written, its investigation and decision cannot be emptied (0004 checked this only while the case was resolved or closed; 0005 checks it whatever the status, so reopening a case does not make the record a draft again); while the case is closed, the record stays closed; a record never moves to another case.
- **Records are kept.** A grievance or allegation case, its grievance record (any grievance record) and its timeline (`case_events`) are never deleted (and, since 0005, the timeline is append-only and its entries never move to another case), and `cases`, `case_events` and `grievances` cannot be truncated: `BEFORE DELETE` / `BEFORE TRUNCATE` triggers refuse it for every role in normal operation, the service role, the database owner and a superuser included (signed-in users have no delete policy anyway). TRUNCATE is also revoked from `anon`, `authenticated` and the service role on all 24 Evenline tables (Supabase's default privileges grant it on new tables, so revoke it on any table you add). An ordinary case can still be deleted by the service role or the database owner (its timeline and review first); no app path does it. The one way to delete these records is the contract-end erasure (see Retention under HIPAA notes).
- **Allegations** are P1 grievances in every pack, routed to the pack's `Administration` department (added to all seven packs; a facility cannot route them elsewhere). **Once an allegation, always an allegation**: the trigger sets `cases.is_allegation` the first time a case has an allegation category and nobody can clear it. From then on, open or resolved, an update that changes the category to a non-allegation one, lowers the priority below P1, takes the case off the grievance log or moves it out of the allegation department is refused, alone or combined, by every role in normal operation (signed-in staff including the clinical lead, the service role, the database owner, a superuser). Moving between allegation categories (abuse → neglect) is allowed. **Where the database stops:** a session that turns triggers off (`session_replication_role = replica`, `ALTER TABLE … DISABLE TRIGGER`) or drops a constraint is outside what it can enforce. There, the check constraint `cases_allegation_sticky` (`is_allegation` must match the category; an allegation must be P1 and a grievance) still refuses clearing the flag, changing the category, lowering the priority or un-marking the grievance one at a time, but a check sees only the new row: one statement that clears the flag and recategorises together, a department move (checking it needs the pack) and deletes get through. `tests/sql/30_care_rules.sql` pins both sides of that line. A wrongly filed allegation is resolved with the investigation's written finding, never recategorised. Each pack names who is paged: the administrator (Administrator, Executive Director, Agency Director, Center Director) and the clinical lead (`settings.oncall.clinical_lead`, else a ladder rung with the pack's `clinical_lead_role`): Director of Nursing (SNF; Health Center DON in a CCRC), Health & Wellness Director (ALF, memory care), Clinical Manager (home care), Clinical Director (hospice), Program Director (adult day). The abuse coordinator, the Administration contacts and the charge nurse (text only) are paged too. Directors of the pack's clinical department also see the Administration department's cases, where allegations land. A family can report one from the app.
- **Provisioning keys**: `orgs.slug`, `facilities.slug` (unique per org) for `tools/provision.ts`.

## Migration 0005 in short: record integrity

Closes four ways round the 0004 record guards that a review found. Like 0004, these hold for every role in normal operation: signed-in staff, the clinical lead, the service role, the database owner and a superuser.

- **Timelines.** A `case_events` row never moves to another case (any case: `case_id` cannot change). The timeline of a grievance or an allegation is append-only: its entries are never updated (not the body, kind, detail, time, actor or family visibility; a correction is a new `note` entry) and, as in 0004, never deleted. Before this, an entry could be moved to an ordinary case and deleted there. The edge functions and the triggers only ever insert timeline entries; an ordinary case's entries can still be edited or deleted by the service role (no app path does it).
- **What counts as written.** `is_blank()` is true unless the text holds a Unicode letter of general category Lu, Ll, Lt or Lo, or a decimal digit (Nd), in any script, other than the Hangul and halfwidth fillers U+115F, U+1160, U+3164 and U+FFA0 (the Braille blank U+2800 is a symbol, so it never counts either). "Se investigó", "调查完成", "レビュー済み", "تم التحقيق", "Проверено" and "2" are written; spaces, zero-width characters (U+200B–U+200D), bidi marks (U+200E, U+200F, U+202A–U+202E, U+2066–U+2069), the soft hyphen, variation selectors, combining marks alone, modifier letters alone (Lm: the Arabic tatweel U+0640, the Japanese long vowel mark U+30FC and its halfwidth form U+FF70, U+02D0, U+02BC, the iteration mark U+3005), punctuation alone and emoji alone are not. Japanese text with "ー" still counts through its kana and kanji (Lo). The test is an explicit list of code-point ranges (Unicode 15.1), not `[[:alpha:]]`, because Postgres's character classes depend on the database's ctype (ASCII-only under `C`, and they count U+3164 as a letter under `C.UTF-8` and ICU). The SQL suite checks the same answer for every example and every Basic Multilingual Plane code point under every collation the database has, that all 397 modifier letters are blank, and the number of code points that count (49,095 in the BMP, 137,005 in all), and the whole suite passes with the database created as `C`, `C.UTF-8` or `en_US.UTF-8` (`TEST_DB_LOCALE`, below) and with the ICU provider (`en-US`). The demo console mirrors it: written = `/[\p{Lu}\p{Ll}\p{Lt}\p{Lo}\p{Nd}]/u` after removing `[\u115F\u1160\u3164\uFFA0\u2800]` and the letters and digits Unicode 16 and 17 added; the demo, Chromium and the database give the same answer for every code point.
- **Never emptied.** Once the investigation summary or the decision is written, an update that makes it blank is refused whatever the case's status: open, resolved, closed, or reopened (reopening and then emptying used to work). Rewording in any script is allowed and audited; a field never written can still be drafted blank.
- **Erasure bound to its function and to the whole org.** `erase_org_records()` now keeps a random per-call token in `evenline.erase_token` and in its `erase` start audit row, and the delete guards (`erasing_org()`) need it, besides the owner role, `evenline.erase_org` and the audit row of the same transaction. So setting `evenline.erase_org` and writing an `erase` audit row by hand opens nothing. The token is not a secret from the database owner or a superuser, who could copy it by hand too; for that case a deferred constraint trigger (`tg_erase_whole_org`) runs at commit for every `erase` audit row and refuses the commit while the org still has a case, a grievance record or a timeline entry. One record never goes on its own, and a forged `erase` row could only ever commit alongside the erasure of all of the org's case records, and stays in the append-only audit log. Turning triggers off or replacing these functions (DDL) is outside what the database can enforce, as in 0004.

## Twilio number setup (one number per facility)

1. Buy a number. Put it on the facility row as `facilities.phone` (E.164): calls and texts to that number belong to that facility.
2. Configure the number (Console → Phone Numbers → the number, or the REST API):

```bash
curl -X POST "https://api.twilio.com/2010-04-01/Accounts/$TWILIO_ACCOUNT_SID/IncomingPhoneNumbers/PNxxxxxxxx.json" \
  -u "$TWILIO_ACCOUNT_SID:$TWILIO_AUTH_TOKEN" \
  --data-urlencode "VoiceUrl=$PUBLIC_FUNCTIONS_URL/line-inbound" --data-urlencode "VoiceMethod=POST" \
  --data-urlencode "VoiceFallbackUrl=https://handler.twilio.com/twiml/EHxxxx" \
  --data-urlencode "StatusCallback=$PUBLIC_FUNCTIONS_URL/line-inbound?step=status" --data-urlencode "StatusCallbackMethod=POST" \
  --data-urlencode "SmsUrl=$PUBLIC_FUNCTIONS_URL/line-inbound" --data-urlencode "SmsMethod=POST"
```

   - `VoiceFallbackUrl`: a TwiML Bin that `<Dial>`s the front desk / charge nurse, so calls still connect if the function is down.
   - If the number is in a Messaging Service whose integration is "Send a webhook", set the service's incoming-message URL to `…/line-inbound` instead.
3. US SMS needs A2P 10DLC registration (brand + campaign) before carriers deliver. Keep Twilio's Advanced Opt-Out on: Twilio answers the exact STOP keywords itself; `line-inbound` records every opt-out on the contact (including plain-language ones Twilio does not catch, which it confirms by text) and never texts opted-out contacts.
4. Fill `facilities.settings` (shape below), preferably with `tools/provision.ts` from an onboarding file (`onboarding/README.md`). At minimum `oncall.charge_nurse.phone`, `oncall.administrator.phone`, `oncall.clinical_lead.phone`, `oncall.ladder`.

### `facilities.settings`

See `supabase/seed.sql` for complete examples.

```jsonc
{
  "console_url": "https://app.example.com",
  "business_hours": {"mon": ["08:00", "17:00"], "sat": null},
  "oncall": {
    "charge_nurse":  {"name": "Charge Nurse on duty", "role": "charge_nurse", "phone": "+1…"},
    "administrator": {"name": "…", "role": "administrator", "phone": "+1…", "email": "…"},
    "clinical_lead": {"name": "…", "role": "don", "phone": "+1…", "email": "…"},  // DON / wellness director / …; paged for allegations
    "abuse_coordinator": {"name": "…", "phone": "+1…", "email": "…"},   // optional; also paged for allegations
    "transfer_number": "+1…",                               // live hand-offs (default: charge nurse)
    "ladder": [{"role": "charge_nurse", "phone": "+1…"}, {"role": "don", "phone": "+1…", "email": "…"}],
    "escalation_minutes": {"P1": 5, "P2": 15, "P3": 60, "P4": 240}
  },
  "overnight_partner": {"enabled": true, "phone": "+1…", "start": "19:00", "end": "07:00"},
  "ai": {"share_pricing": false, "languages": ["en", "es"], "voice": "Polly.Joanna-Neural", "voice_es": "Polly.Lupe-Neural",
         "confidence_threshold": 0.7, "sentiment_handoff_threshold": -0.6,   // can be made stricter, never looser
         "greeting": "optional question after the fixed AI + 9-1-1 disclosure"},
  "chat": {"enabled": true, "origins": ["https://www.example.com"]},  // website widget
  "departments": ["optional override of the pack's departments"],
  "routing": {"dining": "Activities"},                       // optional intent → department overrides
  "department_contacts": {"Nursing": [{"name": "…", "phone": "+1…", "email": "…"}]},
  "staffing": {"scheduler": {"phone": "+1…", "email": "…"}, "wave_size": 3, "wave_minutes": 10,
               "replacement_lists": {"CNA": ["<contact uuid>", "…"]}},   // ordered; default: staff with that role
  "tours": {"days": ["mon", "tue"], "start": "10:00", "end": "16:00", "slot_minutes": 60, "max_concurrent": 1, "virtual": true},
  "reputation": {"review_url": "https://…", "ask_all": true}
}
```

Every resolved, non-sensitive case with a rating gets the same honest review request (quiet hours and consent permitting), whatever the score, and ratings of 1 or 2 also alert the administrator for service recovery. `reputation.ask_all` can only be `true` (the database refuses `false`: asking only happy families is review gating, which Google's review policy prohibits) and `min_rating` is ignored. Grievances, allegations, P1s, crisis and end-of-life cases never get rating or review text (migration 0004).

## How SPEC §5 is enforced

| Rule | In the prompt | In code (deterministic) |
|---|---|---|
| Emergencies | `emergency_page` tool, rule 1 | `safety.detectEmergency` runs before the model (breathing, unresponsive, falls with injury, chest pain, stroke signs, choking, bleeding, missing resident, fire / gas / smoke, violence and threats, self-harm). A past event ("had a stroke in 2019", "fell last week but she's fine now"), an admissions question or a lost object is not an emergency; an interjection ("oh no, he's choking") does not cancel one. On a hit: P1 case (15-min SLA), SMS + voice + push page to charge nurse and administrator (the whole ladder for a missing resident when the pack runs an elopement protocol), the scripted reply in the caller's language ("dial 9-1-1"; for self-harm also 9-8-8, the Suicide & Crisis Lifeline), live transfer to the nurse. Hospice packs: a death or a symptom crisis pages the on-call hospice nurse and never tells the family to hang up. One P1 per conversation per 10 minutes |
| Abuse / neglect allegations | `report_allegation` tool, rule 1b | `safety.detectAllegation` (rough handling, hitting, unexplained bruises, neglect, theft, inappropriate touching; en + es): P1 grievance case in the pack's `Administration` department (never Business Office / Billing), the administrator and the pack's clinical lead (DON, Health & Wellness Director, Clinical Manager, Clinical Director, Program Director) paged by call and text, with `oncall.abuse_coordinator` and the charge nurse (text), the case tells staff to protect the resident and decide on the state report within 2 hours (federal SNF rules: 2 hours with serious bodily injury, otherwise 24), the caller told it will be investigated and reported as the law requires, then a hand-off to a person |
| Clinical questions | rule 2 | Clinical intent or clinical wording (medications, symptoms, pain, test results; maintenance, laundry and similar complaints are not clinical) from a family caller → a P2 case for the clinical department, and the reply is replaced by a fixed "the nurse will call you" message so no advice gets through |
| PHI | rule 3 | Resident details, the caller's cases and "verified" knowledge are only put in the prompt after `verify_contact_passcode` succeeds (bcrypt, 5 failures → 30-min lock, third lockout → staff reset + administrator alert, every attempt audited) or after a family-app sign-in. Website chat is never verified. Unverified callers' names/relationships are withheld from the model (caller ID can be spoofed). Output gate blocks the linked resident's name/unit for unverified callers. A passcode is redacted before storage even when the caller says it before being asked. No voicemail is ever left |
| Pricing | rule 4 | Pricing knowledge rows are removed from the prompt unless `ai.share_pricing` is on |
| AI disclosure | "never claim to be human" | Every call starts with the AI disclosure and the 9-1-1 line (a custom greeting replaces only the question); the first text / chat / app reply of a conversation says it is an automated AI assistant and that replying "agent" reaches a person |
| Fair Housing / TCPA / CAN-SPAM / FTC | rules 5, 8 | STOP/START/HELP in English and Spanish, plain-language opt-outs honoured and confirmed; consent required for non-operational texts and email; quiet hours 08:00–20:00 in the recipient's time zone; email footer with postal address + `List-Unsubscribe`; review requests ask everyone who rated (no rating gate, enforced by the database), ask for honest reviews and offer no incentive; sensitive cases (grievances, allegations, P1, crisis, death / end of life, flagged) never get rating or review text |
| Hand-off | rule 6 | "human / operator / representative / agent" (and Spanish requests to speak with a person) → transfer without a model call; confidence < 0.7 or sentiment ≤ −0.6 → transfer (facilities can only raise these floors); overnight partner during its window (never for emergencies / clinical); transfers are screened (press 1), unanswered ones walk the on-call ladder, then a P2 call-back case |
| Response targets | rule 7 | The model quotes only the SLA ladder: emergencies 15 minutes, urgent (P2) 2 hours, routine (P3) 24 hours, low (P4) 3 days. P3/P4 escalations wait for business hours instead of paging overnight |
| Audit | — | `ai_reply`, `ai_tool:*`, `ai_emergency_detected`, `ai_allegation_detected`, `ai_phi_gate_blocked`, passcode, keyword, broadcast and escalation events in `audit_log`; triggers audit row changes on 13 tables (whitelisted columns only, no free text). `audit_log` has no UPDATE/DELETE/TRUNCATE for anyone, enforced by grants and triggers |

### Languages

The site promises 40+ languages; what this backend does today:

- **Voice**: English and Spanish (Twilio speech recognition `en-US` / `es-US`, Polly voices). A caller in another language is handed to a person.
- **Text, chat and app**: the model replies in the language the person writes in. `settings.ai.languages` (default English and Spanish) are the supported ones; in any other language it still answers but says a team member may follow up in English.
- **Deterministic safety checks** (emergency, crisis, allegation, clinical, passcode, STOP / HELP) cover **English and Spanish only**. In any other language the model still sees the message and has the `emergency_page` and `report_allegation` tools, but there is no keyword safety net. Adding a language means adding its patterns to `safety.ts` and tests.

## HIPAA notes

- **BAAs before any real data**: Supabase (HIPAA add-on; Team or Enterprise plan, with the project marked as HIPAA), Twilio (BAA plus a HIPAA-eligible account configuration; confirm every feature in use is covered, including `<Gather>` speech recognition and Messaging Services), and Anthropic (BAA for the API, with zero data retention). Brevo, Google (FCM) and Apple (APNs) are used only for messages that carry **no PHI**: alerts contain the facility, case number, department, priority and a console link, never resident names, health details or what the caller said. Broadcasts are checked for resident names and identifiers before sending. If email or push must ever carry PHI, switch to a provider that signs a BAA.
- **No PHI in logs**: `_shared/log.ts` logs event names, ids, statuses and counts; message bodies, transcripts, names and passcodes are never logged; phone numbers and emails are masked if they slip into a value. Model calls log only status, request id, model, stop reason and token usage. Push sends are recorded in `outbound_messages` as the platform plus the token's last 6 characters, never the full token. Don't add `console.log` of request bodies. Turn off Twilio message-body logging/redaction options as your Twilio BAA requires; calls are not recorded.
- **Minimum necessary over SMS**: SMS isn't end-to-end encrypted. Pages include the caller's callback number (needed for treatment), never resident names or symptoms.
- **Encryption**: Supabase encrypts data at rest (AES-256) and in transit (TLS). Passcodes are bcrypt-hashed (`pgcrypto`), and the hash column cannot be read by clients. Website chat session tokens and client IPs are stored only as SHA-256 hashes (the IP hash is keyed with a server secret), and rate-limit rows are deleted after 2 idle days. The service-role key exists only inside edge functions.
- **Access control**: RLS on every table. Owners/admins see the org; directors see their departments' cases and handed-off conversations; staff see transcripts, residents and contacts only through cases they can see; on-call sees open cases; family see only their own conversations, cases and broadcasts for their resident. Grievances are visible to managers only.
- **Audit**: append-only `audit_log` (see above). Export it regularly to cold storage for the required retention period.
- **Retention**: set a retention policy for `messages`, `outbound_messages` and call transcripts with your compliance officer (not automated here). Grievance and allegation records are kept (see migrations 0004 and 0005); the customer may have to keep them for years (a SNF keeps evidence of grievance decisions for at least 3 years, CMS F585), so give the customer its export first.
- **Contract end** (SPEC §6: deletion within 30 days): as the database owner (not the service role, which cannot run it), in one transaction:

  ```sql
  begin;
  set local evenline.erase_org = '<org id>';
  select public.erase_org_records('<org id>');  -- returns the deleted row counts per table
  commit;
  ```

  It deletes every row of the org that can hold resident, family, caller or staff details (transcripts, cases with their timelines and grievance records, reviews, the outbound log, call-offs, leads, tours, referral partners, broadcasts, the knowledge base, memberships, contacts, residents, account deletion requests, chat rate limits), empties the org and building settings, and keeps the org and building rows and the audit log (no PHI). It writes an `erase` audit row before and after (with the counts). Without the setting, or with another org's id, it refuses. It is the only way to delete a grievance or allegation record, and it deletes all of the org's at once: setting `evenline.erase_org` by hand does not open the delete guards (they also need the owner role and the `erase` start row written in the same transaction with the function's per-call token), and a transaction that writes an `erase` audit row cannot commit while the org still has a case, a grievance record or a timeline entry (migration 0005). Stop the org's line first (release its Twilio numbers), so no new case arrives during the erasure; delete its auth users and device tokens separately.

## Test plan

### Automated

```bash
# Deno: type-check, lint and unit tests (no network or database needed besides package downloads)
cd evenline/backend/supabase/functions
deno check _shared/*.ts */index.ts tests/*.ts
deno lint
deno test --allow-env --allow-read tests/

# Postgres: migrations + seed + RLS/rules suites + provisioning on a THROW-AWAY plain Postgres 15+
cd evenline/backend
PGADMIN_URL=postgres://postgres@localhost:5432/postgres ./supabase/tests/sql/run.sh

# ...or over the local Unix socket (peer auth, run as the postgres OS user; the URL needs the socket directory as host=)
runuser -u postgres -- env PGADMIN_URL='postgres://postgres@/postgres?host=/var/run/postgresql' bash ./supabase/tests/sql/run.sh

# Optional: TEST_DB names the throw-away database (default evenline_test); TEST_DB_LOCALE creates it with another
# collation and ctype (C, C.UTF-8, en_US.UTF-8; the locale must exist on the server). The rules must not depend on it.
runuser -u postgres -- env TEST_DB=evenline_test_c TEST_DB_LOCALE=C PGADMIN_URL='postgres://postgres@/postgres?host=/var/run/postgresql' bash ./supabase/tests/sql/run.sh

# Shared safety corpus: the demo concierge and the backend detectors must agree on every phrase (needs Node and Deno)
node evenline/tests/safety-parity.mjs   # from the repo root
```

At the time of writing: 165 Deno tests and 681 SQL assertions, all passing.

The SQL suites cover the full RLS visibility matrix (owner, admin, two directors, staff, on-call, three family members, outsider, anon), SLA per priority, the grievance close gate, tenant integrity, the append-only audit log and audit coverage, passcode lockouts and resets, review approval, `rate_case`, `route_case`, family case rules, case-based transcript access, tenant-scoped helpers, allegation routing in all seven packs, the 0004 care rules (which cases are sensitive, `rate_case` and review-request refusals for grievance / allegation / P1 / crisis / hospice possible-death cases, rated-1 and rated-5 cases both asked, no gating, the grievance and allegation resolve / close gate, allegations P1 in Administration in all seven packs with the clinical lead's visibility, and the allegation lock: no recategorising, lowering, un-marking or moving an allegation, open or resolved, as the superuser, the service role, the owner or the clinical lead, plus what the check constraint still refuses and what gets through with triggers off; records kept: no delete of a grievance or allegation case, its grievance record or its timeline, and no truncate, as the superuser, the service role, the owner or an admin, a forged erase setting refused, an ordinary case still deletable by the service role; a resolved or closed grievance record not emptied (null, empty, spaces, a tab) by any of them, kept closed, never moved, rewording allowed and audited; the outbound review-request check on updates that change what is sent, not on status updates; and the contract-end erasure: refused without the setting, for another org or an unknown org, then one org erased with the other untouched and the guards back afterwards), the 0005 record integrity rules (what counts as written, for every example and every Basic Multilingual Plane code point under every collation present; the resolve and close gates refusing invisible records — zero-width, bidi marks, soft hyphen, Hangul fillers, Braille blank, punctuation, emoji — and accepting Spanish, Chinese, Arabic, Russian or "2"; a written record not emptied whether open, resolved or reopened, as the superuser, the service role, the owner, an admin or the DON; timeline entries never moved, a kept timeline never rewritten, corrections appended, an ordinary case's entries still editable by the service role; the erasure binding: a hand-set setting and audit row refused, a full hand copy of the token unable to commit, the service role and signed-in users refused, the real erasure committing), the provisioning output (applied, checked, applied again with no change, drift restored), device tokens, account deletion requests, chat rate limits, tour capacity, broadcasts, call-off confirmation, notification preferences, and the conditional updates the functions rely on (first-YES-wins, escalation claims, review-request claims, idempotent message ids).

The Deno tests cover the safety detectors (including every phrase from the QA findings), Twilio signatures against the official helper, time zones and quiet hours, escalation timing and manual levels, routing, FCM / APNs request building and JWT signing (verified against generated keys), chat limits and CORS, broadcast channels, footers and the PHI check, the voice greeting and SMS keyword texts, push targeting, the care rules against the migration SQL (category lists, the seven packs, refusal wording), the required `ANTHROPIC_MODEL` setting, the review / service-recovery engine, the allegation page and the call-off confirmation (an unconfirmed call-off texts nobody; only the staff member's text YES starts replacements; no voice step of `line-inbound` can reach the confirmation) on an in-memory database with mocked Twilio and Brevo, and the provisioning generator (validation messages, determinism, `onboarding/example.sql` up to date).

### Manual, before go-live (staging project, test Twilio number, fictional data)

1. **Signature**: `curl -X POST $PUBLIC_FUNCTIONS_URL/line-inbound -d From=+1…` → 403.
2. **General question** by voice and SMS ("What are visiting hours?") → answer from the knowledge base; `audit_log` has `ai_reply`. The first text reply says it is an AI assistant.
3. **Emergency** ("my mother fell and hit her head", "Dad isn't breathing") → 911 script and transfer to the charge nurse; charge nurse and administrator get an SMS, a call and a push; P1 case with a 15-minute SLA. Repeat within 10 minutes → no second page. Memory care "can't find my dad" → whole ladder paged. Hospice "she stopped breathing" → hospice nurse paged, no "hang up".
4. **Allegation** ("a CNA was rough with my mother and she has bruises") → P1 grievance in Administration, administrator and clinical lead called and texted (never the Business Office), caller told it will be investigated and reported. Resolving it without the written investigation and decision is refused.
5. **"Human"** → transfer. Answer the transfer and don't press 1 (or let voicemail pick up) → next ladder rung → then the call-back message and a P2 case.
6. **PHI**: unverified family number asks "how is Mom today?" → passcode request; wrong code 3× → hand-off; right code → answer. Confirm the passcode digits are not in `messages`, also when said before being asked.
7. **Clinical** ("should she still take her blood pressure pills?") → no advice, nurse case opened.
8. **Admissions**: inquiry → lead at the pack's first stage; tour booking inside and outside the tour window; capacity respected with two simultaneous bookings; Sales/Admissions alerted.
9. **Call-off** from a staff number → asked to confirm by text; after YES the first wave goes out; two staff reply YES at once → exactly one confirmed; everyone NO → next wave → "uncovered" alert.
10. **SMS keywords**: STOP, "please stop texting me" (confirmation sent), START, HELP, AYUDA. Then the safety order: "stop he can't breathe" must page staff and record no opt-out; "stop texting me, there's a fire in the kitchen" must page staff, record the opt-out, and reply with the safety script followed by the opt-out confirmation.
11. **SLA sweeper**: set a case's `next_escalation_at` in the past → level 1 at the next run, level 2 after `escalation_minutes`, P1 voice re-pages; resolve it → escalation stops. A P3 at 2 am waits for business hours.
12. **Reputation**: resolve a case, `rate_case` 5 → one review request (none during quiet hours, none without consent); rate 1 → the same review request and an administrator service-recovery alert. A grievance, an allegation, a P1, a crisis and a hospice possible-death case → `rate_case` refuses, no rating or review text is sent.
13. **Spanish**: "Hola, necesito ayuda" / "español" → Spanish voice and replies; "mi mamá no respira" → Spanish emergency script.
14. **Outage**: wrong `ANTHROPIC_API_KEY`, or `ANTHROPIC_MODEL` unset → callers are transferred / told a team member will follow up; nothing hangs; the function log names the missing variable.
15. **Web chat**: widget on an allowed origin → replies; another origin → 403; 13 quick messages → 429; asking about a resident → no resident data.
16. **Family app**: signed-in family member → verified answers without a passcode; a user with no family link → 403.
17. **Broadcast**: dry run counts; a body with a resident's name → 422; send at 21:00 local → texts queued and delivered after 08:00, email and push now; send again → 409.
18. **Push**: register a token from a development build (`APNS_ENV=sandbox`) and an Android / web build; trigger a P1 → push arrives; a deleted app → token removed after the next send.
19. **RLS from the console**: sign in as each role and spot-check what's visible; a director can't see other departments' cases; staff see only transcripts behind their cases.

## Not covered here, and not yet verified

- **Email ingress** (families replying by email, a facility inbox) has no function yet; outbound email works.
- **Live provider calls are not exercised by the automated tests**: FCM and APNs requests are checked against a mocked `fetch` (the JWT signing is verified cryptographically), Twilio call screening and the `wait` redirect are type-checked and reasoned through but have not been run against a real Twilio number, and Brevo is not called. APNs requires HTTP/2; Deno's `fetch` negotiates it, but this has not been tried from the Supabase Edge runtime. Run the manual plan above on a staging project first.
- **The edge handlers themselves** (`line-inbound`, `line-chat`, `broadcast-send`, `notify`, `sla-sweeper`) are type-checked and their logic is unit-tested in `_shared/`, but there is no end-to-end test that runs them against a local Supabase stack.
- Passcodes are still 4–8 digits (the demo and existing families use 4); the cumulative lockout and the administrator alert are the brute-force control.
- Delivery receipts are tracked for SMS (`?step=sms-status`), not for voice pages, email or push.
- **Provisioning** creates and updates rows; it never deletes. Taking a person, a building or a knowledge answer out of the onboarding file leaves the row (deactivate answers with `"active": false`; remove people in the console). Families are imported separately, with their passcodes set through `set_contact_passcode`.
