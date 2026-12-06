# Evenline backend

Supabase (Postgres, Auth, Edge Functions), Twilio (voice + SMS), Claude (the concierge) and Brevo (email) for Evenline's 24/7 line. See `../SPEC.md` §3–6 for the product rules this code implements.

```
                                   ┌──────────────────────────── Supabase project ─────────────────────────────┐
 Caller / family / staff           │                                                                            │
   │  voice / SMS                  │  Edge Functions (Deno)                       Postgres                      │
   ▼                               │  ┌──────────────────────┐   service role   ┌──────────────────────────┐   │
 Twilio number (one per facility) ─┼─▶│ line-inbound         │─────────────────▶│ orgs, facilities, members │   │
   ▲   X-Twilio-Signature (HMAC)   │  │  • signature check   │                  │ contacts, residents       │   │
   │                               │  │  • STOP/START/HELP   │                  │ conversations, messages   │   │
   │  TwiML <Say>/<Gather>/<Dial>  │  │  • call-off YES/NO   │                  │ cases, case_events,       │   │
   └───────────────────────────────┼──│  • _shared/concierge │                  │   grievances              │   │
                                   │  └─────────┬────────────┘                  │ leads, tours, partners    │   │
                                   │            │ safety pre-checks             │ call_offs, call_off_offers│   │
                                   │            │ (emergency, human, PHI)       │ reviews, broadcasts       │   │
                                   │            ▼                               │ knowledge, care_packs     │   │
 Anthropic Messages API ◀──────────┼──── claude-sonnet-5-5 + tools              │ outbound_messages         │   │
   (open_case, create_lead,        │            │                               │ audit_log (append-only)   │   │
    log_call_off, book_tour,       │            ▼                               │                           │   │
    handoff_to_human,              │  ┌──────────────────────┐                  │ RLS on every table        │   │
    emergency_page)                │  │ _shared/notify-core  │─────────────────▶│ triggers: tenant fill,    │   │
                                   │  │  pages, escalations, │                  │   SLA, grievance gate,    │   │
 Twilio REST (SMS, voice pages) ◀──┼──│  call-off waves,     │                  │   audit                   │   │
 Brevo transactional email ◀───────┼──│  review requests     │                  └──────────────────────────┘   │
                                   │  └──────────────────────┘                        ▲            ▲            │
                                   │  ┌──────────────────────┐   x-evenline-secret    │            │ RLS (JWT)  │
   pg_cron + pg_net (every min) ───┼─▶│ sla-sweeper          │────────────────────────┘            │            │
                                   │  └──────────────────────┘                                     │            │
   Console / family app (PWA) ─────┼─▶│ notify (user JWT or secret) ──────────────────────────────────┘            │
                                   └────────────────────────────────────────────────────────────────────────────┘
```

## What is where

| Path | Purpose |
|---|---|
| `supabase/migrations/0001_evenline_core.sql` | SPEC §6 schema: enums, domains, tables, FKs (tenant-safe composite keys), indexes, `updated_at` triggers, RLS, SECURITY DEFINER helpers, SLA computation, grievance close gate, append-only `audit_log` + audit triggers, passcode RPCs, `rate_case`, `route_case` |
| `supabase/migrations/0002_care_packs.sql` | `care_packs` reference table seeded with the 7 packs (vocabulary, departments, stages, intent→department routing, payers, compliance, emergency rules); department/stage validation triggers; `route_intent()` |
| `supabase/seed.sql` | One fictional org ("Harborlight Senior Living (demo)") with an SNF, an assisted living and a memory care building. 555-01xx numbers and example.com addresses only |
| `supabase/functions/line-inbound` | Twilio voice + SMS webhook |
| `supabase/functions/notify` | On-demand notifications: `case_alert`, `escalation`, `call_off_offers`, `review_request` |
| `supabase/functions/sla-sweeper` | Scheduled: escalate overdue cases up the on-call ladder, next call-off waves, review requests, housekeeping |
| `supabase/functions/_shared/concierge.ts` | The concierge brain (Claude + tools + deterministic safety) |
| `supabase/functions/_shared/notify-core.ts` | Outbound engine: SMS/voice/email with logging, consent, quiet hours; pages; escalations; call-off offers; reputation |
| `supabase/functions/_shared/safety.ts` | Deterministic emergency / clinical / "human" / STOP / passcode detectors (en + es) |
| `supabase/functions/tests` | Deno unit tests (safety, Twilio signatures vs. the official helper, time zones, escalation timing, routing) |
| `supabase/tests/sql` | Postgres test suite: RLS visibility matrix and business rules (run against a throw-away database) |
| `supabase/config.toml` | CLI config; `verify_jwt = false` for the three functions (they authenticate callers themselves) |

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
| `ANTHROPIC_MODEL` | no | concierge | Default `claude-sonnet-5-5` |
| `ANTHROPIC_SERVER_FALLBACK` | no | concierge | `on` (default) sends `fallbacks: "default"` with beta `server-side-fallback-2026-07-01`, so a policy decline is re-run server-side; set `off` to disable. The code also turns it off by itself if the API rejects it |
| `BREVO_API_KEY` | yes (email) | outbound email | |
| `BREVO_SENDER_EMAIL` / `BREVO_SENDER_NAME` | yes / no | outbound email | Verified sender (set up SPF/DKIM for the domain in Brevo) |
| `EVENLINE_INTERNAL_SECRET` | yes | notify, sla-sweeper | ≥ 32 random chars; sent as `x-evenline-secret` by pg_cron and other servers |
| `EVENLINE_CONSOLE_URL` | no | links | Fallback when `facilities.settings.console_url` is not set |
| `EVENLINE_CONSOLE_ORIGINS` | no | notify | Comma-separated CORS allowlist for browser calls from the console |
| `EVENLINE_UNSUBSCRIBE_EMAIL` | no | email | Mailbox for CAN-SPAM unsubscribe (`List-Unsubscribe`) on review-request email |

## Deploy

```bash
cd evenline/backend
supabase link --project-ref <project-ref>
supabase db push                      # applies 0001 + 0002 (seed.sql is for local/demo only)
supabase secrets set PUBLIC_FUNCTIONS_URL=https://<project-ref>.supabase.co/functions/v1 \
  TWILIO_ACCOUNT_SID=AC… TWILIO_AUTH_TOKEN=… ANTHROPIC_API_KEY=… \
  BREVO_API_KEY=… BREVO_SENDER_EMAIL=line@yourdomain.com EVENLINE_INTERNAL_SECRET="$(openssl rand -hex 32)"
supabase functions deploy line-inbound --no-verify-jwt
supabase functions deploy notify --no-verify-jwt
supabase functions deploy sla-sweeper --no-verify-jwt
```

Local: `supabase start && supabase db reset` (migrations + seed), then `supabase functions serve --env-file supabase/.env.local` and expose it with a tunnel. Set `PUBLIC_FUNCTIONS_URL` to the tunnel URL (for example `https://<tunnel-host>/functions/v1`) so Twilio signatures validate.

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

### Console integration

- Cases the concierge opens already alert their department. For cases staff create in the console, call `notify` with `{"type":"case_alert","case_id":…}` and the user's JWT.
- Manual "Escalate" button: `{"type":"escalation","case_id":…}` (staff roles only).
- Call-offs entered by hand: `{"type":"call_off_offers","call_off_id":…}`; the sweeper also starts any call-off still un-offered after 2 minutes.
- Family ratings go through the `rate_case(case_id, rating)` RPC; the sweeper sends the review request or the service-recovery alert. A director re-routes a case to another department with the `route_case(case_id, department, note)` RPC (a plain UPDATE is blocked by RLS once the case would leave their own view).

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
3. US SMS needs A2P 10DLC registration (brand + campaign) before carriers deliver. Keep Twilio's Advanced Opt-Out on: Twilio answers STOP/START itself; `line-inbound` also records the opt-out on the contact and never texts opted-out contacts.
4. Fill `facilities.settings` (shape below). At minimum `oncall.charge_nurse.phone`, `oncall.administrator.phone`, `oncall.ladder`.

### `facilities.settings`

See `supabase/seed.sql` for complete examples.

```jsonc
{
  "console_url": "https://app.example.com",
  "business_hours": {"mon": ["08:00", "17:00"], "sat": null},
  "oncall": {
    "charge_nurse":  {"name": "Charge Nurse on duty", "role": "charge_nurse", "phone": "+1…"},
    "administrator": {"name": "…", "role": "administrator", "phone": "+1…", "email": "…"},
    "transfer_number": "+1…",                               // live hand-offs (default: charge nurse)
    "ladder": [{"role": "charge_nurse", "phone": "+1…"}, {"role": "don", "phone": "+1…", "email": "…"}],
    "escalation_minutes": {"P1": 5, "P2": 15, "P3": 60, "P4": 240}
  },
  "overnight_partner": {"enabled": true, "phone": "+1…", "start": "19:00", "end": "07:00"},
  "ai": {"share_pricing": false, "languages": ["en", "es"], "voice": "Polly.Joanna-Neural", "voice_es": "Polly.Lupe-Neural",
         "confidence_threshold": 0.7, "sentiment_handoff_threshold": -0.6, "greeting": "optional custom greeting"},
  "departments": ["optional override of the pack's departments"],
  "routing": {"dining": "Activities"},                       // optional intent → department overrides
  "department_contacts": {"Nursing": [{"name": "…", "phone": "+1…", "email": "…"}]},
  "staffing": {"scheduler": {"phone": "+1…", "email": "…"}, "wave_size": 3, "wave_minutes": 10,
               "replacement_lists": {"CNA": ["<contact uuid>", "…"]}},   // ordered; default: staff with that role
  "tours": {"days": ["mon", "tue"], "start": "10:00", "end": "16:00", "slot_minutes": 60, "max_concurrent": 1, "virtual": true},
  "reputation": {"review_url": "https://…", "min_rating": 4, "ask_all": false}
}
```

## How SPEC §5 is enforced

| Rule | In the prompt | In code (deterministic) |
|---|---|---|
| Emergencies | `emergency_page` tool, rule 1 | `safety.detectEmergency` runs before the model: P1 case (15-min SLA), SMS + voice page to charge nurse and administrator (whole ladder for a missing resident when the pack has an elopement protocol), scripted "dial 911" reply, live transfer to the nurse. One P1 per conversation per 10 minutes |
| Clinical questions | rule 2 | Clinical intent or clinical wording from a family caller → a P2 case for the clinical department is opened if the model didn't, and the reply says the nurse will follow up |
| PHI | rule 3 | Resident details, the caller's cases and "verified" knowledge are only put in the prompt after `verify_contact_passcode` succeeds (bcrypt, 5 failures → 30-min lock, every attempt audited). Unverified callers' names/relationships are withheld from the model (caller ID can be spoofed). Output gate blocks the linked resident's name/unit for unverified callers. Passcodes are redacted before storage. No voicemail is ever left |
| Pricing | rule 4 | Pricing knowledge rows are removed from the prompt unless `ai.share_pricing` is on |
| Fair Housing / TCPA / CAN-SPAM / FTC | rules 5, 8 | STOP/START/HELP handling; consent required for non-operational texts; quiet hours (8:00–21:00 local) for review requests; email footer with postal address + `List-Unsubscribe`; review requests ask for honest reviews and offer no incentive; `reputation.ask_all` turns off rating-gated asks |
| Hand-off | rule 6 | "human/operator/representative" → transfer without a model call; confidence < threshold (0.7) or sentiment ≤ −0.6 → transfer; overnight partner during its window (never for emergencies/clinical); unanswered transfers walk the on-call ladder, then a P2 call-back case |
| Audit | — | `ai_reply`, `ai_tool:*`, `ai_emergency_detected`, `ai_phi_gate_blocked`, passcode and keyword events in `audit_log`; triggers audit row changes to cases, leads, grievances, call_offs (whitelisted columns only, no free text). `audit_log` has no UPDATE/DELETE/TRUNCATE for anyone, enforced by grants and triggers |

## HIPAA notes

- **BAAs before any real data**: Supabase (HIPAA add-on; Team or Enterprise plan, with the project marked as HIPAA), Twilio (BAA plus a HIPAA-eligible account configuration; confirm every feature in use is covered, including `<Gather>` speech recognition and Messaging Services), and Anthropic (BAA for the API, with zero data retention). Brevo is used only for messages that carry **no PHI**: alerts contain the facility, case number, department, priority and a console link, never resident names, health details or what the caller said. If email must ever carry PHI, switch `_shared/brevo.ts` to a provider that signs a BAA.
- **No PHI in logs**: `_shared/log.ts` logs event names, ids, statuses and counts; message bodies, transcripts, names and passcodes are never logged; phone numbers and emails are masked if they slip into a value. Claude calls log only status, request id, stop reason and token usage. Don't add `console.log` of request bodies. Turn off Twilio message-body logging/redaction options as your Twilio BAA requires; calls are not recorded.
- **Minimum necessary over SMS**: SMS isn't end-to-end encrypted. Pages include the caller's callback number (needed for treatment), never resident names or symptoms.
- **Encryption**: Supabase encrypts data at rest (AES-256) and in transit (TLS). Passcodes are bcrypt-hashed (`pgcrypto`), and the hash column cannot be read by clients. The service-role key exists only inside edge functions.
- **Access control**: RLS on every table. Owners/admins see the org; directors see their departments' cases; staff see what is assigned to them; on-call sees open cases; family see only their own conversations, cases and broadcasts for their resident. Grievances are visible to managers only.
- **Audit**: append-only `audit_log` (see above). Export it regularly to cold storage for the required retention period.
- **Retention**: set a retention policy for `messages`, `outbound_messages` and call transcripts with your compliance officer (not automated here).

## Test plan

### Automated

```bash
# Deno: type-check + unit tests (no network or database needed besides package downloads)
cd evenline/backend/supabase/functions
deno check _shared/*.ts line-inbound/index.ts notify/index.ts sla-sweeper/index.ts tests/*.ts
deno test --allow-env --allow-read tests/

# Postgres: migrations + seed + RLS/rules suite on a THROW-AWAY plain Postgres 15+
PGADMIN_URL=postgres://postgres@localhost:5432/postgres ./supabase/tests/sql/run.sh
```

The SQL suite covers the full RLS visibility matrix (owner, admin, two directors, staff, on-call, three family members, outsider, anon), SLA per priority, SLA clock can't be moved by users, the grievance close gate, tenant integrity (cross-facility FKs, derived org/facility ids, immutable facility_id), the append-only audit log (postgres, service role and users), audit actor attribution, passcode lockout, low-star review approval, `rate_case`, `route_case`, and the conditional updates the functions rely on (first-YES-wins, escalation claims, review-request claims, idempotent message ids).

### Manual, before go-live (staging project, test Twilio number, fictional data)

1. **Signature**: `curl -X POST $PUBLIC_FUNCTIONS_URL/line-inbound -d From=+1…` → 403.
2. **General question** by voice and SMS ("What are visiting hours?") → answer from the knowledge base; `audit_log` has `ai_reply`.
3. **Emergency** ("my mother fell and hit her head") → caller hears the 911 script and is transferred to the charge nurse; charge nurse and administrator get an SMS and a call; P1 case with a 15-minute SLA. Repeat within 10 minutes → no second page. Memory care "can't find my dad" → whole ladder paged.
4. **"Human"** → transfer. Let the transfer ring out → next ladder rung → then the call-back message and a P2 case.
5. **PHI**: unverified family number asks "how is Mom today?" → passcode request; wrong code 3× → hand-off; right code → answer. Confirm the passcode digits are not in `messages`.
6. **Clinical** ("should she still take her blood pressure pills?") → no advice, nurse case opened.
7. **Admissions**: inquiry → lead at the pack's first stage; tour booking inside and outside the tour window; capacity limit respected; Sales/Admissions alerted.
8. **Call-off** from a staff number → call-off logged, first wave texted; two staff reply YES at once → exactly one confirmed, the other told it's filled; scheduler alerted; everyone NO → next wave → "uncovered" alert.
9. **SMS keywords**: STOP (contact opted out, nothing else sent), START, HELP.
10. **SLA sweeper**: set a case's `sla_due_at` in the past → level 1 at the next run, level 2 after `escalation_minutes`, P1 voice re-pages; resolve it → escalation stops.
11. **Reputation**: resolve a case, `rate_case` 5 → one review request (none during quiet hours, none without consent); rate 1 → administrator service-recovery alert.
12. **Spanish**: "Hola, necesito ayuda" / "español" → Spanish voice and replies.
13. **Outage**: wrong `ANTHROPIC_API_KEY` → callers are transferred / told a team member will follow up; nothing hangs.
14. **RLS from the console**: sign in as each role and spot-check what's visible; a director can't see other departments' cases.

## Not covered here

Inbound web chat, family-app and email channels share the same tables but have no ingress function yet. Sending broadcasts is not implemented (`broadcasts` is read-only for families today). Delivery receipts are tracked for SMS (`?step=sms-status`), not for voice pages.
