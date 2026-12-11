# Family Concierge backend

Supabase (Postgres, Auth, Edge Functions), Twilio (voice + SMS), the Anthropic Messages API (the concierge's language model), Brevo (email) and FCM / APNs (push) for Family Concierge's 24/7 line. See `../SPEC.md` §3–6 for the product rules this code implements.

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
| `supabase/migrations/0007_product_name.sql` | The product name in database messages: the no-rating refusal hint says Family Concierge (`tg_cases_care_rules()` and `rate_case()` redefined, nothing else changed) |
| `supabase/migrations/0008_severity_minor.sql` | Adds the internal value `P5` (severity 1, Minor) to `case_priority`, alone in its file so no transaction uses it too early |
| `supabase/migrations/0009_severity_and_clocks.sql` | Severity (`case_severity`, `severity_word`), the P5 SLA (`sla.minor_days`), the building's holidays, the records clocks (`add_excluded_hours`, `add_business_hours`, `records_clock`) filled on records cases by `tg_22_cases_clock`, `case_tasks` with the records callback task, checks on the new settings keys, new outbound purposes |
| `supabase/migrations/0010_ratings_1_to_10.sql` | Ratings 1-10 (old ratings x 2), `service_ratings`, `open_rating_ask`, `record_rating`, `rate_case` with "taken care of", `reopen_case` and follow-up cases, `rating_ask_allowed` (cool-down), a grievance asked once closed (`feedback_block_now`), `review_url()`, hand flags of `cases.sensitive` (an owner, admin or director with a written reason: `sensitive_note`, `sensitive_flagged_by`, `sensitive_flagged_at`, `visible_length()`), `never_asked_cases()` |
| `supabase/migrations/0011_tours_and_calendars.sql` | Tour hosts, weekly availability and exceptions, calendar connections (`oauth_connections`; tokens only encrypted in `oauth_secrets`), busy blocks, staff calendar feeds, `open_tour_slots`, `book_tour_slot` with hosts, `reschedule_tour`, `cancel_tour`, `tour_feed_events`; tours with no host are capped per building (`tours.max_concurrent`, 15-minute buffer); the contract-end erasure covers the new tables |
| `supabase/migrations/0012_reviews_inbox.sql` | Google review fields, reply moderation, report reasons and statuses (`mark_review_reported`, `set_review_report_status`, one appeal), approval for every Google reply |
| `supabase/seed.sql` | The fictional demo org used everywhere else (app, site, extension): "Northbrook Senior Living (demo)", plan portfolio, one building per care pack in Tennessee. Cedar Glen (SNF), The Laurel (ALF) and Juniper House (MC) carry the full fixtures; Willow Ridge (CCRC), Northbrook Home Care, Northbrook Hospice and Sunpath (adult day) are minimal. Every building names its clinical lead. Phone numbers only in the fictional block NXX-555-0100..0199 (area codes 615, 629, 901) and example.com addresses |
| `supabase/functions/line-inbound` | Twilio voice + SMS webhook |
| `supabase/functions/line-chat` | Website chat widget (anonymous) and family-app chat (signed in) |
| `supabase/functions/broadcast-send` | Send a family / staff broadcast by SMS, email and push, and record its stats |
| `supabase/functions/notify` | On-demand notifications: `case_alert`, `escalation`, `call_off_offers`, `rating_ask`, `review_request` (legacy name: service-recovery alerts for a case's ratings) |
| `supabase/functions/sla-sweeper` | Scheduled: escalations (severity 1 included), call-off waves, rating asks and service-recovery alerts, records "due soon" and callback reminders, day-before tour reminders, scheduled broadcasts and deferred texts, passcode notices, housekeeping |
| `supabase/functions/tour-feed`, `tour-ics` | Calendar files: a team member's subscription feed of tours (secret token) and the prospect's single-event `.ics` (signed link) |
| `supabase/functions/calendar-oauth`, `calendar-sync` | Connect a tour host's Google or Microsoft calendar (or the building's Google Business Profile); read hosts' busy times every 10 minutes |
| `supabase/functions/reviews-sync`, `reviews-reply` | Google Business Profile: bring reviews in hourly with drafted replies and alerts; post an approved reply |
| `supabase/functions/_shared/concierge.ts` | The concierge brain (model + tools + deterministic safety), shared by every channel |
| `supabase/functions/_shared/care-rules.ts` | The shared care rules in code (mirror of migration 0004): which cases never get rating or review text, allegation categories and department, who an allegation pages per pack |
| `supabase/functions/_shared/safety.ts` | Deterministic detectors (en + es): emergencies, self-harm and threats, hospice deaths and symptom crises, abuse/neglect allegations, clinical questions, "human" requests, STOP/HELP, volunteered passcodes, shift-offer replies; scripted replies |
| `supabase/functions/_shared/notify-core.ts` | Outbound engine: SMS / voice / email / push with logging, consent, recipient quiet hours; pages; escalations; call-off offers; reputation; security alerts |
| `supabase/functions/_shared/push.ts` | FCM HTTP v1 (android, web) and APNs token auth (ios) senders; pluggable registry |
| `supabase/functions/_shared/broadcast.ts` | Broadcast audience, per-channel compliance, PHI check, sending and stats |
| `supabase/functions/_shared/chat.ts`, `line-text.ts` | Chat limits and helpers; voice greeting (911 sentence first), the text-channel 911 notice and SMS keyword texts |
| `supabase/functions/_shared/severity.ts`, `minor.ts` | Severity table and labels (SPEC §3); which requests may stay severity 1 (Minor) |
| `supabase/functions/_shared/records.ts` | Records clocks: excluded hours, business hours, holidays, the rule per care type, the fixed records reply, date labels |
| `supabase/functions/_shared/ratings.ts` | Rating asks (a case ask is in the language of the conversation the request came from, `conversations.language`; the contact's stored language only without one), answers (1-10 and Yes/No in any order), acks, the review invitation and link, service-recovery alerts |
| `supabase/functions/_shared/tours.ts`, `tour-line.ts`, `ics.ts` | Open tour times and offers, tour texts and cancel / reschedule detection, the confirmation text with the signed `.ics` link, the live calendar check before booking, the ICS builder |
| `supabase/functions/_shared/oauth.ts`, `calendar.ts`, `gbp.ts`, `review-reply.ts` | OAuth consent, signed state and token encryption; Google / Microsoft free/busy; Business Profile reviews and replies; reply drafts and the reply safety check |
| `supabase/functions/_shared/reminders.ts` | Records "due soon", callback-task and day-before tour reminders |
| `supabase/functions/tests` | Deno unit tests (safety, Twilio signatures vs. the official helper, time zones, escalation timing, routing, push signing and requests, chat, broadcasts, disclosures, care rules against the migrations, the outbound engine end to end on an in-memory database, call-off confirmation by text only, required settings, the provisioning generator) |
| `supabase/tests/sql` | Postgres test suite: RLS visibility matrix and business rules for 0001–0012 (severity and records clocks, ratings, tours and calendars, reviews in files 60–63), and the provisioning output applied twice (run against a throw-away database) |
| `tools/provision.ts` | Onboarding JSON → checked, idempotent SQL (org, facilities, on-call, departments, knowledge base, staff, memberships). See `onboarding/README.md` |
| `onboarding/` | How to onboard a customer: the file format, a fictional `example.json` with its generated `example.sql`, and the 14-day go-live checklist |
| `supabase/config.toml` | CLI config; `verify_jwt = false` for every function (each authenticates its callers itself, see below) |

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
| `EVENLINE_CONSOLE_URL` | no | links, calendar-oauth | Fallback when `facilities.settings.console_url` is not set; after connecting a calendar or the Business Profile, the browser returns to `{this}/#/tours` or `#/reputation` |
| `TOUR_ICS_SECRET` | for tour confirmations | line-inbound, line-chat, tour-ics | ≥ 32 random chars. Signs the `.ics` link in the tour confirmation text (HMAC-SHA256, valid until 7 days after the tour). Without it no confirmation text is sent |
| `OAUTH_STATE_SECRET` | for calendar / Business Profile connections | calendar-oauth | ≥ 32 random chars. Signs the OAuth `state` (user, host, provider, 10-minute expiry) |
| `CALENDAR_TOKEN_KEY` | for calendar / Business Profile connections | calendar-oauth, calendar-sync, reviews-sync, reviews-reply, the live check before booking | 32 random bytes, base64 (`openssl rand -base64 32`). Encrypts refresh tokens (AES-GCM) before they reach the database; the database never sees the key. Changing it means every host reconnects |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | for Google Calendar or the Business Profile | calendar-oauth, calendar-sync, reviews-* | A Google Cloud OAuth client (web application) |
| `MS_CLIENT_ID` / `MS_CLIENT_SECRET` | for Microsoft 365 / Outlook.com | calendar-oauth, calendar-sync | A Microsoft Entra app registration (multitenant and personal accounts) |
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
supabase db push                      # applies 0001 … 0012 (seed.sql is for local/demo only)
supabase secrets set PUBLIC_FUNCTIONS_URL=https://<project-ref>.supabase.co/functions/v1 \
  TWILIO_ACCOUNT_SID=AC… TWILIO_AUTH_TOKEN=… ANTHROPIC_API_KEY=… ANTHROPIC_MODEL=… \
  BREVO_API_KEY=… BREVO_SENDER_EMAIL=line@yourdomain.com EVENLINE_INTERNAL_SECRET="$(openssl rand -hex 32)" \
  TOUR_ICS_SECRET="$(openssl rand -hex 32)" OAUTH_STATE_SECRET="$(openssl rand -hex 32)" \
  CALENDAR_TOKEN_KEY="$(openssl rand -base64 32)"   # plus GOOGLE_* / MS_* once the OAuth clients exist (below)
for f in line-inbound line-chat broadcast-send notify sla-sweeper tour-feed tour-ics calendar-oauth calendar-sync \
         reviews-sync reviews-reply; do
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

The calendar and review jobs use the same two vault secrets and the same header:

```sql
-- tour hosts' busy times, every 10 minutes
select cron.schedule('evenline-calendar-sync', '*/10 * * * *', $$
  select net.http_post(
    url     := (select decrypted_secret from vault.decrypted_secrets where name = 'evenline_functions_url') || '/calendar-sync',
    headers := jsonb_build_object(
                 'Content-Type', 'application/json',
                 'x-evenline-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'evenline_internal_secret')),
    body    := '{}'::jsonb,
    timeout_milliseconds := 55000);
$$);

-- Google reviews, hourly (any minute; 17 keeps it off the top of the hour)
select cron.schedule('evenline-reviews-sync', '17 * * * *', $$
  select net.http_post(
    url     := (select decrypted_secret from vault.decrypted_secrets where name = 'evenline_functions_url') || '/reviews-sync',
    headers := jsonb_build_object(
                 'Content-Type', 'application/json',
                 'x-evenline-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'evenline_internal_secret')),
    body    := '{}'::jsonb,
    timeout_milliseconds := 55000);
$$);
```

Scheduled work, all told: `sla-sweeper` every minute (escalations, call-off waves, rating asks for newly resolved cases and closed grievances, service-recovery alerts, records "due soon" 4 hours before the regulatory due time and the callback task at its due time, the day-before tour reminder, scheduled broadcasts, deferred texts, housekeeping); `calendar-sync` every 10 minutes; `reviews-sync` hourly.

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
- Ratings (1-10 and "taken care of") come back on the line as text replies to the ask, or from the family app through `rate_case(case_id, rating, taken_care_of)`. The sweeper sends the ask when a case is resolved (a grievance once it is closed) and the service-recovery alert for a score of 6 or less or a "No"; `rating_ask` asks for one case now. No review link is ever sent from here: the invitation is offered in the same reply that completes the rating, to everyone. A director re-routes a case with `route_case(case_id, department, note)`.

### `tour-feed` and `tour-ics` (calendar files)

- `GET {PUBLIC_FUNCTIONS_URL}/tour-feed/{token}.ics` (or `?token=`): a team member's subscription feed, created in the console (`calendar_feeds`: the token is shown once and only its sha256 is stored; "mine" = tours they host, "building" = every tour, for owners, admins and directors). `200 text/calendar`, `Cache-Control: private, max-age=300`; an unknown or revoked token gets the same `404` with no detail. Entries say `Tour: Pat D.` and the building, never phone numbers, health details or notes. Calendars refresh subscriptions on their own schedule (Outlook about every 3 hours, sometimes over 24), so the feed is for awareness only; open times always come from bookings plus free/busy.
- `GET {PUBLIC_FUNCTIONS_URL}/tour-ics?id={tour}&exp={unix}&sig={hmac}`: the prospect's single event (`METHOD:PUBLISH`, `Content-Disposition: attachment; filename="tour.ics"`), linked from the confirmation text. `403` for a bad or expired signature (expiry: 7 days after the tour).

### `calendar-oauth` and `calendar-sync` (tour hosts' calendars)

- `POST {PUBLIC_FUNCTIONS_URL}/calendar-oauth?action=start` with the member's JWT, body `{"provider": "google_calendar" | "microsoft_calendar" | "google_business", "host_id": "<tour host>" | "<facility id for google_business>", "account_kind"?: "work" | "personal"}`. The host themself or an owner, admin or director of the building; returns `{"url": …}`, the consent screen, with a signed state valid 10 minutes.
- `GET …/calendar-oauth?action=callback&code=…&state=…`: the provider sends the browser here. The code is exchanged, the refresh token is encrypted (AES-GCM, `CALENDAR_TOKEN_KEY`) into `oauth_secrets` and the connection is stored; then the browser goes back to the console (`EVENLINE_CONSOLE_URL`) or sees a short "Connected" page. Tokens and codes are never logged.
- `POST …/calendar-sync` with `x-evenline-secret` (every 10 minutes): for each calendar connection, refresh the access token and replace the stored busy times for now to now + `tours.horizon_days`. Only start and end are stored. A failure marks the connection `error` with a short reason (never token text) and keeps the last busy times.
- Right before the line books a tour, it reads the chosen host's calendar live; if the host is busy, the caller is offered other times; if the read fails or takes over 4 seconds, it books on the stored busy times (logged). The database re-checks the slot under a per-building lock either way.

### `reviews-sync` and `reviews-reply` (Google Business Profile)

- `POST …/reviews-sync` with `x-evenline-secret` (hourly): for each building with `reputation.google = {"account_id": …, "location_id": …}` and an active `google_business` connection, read reviews newest first until one older than the last sync; store them (stars 1-5, author, text, time, language, any posted reply); a new 1-3 star review gets a drafted reply waiting for approval and one administrator alert (SMS, email, push).
- `POST …/reviews-reply` with the JWT of an owner, admin or director, body `{"review_id": "…"}`: posts the approved reply (`PUT …/reviews/{id}/reply`). Refused with `403` for other roles, `409` unless the reply is approved (or the building has no Business Profile connection), `413` over 4096 bytes, and `422` with the list of problems when the reply could identify someone (names, relationships, care details, rooms, dates, other phone numbers or emails).
- Nothing deletes or hides a review. Reporting a review to Google is a link-out from the console (the API has no report method); the database records the reason and basis (`mark_review_reported`) and Google's decision (`set_review_report_status`, one appeal).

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

- **No rating, no review request for sensitive cases.** A grievance; an allegation of abuse, neglect, exploitation or mistreatment; any P1; a crisis or self-harm case (`crisis`, `behavioral_crisis`, `self_harm`, `suicide`, `suicide_risk`, `mental_health_crisis`); a death, possible death or end-of-life case (`death`, `death_notification`, `possible_death`, `end_of_life`, `symptom_crisis`, `bereavement`; the hospice "possible death at home" page is filed as `death_notification`); or a case a manager flagged by hand. `cases.sensitive` / `sensitive_reason` are set by the server and are sticky (a P1 lowered to P2 stays excluded; nobody can clear the flag). Since 0010 only an owner, administrator or director can flag a case by hand, and only with a written reason of at least 10 visible characters (`sensitive_note`; spaces and invisible padding such as zero-width, no-break, bidi, variation-selector, combining or tag characters do not count, `visible_length()`); on-call and staff are refused, and so is a manager with no reason. The reason, who flagged it (`sensitive_flagged_by`) and when (`sensitive_flagged_at`) are kept and cannot be rewritten or cleared; the timeline gets a staff-only note with the reason, and the audit log records the flag and who set it (not the free text). The service role must name an owner, administrator or director of the building as `sensitive_flagged_by`. When a signed-in user's change (category, severity 5, grievance or allegation mark) is what first makes a case sensitive for an automatic reason, `sensitive_flagged_by` / `sensitive_flagged_at` are stamped with them too and the staff timeline gets a note naming the change, so toggling a category cannot quietly exclude a family. The note, who and when are not readable by signed-in users at all (0010 grants `authenticated` select on every other column of `cases`; a later migration that adds a column to `cases` must grant it). Because of that column grant, a signed-in `select *` on `cases`, and an insert or update with `returning *` (PostgREST `Prefer: return=representation` with no `select=`, supabase-js `.select()` with no columns), fails with "permission denied for table cases" for every signed-in role: name the columns (the console, extension and functions all do; `tests/sql/61_ratings.sql` checks both). The service role is not affected. `never_asked_cases(facility, days)` (owners and admins for the whole building, directors for the cases they can see, and the service role) lists recently resolved cases kept out of the rating ask that were never asked (a case asked before it was flagged is left out; a case never asked for other reasons, such as no contact, is not listed), with the reason, who made it sensitive and, for a hand flag, why, so a pattern of flagging unhappy families shows up. Automatic reasons (P1, crisis, end of life, grievance, allegation) are unchanged and need no note. `rate_case` refuses these cases with a plain reason; a satisfaction score or a `review_requested_at` stamp cannot be written on them by anyone, the service role included; and an outbound `review_request` must name a resolved, rated, non-sensitive case or the insert fails (so does an update that changes what a logged row is or sends: purpose, the case it names, facility, channel, recipient, contact or text; delivery status updates are not re-checked). `reputationFollowUp` checks first and records `review_request_blocked` instead of trying.
- **No review gating.** Every family that rates any other resolved case gets the same review request, whatever the score: `settings.reputation.ask_all` cannot be `false` (check constraint) and `min_rating` is ignored. No `review_url`, no review requests. A rating of 1 or 2 also alerts the administrator for service recovery.
- **Grievance and allegation gate.** Resolving or closing a grievance or an allegation (by any path: a direct update, an RPC, the console) needs the grievance record's written investigation summary and decision. "Written" means `is_blank()` is false (the 0001 close gate uses the same test); 0005 defines it as at least one letter or digit, in any script, and 0006 leaves out modifier letters. The record can be reworded (the audit log records which fields changed) but, once written, its investigation and decision cannot be emptied (0004 checked this only while the case was resolved or closed; 0005 checks it whatever the status, so reopening a case does not make the record a draft again); while the case is closed, the record stays closed; a record never moves to another case.
- **Records are kept.** A grievance or allegation case, its grievance record (any grievance record) and its timeline (`case_events`) are never deleted (and, since 0005, the timeline is append-only and its entries never move to another case), and `cases`, `case_events` and `grievances` cannot be truncated: `BEFORE DELETE` / `BEFORE TRUNCATE` triggers refuse it for every role in normal operation, the service role, the database owner and a superuser included (signed-in users have no delete policy anyway). TRUNCATE is also revoked from `anon`, `authenticated` and the service role on all 24 Family Concierge tables (Supabase's default privileges grant it on new tables, so revoke it on any table you add). An ordinary case can still be deleted by the service role or the database owner (its timeline and review first); no app path does it. The one way to delete these records is the contract-end erasure (see Retention under HIPAA notes).
- **Allegations** are P1 grievances in every pack, routed to the pack's `Administration` department (added to all seven packs; a facility cannot route them elsewhere). **Once an allegation, always an allegation**: the trigger sets `cases.is_allegation` the first time a case has an allegation category and nobody can clear it. From then on, open or resolved, an update that changes the category to a non-allegation one, lowers the priority below P1, takes the case off the grievance log or moves it out of the allegation department is refused, alone or combined, by every role in normal operation (signed-in staff including the clinical lead, the service role, the database owner, a superuser). Moving between allegation categories (abuse → neglect) is allowed. **Where the database stops:** a session that turns triggers off (`session_replication_role = replica`, `ALTER TABLE … DISABLE TRIGGER`) or drops a constraint is outside what it can enforce. There, the check constraint `cases_allegation_sticky` (`is_allegation` must match the category; an allegation must be P1 and a grievance) still refuses clearing the flag, changing the category, lowering the priority or un-marking the grievance one at a time, but a check sees only the new row: one statement that clears the flag and recategorises together, a department move (checking it needs the pack) and deletes get through. `tests/sql/30_care_rules.sql` pins both sides of that line. A wrongly filed allegation is resolved with the investigation's written finding, never recategorised. Each pack names who is paged: the administrator (Administrator, Executive Director, Agency Director, Center Director) and the clinical lead (`settings.oncall.clinical_lead`, else a ladder rung with the pack's `clinical_lead_role`): Director of Nursing (SNF; Health Center DON in a CCRC), Health & Wellness Director (ALF, memory care), Clinical Manager (home care), Clinical Director (hospice), Program Director (adult day). The abuse coordinator, the Administration contacts and the charge nurse (text only) are paged too. Directors of the pack's clinical department also see the Administration department's cases, where allegations land. A family can report one from the app.
- **Provisioning keys**: `orgs.slug`, `facilities.slug` (unique per org) for `tools/provision.ts`.

## Migration 0005 in short: record integrity

Closes four ways round the 0004 record guards that a review found. Like 0004, these hold for every role in normal operation: signed-in staff, the clinical lead, the service role, the database owner and a superuser.

- **Timelines.** A `case_events` row never moves to another case (any case: `case_id` cannot change). The timeline of a grievance or an allegation is append-only: its entries are never updated (not the body, kind, detail, time, actor or family visibility; a correction is a new `note` entry) and, as in 0004, never deleted. Before this, an entry could be moved to an ordinary case and deleted there. The edge functions and the triggers only ever insert timeline entries; an ordinary case's entries can still be edited or deleted by the service role (no app path does it).
- **What counts as written.** `is_blank()` is true unless the text holds a Unicode letter of general category Lu, Ll, Lt or Lo, or a decimal digit (Nd), in any script, other than the Hangul and halfwidth fillers U+115F, U+1160, U+3164 and U+FFA0 (the Braille blank U+2800 is a symbol, so it never counts either). "Se investigó", "调查完成", "レビュー済み", "تم التحقيق", "Проверено" and "2" are written; spaces, zero-width characters (U+200B–U+200D), bidi marks (U+200E, U+200F, U+202A–U+202E, U+2066–U+2069), the soft hyphen, variation selectors, combining marks alone, modifier letters alone (Lm: the Arabic tatweel U+0640, the Japanese long vowel mark U+30FC and its halfwidth form U+FF70, U+02D0, U+02BC, the iteration mark U+3005), punctuation alone and emoji alone are not. Japanese text with "ー" still counts through its kana and kanji (Lo). The test is an explicit list of code-point ranges (Unicode 15.1), not `[[:alpha:]]`, because Postgres's character classes depend on the database's ctype (ASCII-only under `C`, and they count U+3164 as a letter under `C.UTF-8` and ICU). The SQL suite checks the same answer for every example and every Basic Multilingual Plane code point under every collation the database has, that all 397 modifier letters are blank, and the number of code points that count (49,095 in the BMP, 137,005 in all), and the whole suite passes with the database created as `C`, `C.UTF-8` or `en_US.UTF-8` (`TEST_DB_LOCALE`, below) and with the ICU provider (`en-US`). The demo console mirrors it: written = `/[\p{Lu}\p{Ll}\p{Lt}\p{Lo}\p{Nd}]/u` after removing `[\u115F\u1160\u3164\uFFA0\u2800]` and the letters and digits Unicode 16 and 17 added; the demo, Chromium and the database give the same answer for every code point.
- **Never emptied.** Once the investigation summary or the decision is written, an update that makes it blank is refused whatever the case's status: open, resolved, closed, or reopened (reopening and then emptying used to work). Rewording in any script is allowed and audited; a field never written can still be drafted blank.
- **Erasure bound to its function and to the whole org.** `erase_org_records()` now keeps a random per-call token in `evenline.erase_token` and in its `erase` start audit row, and the delete guards (`erasing_org()`) need it, besides the owner role, `evenline.erase_org` and the audit row of the same transaction. So setting `evenline.erase_org` and writing an `erase` audit row by hand opens nothing. The token is not a secret from the database owner or a superuser, who could copy it by hand too; for that case a deferred constraint trigger (`tg_erase_whole_org`) runs at commit for every `erase` audit row and refuses the commit while the org still has a case, a grievance record or a timeline entry. One record never goes on its own, and a forged `erase` row could only ever commit alongside the erasure of all of the org's case records, and stays in the append-only audit log. Turning triggers off or replacing these functions (DDL) is outside what the database can enforce, as in 0004.

## Migrations 0008–0012 in short: severity, records, ratings, tours, reviews

- **Severity.** Users see severity 5 (Emergency) to 1 (Minor); the database keeps P1–P5 (`case_severity(p) = 6 − n`). P5 is due after `sla.minor_days` (default 5). Family members can open a P5 request like any other.
- **Records clocks.** A case in a records category gets `regulatory_rule`, `regulatory_label`, `regulatory_due_at`, `copies_due_at` and `callback_due_at` from `records_clock(care type, created_at, settings, timezone)` (SPEC §13 has the rules and worked examples), `sla_due_at` = the earlier of the SLA and the regulatory due time, and a `records_callback` task. Signed-in users cannot change those fields. Non-SNF records requests route to Administration.
- **Ratings.** `satisfaction` is 1–10 (existing ratings doubled). `service_ratings` holds every ask and answer; `open_rating_ask` (service role) refuses sensitive cases and asks inside the cool-down; `record_rating` takes partial answers (only from the family contact the ask was sent to, or the service role; it fails closed, so anyone else, including a signed-in user with no role in that building, gets `rating not found`), reopens a resolved case on "No" (`reopen_case`: in progress, a fresh SLA, a service-recovery call task) or opens a follow-up case for a closed one or a session; `needs_alert` = score ≤ 6 or "No". A grievance can be rated once it is closed with a written decision. `review_url(settings)`: `review_url` first, else the Place ID link.
- **Tours and calendars.** `tour_hosts`, `tour_availability`, `tour_exceptions`; `open_tour_slots` (SPEC §15, facility time zone, at most 200 rows); `book_tour_slot(…, p_host)` raises `That time is no longer open` for a taken slot and keeps the old single-window behaviour for buildings with no hosts; a tour staff book by hand with no host counts against the building: at most `settings.tours.max_concurrent` (default 1) live tours with no host may overlap, end to end with no buffer, the same rule `book_tour_slot` and `reschedule_tour` use for a building without hosts, so staff can shorten, move or re-activate the line's back-to-back tours, else `The building already has a tour with no host at that time` (the service role is not checked); the per-building lock (`tours_lock`) refuses a REPEATABLE READ transaction with a serialization failure, since the count is only safe at READ COMMITTED; `reschedule_tour` keeps the calendar UID and raises the sequence; `cancel_tour`. `oauth_secrets` is not readable by `anon` or `authenticated`; `calendar_busy` has no title column; a feed belongs to one person.
- **Reviews.** Google reviews keep their 1–5 stars; reply moderation; report reasons and statuses with legal transitions only; every Google reply needs approval by an owner, admin or director before it can be posted; no delete policy.

## The console demo and the backend

The browser demo (`public/concierge/app/`) runs the same rules on sample data, and SPEC §17 describes its screens (text size, severity badges, the 911 notice, Today, Tours, Service ratings, Reviews). Where the two differ:
- **Picking an offered tour time.** The demo resolves "the first one", "option 2", "the last one", "el primero", "la segunda opción" and similar against the three times it just offered (`ordinalPick` in `concierge.js`), and reads "one" as 1 o'clock only when it reads as a time. On the line the model reads the offer in the conversation and calls `book_tour` with the date and time; `book_tour_slot()` re-checks it under the per-building lock.
- **Records requests.** Both compute the clock from the moment the request is received: the demo stores that instant as the case's received time, the database uses `created_at`.
- **Connections and posting.** Connecting a calendar, posting an approved review reply and recording a report to Google are toasts or demo-store records in the demo; here they are `calendar-oauth`, `reviews-reply` and `mark_review_reported()`.
- **The review invitation.** "Leave a Google review" opens nothing in the demo (a toast explains it); on the line the invitation carries the `review_url()` link, the same for every score.
- **Session-rating cool-down.** The demo applies `ratings.cooldown_hours` the way `open_rating_ask()` does.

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
3. US SMS needs A2P 10DLC registration (brand + campaign) before carriers deliver. Keep Twilio's Advanced Opt-Out on: Twilio answers the exact STOP keywords itself; `line-inbound` records every opt-out on the contact (including plain-language ones Twilio does not catch, which it confirms by text) and never texts opted-out contacts. Advanced Opt-Out also answers START, UNSTOP and YES itself, so set its replies (Messaging Service → Opt-Out Management) to the same words the line uses (SPEC §10):
   - Opt-in (START): `You're resubscribed to {building name} texts. If this is an emergency, call 911. Reply STOP to opt out or HELP for help.` (Spanish: `Volvió a suscribirse a los mensajes de {building name}. Si es una emergencia, llame al 911. Responda STOP para no recibir más mensajes o AYUDA para ayuda.`)
   - Help: `{building name} concierge line. Text your question anytime, or call {main number}. If this is an emergency, call 911. Reply STOP to opt out. Msg & data rates may apply.`
   - Opt-out (STOP): `{building name}: you're unsubscribed and won't get more texts from this number. Reply START to resubscribe. If this is an emergency, call 911.`
   Other opt-in words (INICIAR, "opt in") are answered by `line-inbound` with the same text.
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
    "escalation_minutes": {"P1": 5, "P2": 15, "P3": 60, "P4": 240, "P5": 1440}   // per internal value (severity 5..1)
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
  "tours": {"days": ["mon", "tue"], "start": "10:00", "end": "16:00", "slot_minutes": 60, "max_concurrent": 1, "virtual": true,
            "horizon_days": 14, "lead_minutes": 120},   // days/start/end/slot_minutes/max_concurrent only for buildings with no tour hosts
  "reputation": {"review_url": "https://…", "place_id": "ChIJ…", "place_id_set_at": "2026-12-01", "profile_url": "https://…",
                 "google": {"account_id": "…", "location_id": "…"}, "ask_all": true},
  "sla": {"minor_days": 5},
  "ratings": {"cooldown_hours": 24},
  "holidays": ["2026-12-25", "2027-01-01"],
  "records": {"access_hours": 72, "access_basis": "excluded", "copies_days": 5, "copies_basis": "calendar",
              "label": "State rule: …", "office_hours": {"days": [1, 2, 3, 4, 5], "start": "08:00", "end": "17:00"}},
  "compliance": {"certified_snf": true}
}
```

Everyone who completes a rating (1-10, and whether it was taken care of) is offered the same optional Google review link in the same reply, whatever the score; a score of 6 or less or a "No" also alerts the administrator for service recovery. `reputation.ask_all` can only be `true` (the database refuses `false`: asking only happy families is review gating, which Google's review policy prohibits) and `min_rating` is ignored. With no `review_url` and no valid `place_id`, nobody is invited. Allegations, severity 5 (P1), crisis and end-of-life cases, and cases a manager flagged sensitive by hand with a written reason, never get rating or review text, and a grievance only once it is closed (migrations 0004 and 0010).

### Facility settings added in round 7 (checked by the database)

| Key | Values | Default | What it does |
|---|---|---|---|
| `sla.minor_days` | integer 1–14 | 5 | Due time of a severity 1 (Minor) request |
| `oncall.escalation_minutes.P5` | minutes | 1440 | Ladder step for severity 1 |
| `ratings.cooldown_hours` | integer 0–168 | 24 | No session rating ask if this contact was asked anything in this window (case asks ignore it) |
| `holidays` | array of `YYYY-MM-DD` | US federal holidays (observed) 2026–2027 | Days that do not count on excluded-hours clocks (records, investigation deadlines) and days with no tours. Holidays are not defined by the federal rule; this list is the building's |
| `records.access_hours`, `records.copies_days` | 1–720 hours, 1–30 days | — | A state rule for ALF, MC and ADC buildings (ignored for SNF and certified CCRC: the federal clock applies) |
| `records.access_basis`, `records.copies_basis` | `excluded` or `calendar` | `excluded` | Whether weekends and holidays count |
| `records.label` | text | — | The rule's name as staff and families see it |
| `records.office_hours` | `{days: [1-7], start, end}` | Mon–Fri 08:00–17:00 | Records-office hours for the 4-hour callback |
| `compliance.certified_snf` | boolean | true | CCRC only: false when the health center is not a certified nursing facility (state rule instead of 42 CFR 483.10(g)(2)) |
| `tours.horizon_days` | integer 1–60 | 14 | How far ahead tour times are offered |
| `tours.lead_minutes` | integer 0–2880 | 120 | Earliest tour start from now |
| `tours.slot_minutes`, `tours.max_concurrent` | integer 15–240, integer 1–50 | 60, 1 | Buildings with no tour hosts only: tour length, and how many tours with no host may overlap. Like every `tours.*` number here, a value that is not a plain whole number (`"two"`, `"60"`, `1.5`) or is out of range is refused (`facilities_settings_r7_check`). Migration 0009 rewrites a value stored before the check the way bookings read it (a whole number or digit string clamped into range, anything else removed so the default applies), and `book_tour_slot` still reads the length through `tours_setting_int()` clamped to 15–240, so no stored value can stop bookings |
| `reputation.place_id`, `place_id_set_at` | text, date | — | Fallback review link when there is no `review_url`; the console warns after 12 months |
| `reputation.profile_url` | https URL | — | The building's Business Profile, linked from the Report dialog |
| `reputation.google` | `{account_id, location_id}` | — | Which Business Profile location `reviews-sync` reads |

## Connecting calendars and the Google Business Profile

Every connection is started by a signed-in person through `calendar-oauth?action=start` (the host themself, or an owner, admin or director of the building; the Business Profile by an owner, admin or director). The consent screen asks only for what is listed here; nothing is read but busy times (calendars) or reviews (Business Profile). Redirect URI for all three: `{PUBLIC_FUNCTIONS_URL}/calendar-oauth?action=callback`.

**Google Calendar**
1. Google Cloud console → a project for Family Concierge → APIs & Services → enable the **Google Calendar API**.
2. OAuth consent screen: External (or Internal for a single Workspace), app name and support email, scope `https://www.googleapis.com/auth/calendar.freebusy` only. Add test users while the app is in testing; publishing may need Google's verification for this scope.
3. Credentials → OAuth client ID → Web application → authorized redirect URI as above. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
4. In the console, the host connects; the consent asks for offline access, so the refresh token keeps working until the host revokes it (then the connection turns to `error` with "reconnect the calendar").

**Microsoft 365 and Outlook.com**
1. Microsoft Entra admin center → App registrations → New registration → "Accounts in any organizational directory and personal Microsoft accounts"; Web redirect URI as above.
2. API permissions → Microsoft Graph → Delegated → `Calendars.ReadBasic` and `offline_access` (no other permission). A work tenant may require admin consent.
3. Certificates & secrets → new client secret. Set `MS_CLIENT_ID` and `MS_CLIENT_SECRET`.
4. Work and school accounts are read with `getSchedule` (busy, out of office and tentative count as busy). Personal Outlook.com accounts do not support `getSchedule`, so they are read with `calendarView` (`showAs`), and so is any account whose `getSchedule` answers 4xx; the connection then remembers it is personal.

**Google Business Profile (reviews)**
1. In the same Google Cloud project enable the **My Business Account Management API**, **My Business Business Information API** and the **Google My Business API** (reviews), and request Business Profile API access (Google's application form). Access needs a Business Profile that has been verified and active for 60+ days and an approved project; until approval the APIs show a quota of 0 requests per minute, which means "not approved yet", not a bug.
2. Add the scope `https://www.googleapis.com/auth/business.manage` to the OAuth consent screen.
3. An owner, admin or director connects Google from the Reviews page with an account that manages the location, then fills `reputation.google` with the account and location ids.
4. `reviews-sync` then runs hourly. Replies are posted only from the console after approval; reporting a review is done on Google's side (the API has no report method).

## How SPEC §5 is enforced

| Rule | In the prompt | In code (deterministic) |
|---|---|---|
| Emergencies | `emergency_page` tool, rule 1 | `safety.detectEmergency` runs before the model (breathing, unresponsive, falls with injury, chest pain, stroke signs, choking, bleeding, missing resident, fire / gas / smoke, violence and threats, self-harm). A past event ("had a stroke in 2019", "fell last week but she's fine now"), an admissions question or a lost object is not an emergency; an interjection ("oh no, he's choking") does not cancel one. On a hit: P1 case (15-min SLA), SMS + voice + push page to charge nurse and administrator (the whole ladder for a missing resident when the pack runs an elopement protocol), the scripted reply in the caller's language ("dial 9-1-1"; for self-harm also 9-8-8, the Suicide & Crisis Lifeline), live transfer to the nurse. Hospice packs: a death or a symptom crisis pages the on-call hospice nurse and never tells the family to hang up. One P1 per conversation per 10 minutes |
| Abuse / neglect allegations | `report_allegation` tool, rule 1b | `safety.detectAllegation` (rough handling, hitting, unexplained bruises, neglect, theft, inappropriate touching; en + es): P1 grievance case in the pack's `Administration` department (never Business Office / Billing), the administrator and the pack's clinical lead (DON, Health & Wellness Director, Clinical Manager, Clinical Director, Program Director) paged by call and text, with `oncall.abuse_coordinator` and the charge nurse (text), the staff text gives the reporting clock for the care type (SPEC §14: SNF and certified CCRC 2 hours when the allegation involves abuse or there is serious bodily injury, otherwise 24 hours for neglect, exploitation or mistreatment, investigation results within 5 working days, Section 1150B to law enforcement; hospice, home care and state rules for the others), the caller told it will be investigated and reported as the law requires, then a hand-off to a person |
| Clinical questions | rule 2 | Clinical intent or clinical wording (medications, symptoms, pain, test results; maintenance, laundry and similar complaints are not clinical) from a family caller → a P2 case for the clinical department, and the reply is replaced by a fixed "the nurse will call you" message so no advice gets through |
| PHI | rule 3 | Resident details, the caller's cases and "verified" knowledge are only put in the prompt after `verify_contact_passcode` succeeds (bcrypt, 5 failures → 30-min lock, third lockout → staff reset + administrator alert, every attempt audited) or after a family-app sign-in. Website chat is never verified. Unverified callers' names/relationships are withheld from the model (caller ID can be spoofed). Output gate blocks the linked resident's name/unit for unverified callers. A passcode is redacted before storage even when the caller says it before being asked. No voicemail is ever left |
| Pricing | rule 4 | Pricing knowledge rows are removed from the prompt unless `ai.share_pricing` is on |
| AI disclosure and 911 | "never claim to be human" | Every call starts with "If this is an emergency, hang up and call 9-1-1." (hospice: the hospice-nurse sentence second), then the AI disclosure (a custom greeting replaces only the question); the first text / chat / app reply of a conversation starts with "If this is an emergency, call 911." and ends saying it is an automated AI assistant and that replying "agent" reaches a person (not added to a severity 5 safety reply, which gives its own instruction). START, HELP and STOP texts carry the 911 sentence |
| Fair Housing / TCPA / CAN-SPAM / FTC | rules 5, 8 | STOP/START/HELP in English and Spanish, plain-language opt-outs honoured and confirmed; consent required for non-operational texts and email; quiet hours 08:00–20:00 in the recipient's time zone; email footer with postal address + `List-Unsubscribe`; review requests ask everyone who rated (no rating gate, enforced by the database), ask for honest reviews and offer no incentive; sensitive cases (grievances, allegations, P1, crisis, death / end of life, flagged) never get rating or review text |
| Hand-off | rule 6 | "human / operator / representative / agent" (and Spanish requests to speak with a person) → transfer without a model call; confidence < 0.7 or sentiment ≤ −0.6 → transfer (facilities can only raise these floors); overnight partner during its window (never for emergencies / clinical); transfers are screened (press 1), unanswered ones walk the on-call ladder, then a P2 call-back case |
| Response targets | rule 7 | The model quotes only the severity ladder: emergency 15 minutes, urgent 2 hours, routine 24 hours, low 3 days, minor "as soon as they can, within {n} days". Severity 3 and below wait for business hours instead of paging overnight; severity 1 never texts or calls. The server keeps a model's severity 1 only for the comfort items on the minor list, said as a pure fix where a person is named only as owner, asker or beneficiary (otherwise severity 3, as live), and a records request always gets the fixed reply and the regulatory clock |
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

At the time of writing: 276 Deno tests and 955 SQL assertions, all passing.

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
12. **Ratings**: resolve a case → one rating ask (none during quiet hours, none without consent). Reply "9" → "Was it taken care of?"; "yes" → the ack and the review invitation. Another case: "3 no" → the case reopens, a service-recovery call task, one administrator alert, and the same invitation as for the 9. An open grievance, an allegation, a P1, a crisis and a hospice possible-death case → no ask; the grievance once closed → asked. "thanks" at the end of a chat with no request → the session ask, not again within 24 hours.
13. **Spanish**: "Hola, necesito ayuda" / "español" → Spanish voice and replies; "mi mamá no respira" → Spanish emergency script.
14. **Outage**: wrong `ANTHROPIC_API_KEY`, or `ANTHROPIC_MODEL` unset → callers are transferred / told a team member will follow up; nothing hangs; the function log names the missing variable.
15. **Web chat**: widget on an allowed origin → replies; another origin → 403; 13 quick messages → 429; asking about a resident → no resident data.
16. **Family app**: signed-in family member → verified answers without a passcode; a user with no family link → 403.
17. **Broadcast**: dry run counts; a body with a resident's name → 422; send at 21:00 local → texts queued and delivered after 08:00, email and push now; send again → 409.
18. **Push**: register a token from a development build (`APNS_ENV=sandbox`) and an Android / web build; trigger a P1 → push arrives; a deleted app → token removed after the next send.
19. **RLS from the console**: sign in as each role and spot-check what's visible; a director can't see other departments' cases; staff see only transcripts behind their cases.
20. **911 notice**: a new SMS thread ("what time is lunch?") → the reply starts with "If this is an emergency, call 911."; the next reply does not; a call starts with "If this is an emergency, hang up and call 9-1-1."; a hospice number adds the hospice-nurse sentence. START, HELP and STOP replies (Twilio's and ours) carry the sentence.
21. **Severity 1 and records**: "the TV remote won't respond" → a severity 1 request with the battery tip, push and email only. "Can I get a copy of her medical records?" on an SNF number on a Friday at 15:00 → due Monday 15:00, callback task due Monday 10:00, the reply says staff will verify and names the clock.
22. **Tours**: two hosts with weekly hours; a prospect asks to visit → three spread-out times; pick one → booked with the host, a confirmation text with a working `.ics` link; "can we reschedule?" → new times, the same calendar event moves; "CANCEL TOUR" → cancelled (a bare "CANCEL" opts out and alerts sales). Put a meeting on the host's Google or Outlook calendar → that time disappears after the next sync, and booking it in the meantime is refused by the live check. Subscribe to a staff feed in Google Calendar and Outlook.
23. **Reviews**: with Business Profile access approved, a new 2-star review → a draft waiting for approval and one administrator alert; a draft mentioning "your mother" cannot be approved; an approved reply posts and shows on Google.

## Not covered here, and not yet verified

- **Email ingress** (families replying by email, a facility inbox) has no function yet; outbound email works.
- **Live provider calls are not exercised by the automated tests**: FCM and APNs requests are checked against a mocked `fetch` (the JWT signing is verified cryptographically), Twilio call screening and the `wait` redirect are type-checked and reasoned through but have not been run against a real Twilio number, and Brevo is not called. APNs requires HTTP/2; Deno's `fetch` negotiates it, but this has not been tried from the Supabase Edge runtime. Run the manual plan above on a staging project first.
- **Google Calendar, Microsoft Graph and the Business Profile API** are tested against recorded responses only (URLs, methods, headers and bodies are asserted; pagination, token refresh and error paths included). Business Profile API access needs Google's approval before any live test.
- **The spoken rating ask at the end of a call** is not wired yet (the prompts are written in `_shared/ratings.ts`): a request opened by phone is still asked when it is resolved (by text with consent, else email or the family app), but a call that opened no request gets no rating ask.
- **The edge handlers themselves** (`line-inbound`, `line-chat`, `broadcast-send`, `notify`, `sla-sweeper`) are type-checked and their logic is unit-tested in `_shared/`, but there is no end-to-end test that runs them against a local Supabase stack.
- Passcodes are still 4–8 digits (the demo and existing families use 4); the cumulative lockout and the administrator alert are the brute-force control.
- Delivery receipts are tracked for SMS (`?step=sms-status`), not for voice pages, email or push.
- **Provisioning** creates and updates rows; it never deletes. Taking a person, a building or a knowledge answer out of the onboarding file leaves the row (deactivate answers with `"active": false`; remove people in the console). Families are imported separately, with their passcodes set through `set_contact_passcode`.
