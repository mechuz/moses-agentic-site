# Evenline — Product Spec (v1)

> **Evenline. The line that never sleeps.**
> One number for every resident, family, referral and staff call — answered in seconds, 24/7, by an AI concierge with a human always one step away. Every conversation becomes a routed case, a lead, a grievance record or a filled shift, on one platform built for every kind of senior care.

Working name; trademark search pending, so every Evenline page keeps `<meta name="robots" content="noindex, nofollow">` until it clears. Sold by Moses Agentic. Growth and Portfolio plans include Healthcare SurveyPass.

Status words used below: **built** = in this repo and tested; **demo only** = in the browser demo, no backend yet; **planned** = roadmap, not built. Public pages must not present anything planned or demo-only as live.

---

## 1. Why it wins (vs. typical answering services)

| Them | Evenline |
|---|---|
| Never says who answers | AI answers in < 5 s (design target), in English or Spanish; written hand-off rules; clinical always to the nurse on duty |
| Residents & families only | Plus admissions inquiries, hospital referrals, staff call-offs, vendors |
| Nursing homes only | 7 care-type packs: SNF, ALF, Memory Care, CCRC, Home Care, Hospice, Adult Day |
| "Data" = complaint counts | Cases with SLA clocks, grievance log in surveyor format, SurveyPass readiness |
| No CRM | Full admissions pipeline, referral-partner ROI, tour booking, speed-to-lead |
| No reputation | Every family with a rated, resolved case can be asked for an honest review (no gating); low ratings also alert the administrator for same-day service recovery |
| Single building portal | Owner portfolio roll-up across every building and care type |
| HIPAA badge only | BAA, encryption, audit log, role-based access, PHI-safe AI rules, published security page |
| No pricing | Published pricing |

## 2. Surfaces

| Surface | Who | Path | Status |
|---|---|---|---|
| Marketing site | Buyers (owners, operators, administrators) | `public/evenline/` | built |
| Privacy Policy and SMS terms | Everyone; store listings link here | `public/evenline/privacy.html` | built |
| Support and account deletion | Families, staff, administrators; store listings link here | `public/evenline/support.html` (`#delete-account`) | built |
| Platform console (PWA) | Administrator, department heads, admissions, on-call staff, owners | `public/evenline/app/` | built (demo data in the browser) |
| Family app (in the PWA, `#/family`) | Residents' families, residents | `public/evenline/app/#/family` | built (demo data in the browser) |
| iOS + Android apps | Staff + family; Capacitor 6 shell around the PWA, push via FCM/APNs | `evenline/mobile/` | built, demo mode until an account is connected; not yet published |
| Chrome extension | Admissions & front-desk staff working in the browser (hospital portals, email, EHR) | `evenline/chrome-extension/` | built (MV3, Chrome 116+), demo mode until an account is connected; not yet published |
| Backend | Supabase (Postgres + Auth + Edge Functions), Twilio (voice/SMS), Claude (concierge AI), Brevo (email), FCM/APNs (push) | `evenline/backend/` | built |

Store URLs (App Store, Google Play, Chrome Web Store): privacy `https://mosesagentic.com/evenline/privacy.html`, support and account deletion `https://mosesagentic.com/evenline/support.html#delete-account`, contact `welcome@mosesagentic.com`.

The demo runs entirely in the browser (localStorage demo backend, fictional data). No real resident data ever goes in the repo.

## 3. Modules

1. **The Line** — unified inbox of every voice call, SMS, website chat and family-app message. AI transcript (calls are never recorded), summary, intent, sentiment, language. When a person is needed, calls transfer live (screened dial: the person answering presses 1) and chats hand over in the thread (team replies reach the website widget and the family app). Ingress: `line-inbound` (Twilio voice + SMS) and `line-chat` (website widget, anonymous; family app, signed in). **Planned:** email ingress; staff replying by SMS from the console.
2. **Cases** — every request/concern routed to a department with an owner and an SLA clock. Statuses: New → Assigned → In progress → Resolved → Closed. "Mark as grievance" moves it into the grievance log. SLA and escalation:

   | Priority | Meaning | SLA (`sla_interval`) | Ladder step default (`settings.oncall.escalation_minutes`) | Escalation |
   |---|---|---|---|---|
   | P1 | Emergency | 15 min | 5 min | Charge nurse and administrator paged at once; keeps re-paging the top rung until someone acts |
   | P2 | Urgent | 2 h | 15 min | Climbs the on-call ladder at any hour; re-pages the top rung |
   | P3 | Routine | 24 h | 60 min | Climbs the ladder during business hours only |
   | P4 | Low | 72 h | 240 min | Climbs the ladder during business hours only |

   Escalation starts at `sla_due_at`; one rung per step; `escalation_minutes` is configurable per facility. Business hours default to 08:00–20:00 local when not set. **Demo only:** "Resolve & notify family" (the backend has no case-resolved family notification yet; families follow their case in the family app).
3. **Admissions** — pipeline per care type, lead detail with every touch, tour booking, referral partners with ROI, speed-to-lead (median first response), waitlist.
4. **Census** — occupancy by level of care / unit type, bed board, move-ins/move-outs, projected census from pipeline.
5. **Staffing** — staff call-off line: the AI takes the call-off and logs it; the caller confirms it by text before any offer goes out (website chat refuses call-offs); replacements are texted in waves in list order, first YES wins; the scheduler is told when it is covered, or when nobody confirmed.
6. **Families** — family directory; broadcasts (events, menus, closures, weather) by SMS, email and push to contacts who opted in, with consent checks, STOP, quiet hours 08:00–20:00 in the recipient's time zone (urgent notices may text during quiet hours) and a PHI check before sending (`broadcast-send`); care-conference requests become cases for the right team. **Planned:** care-conference scheduling, post-move-in check-ins.
7. **Reputation** — after a resolved case gets a satisfaction rating, a review request goes to every family by default (`settings.reputation.ask_all` defaults to true; FTC and Google rules: no gating, no incentives). Low ratings also alert the administrator for service recovery. **Planned:** review ingestion (Google, Yelp, Caring.com) and AI-drafted replies, which need a Google Business Profile integration; low-star replies will need human approval.
8. **Compliance** — grievance log (complainant, date, issue, investigation, findings, written decision, date closed — meets CMS F585 for SNF, state rules for ALF), SurveyPass readiness score. **Demo only:** incident log (no backend table yet; `incidents` is planned).
9. **Portfolio** — owner roll-up across buildings: census %, open cases, SLA %, inquiries, move-ins, rating, readiness.
10. **Settings** — care type, departments & routing, on-call ladder and escalation minutes, business hours, AI knowledge base (rates, menus, visiting hours, FAQs), languages (English, Spanish), overnight partner, users & roles, notification preferences, account deletion requests. **Planned:** integrations (PointClickCare, MatrixCare, Yardi, WellSky, ALIS; none live — the console must not show them as connected).

## 4. Care-type packs

Each pack sets: vocabulary (resident / patient / client / participant), departments, intents → department routing, admissions stages, levels of care, payers, compliance pack, emergency rules. Stored in `care_packs` (migration 0002), mirrored in the demo's `data.js`.

| Pack | Term | Departments | Admissions stages | Compliance |
|---|---|---|---|---|
| `snf` Skilled Nursing | Resident | Nursing, Rehab, Social Services, Admissions, Dietary, Housekeeping, Maintenance, Business Office, Activities, Medical Records | Referral → Clinical review → Insurance verified → Bed offered → Accepted → Admitted | CMS F-tags (F585 grievances), state DOH |
| `alf` Assisted Living | Resident | Wellness, Life Enrichment, Dining, Housekeeping, Maintenance, Business Office, Sales | Inquiry → Contacted → Tour scheduled → Toured → Assessment → Deposit → Moved in | State ALF rules |
| `mc` Memory Care | Resident | Wellness, Memory Care Program, Dining, Housekeeping, Maintenance, Business Office, Sales | as ALF | State rules + elopement protocol |
| `ccrc` CCRC / Life Plan | Resident | Independent Living, Assisted Living, Memory Care, Health Center, Dining, Maintenance, Business Office, Sales | Inquiry → Discovery visit → Priority list → Deposit → Contract signed → Moved in | Multi-level |
| `home` Home Care | Client | Scheduling, Care Management, Intake, Billing, HR | Inquiry → Assessment booked → Assessed → Care plan signed → Service started | State home care, EVV |
| `hospice` Hospice | Patient | Intake, Clinical (RN case manager), Social Work, Spiritual Care, Bereavement, Billing | Referral → Eligibility → Consent → Admitted | CMS hospice CoPs |
| `adc` Adult Day | Participant | Program, Nursing, Transportation, Enrollment, Billing | Inquiry → Visit → Assessment → Enrolled | State ADC |

## 5. AI concierge rules (non-negotiable)

- **AI disclosure**: every call and chat starts by saying it is an AI assistant for the community; calls also give the 911 line.
- **Emergencies** (chest pain, fall with injury, can't breathe, unresponsive, fire, missing resident): tell the caller to hang up and dial 911 if life-threatening, page the on-duty charge nurse and administrator immediately, open a P1 case. Memory care "missing resident" triggers the elopement protocol.
- **Clinical questions** never get medical advice; they go to the nurse on duty.
- **PHI**: resident information only for verified contacts (passcode on file by phone/SMS; the sign-in itself in the family app). Never to an unverified caller. **Website chat is never verified**: general information only, never resident data or "verified" knowledge, and every session is rate limited (per session, per IP, per facility).
- **No call recording.** Twilio speech recognition only; Evenline keeps a text transcript. `messages.audio_url` is reserved and unused.
- **No voicemail, ever.** Evenline never leaves a voicemail, for anyone. An unanswered transfer walks the rest of the on-call ladder, then opens a call-back case.
- **No PHI in email or push** (or in staff alert texts): alerts carry the building, case number, department and priority with a link to the console; never resident names, health details or what the caller said. Family broadcasts are checked for resident names and identifiers before they go out. Push and email providers (FCM, APNs, Brevo) have no BAA and must never receive PHI.
- **Pricing**: shares published rates only if the building turned that on.
- **Outbound**: Fair Housing, TCPA (consent, STOP/START/HELP in plain words too, quiet hours 08:00–20:00 recipient-local, A2P 10DLC), CAN-SPAM (unsubscribe) and FTC review rules (no gating) apply to everything outbound. Every outbound message is logged in `outbound_messages`.
- **Call-offs** must be confirmed by the caller by text before replacement offers go out.
- **Hand-off**: caller asks for a person ("human", "agent", "real person"…), sentiment drops, or AI confidence < 0.7 → live transfer to on-call staff, or to the overnight answering partner (`settings.overnight_partner`, a third party under a subcontractor BAA) when the Live Overnight Team add-on is on.
- **Languages**: English and Spanish, detected automatically. Other languages: on the phone the caller is offered a team member; by text the AI replies in the person's language and says a team member may follow up in English. A language is added only once its safety rules are written and tested.
- **Alerts people choose**: each member picks push, SMS or email per alert type (`members.notification_prefs`); P1 pages cannot be turned off.
- Every AI action is written to the audit log.

## 6. Data model (Postgres; every row has `org_id`, `facility_id` where relevant; RLS by membership)

Migrations: `0001_evenline_core.sql`, `0002_care_packs.sql`, `0003_channels_and_hardening.sql`.

- `orgs` (id, name, plan)
- `facilities` (id, org_id, name, care_type, beds, units jsonb, timezone, phone, settings jsonb — business_hours, oncall {ladder, escalation_minutes}, overnight_partner, reputation {review_url, min_rating, ask_all}, languages, …)
- `care_packs` (care_type, name, vocabulary, departments, stages, intents → department, levels_of_care, payers, compliance, emergency_rules)
- `members` (user_id, org_id, facility_ids uuid[], role: owner|admin|director|staff|oncall|family, departments text[], contact_id for family, notification_prefs jsonb)
- `contacts` (id, facility_id, kind: resident|family|prospect|referral_partner|staff|vendor, name, phone, email, relation, resident_id, passcode_hash, consent_sms, consent_email, sms_opted_out_at, language, timezone — quiet hours in the recipient's zone; null = the facility's)
- `residents` (id, facility_id, name, unit, level_of_care, payer, move_in_date, status)
- `conversations` (id, facility_id, channel: voice|sms|chat|app|email, contact_id, started_at, ended_at, ai_summary, intent, sentiment, language, handled_by: ai|human, status, transfer_accepted_at)
- `messages` (id, conversation_id, at, author: caller|ai|staff, staff_id, body, audio_url — reserved, unused: calls are never recorded)
- `cases` (id, facility_id, conversation_id, contact_id, resident_id, title, category, department, priority P1–P4, status, assignee_id, sla_due_at, sla_breached_at, next_escalation_at, resolved_at, is_grievance, satisfaction 1–5, reputation_processed_at, corrective_action_ref)
- `case_events` (id, case_id, at, actor, kind, body)
- `grievances` (case_id, received_at, complainant, issue, investigation, findings, decision, decision_sent_at, closed_at)
- `leads` (id, facility_id, contact_id, name, for_whom, care_need, stage, source, partner_id, payer, budget, target_move_in, first_response_seconds, next_step, next_step_at, owner_id)
- `tours` (id, lead_id, at, type, status)
- `referral_partners` (id, facility_id, name, kind: hospital|placement|physician|home_health|hospice|other, contact)
- `call_offs` (id, facility_id, staff_contact_id, shift_date, shift, role, reason, received_at, confirmed_at, status: open|offered|covered|uncovered, covered_by)
- `call_off_offers` (id, call_off_id, contact_id, rank, wave, status, sent_at, responded_at) — one row per replacement texted; first YES wins
- `reviews` (id, facility_id, source, rating, author, body, at, reply, reply_status) — table ready; ingestion planned
- `broadcasts` (id, facility_id, audience, channel, channels text[] sms|email|push, urgent, title, body, scheduled_for, send_started_at, sent_at, stats jsonb)
- `knowledge` (id, facility_id, topic, answer, share_with: public|verified)
- `outbound_messages` (id, facility_id, channel: sms|voice|email, to_address, contact_id, purpose, related_entity, related_id, body, provider_id, status, error) — every outbound text, call and email
- `device_tokens` (id, user_id, platform: ios|android|web, token, last_seen_at) — push; registered and removed with `register_device_token` / `unregister_device_token`
- `account_deletion_requests` (id, user_id, org_id, requested_at, status: pending|completed|rejected, handled_by, handled_at, note) — completed by the community's administrator within 30 days
- `chat_rate_limits` (key, facility_id, window_start, count, total) — website chat limits, taken atomically in `chat_take_turn`; idle buckets dropped after 2 days
- `audit_log` (id, org_id, facility_id, at, actor, actor_user_id, action, entity, entity_id, detail jsonb) — append-only: no update or delete through the API for anyone; free text (message bodies, phone numbers) is kept out of `detail`
- **Planned:** `incidents` (incident log; demo only today).

Retention follows the schedule written into each customer's BAA; there is no automated retention job yet (console control planned). Export within 30 days of a written request; deletion from production within 30 days of contract end.

## 7. Pricing (per building, per month; annual billing; launch pricing)

| Plan | Price | Includes |
|---|---|---|
| **Line** | $690 | 24/7 AI line (voice, SMS, website chat, family app), Cases with SLA and escalation, grievance log, family broadcasts by text, email and app, 1,500 conversations/mo |
| **Growth** | $1,290 | Everything in Line + Admissions CRM, referral partners, staffing call-off line, review requests and service recovery, SurveyPass included, 4,000 conversations/mo |
| **Portfolio** | from $990 / building (5+) | Everything in Growth + owner roll-up, SSO, dedicated success manager; EHR/CRM integrations when they ship (roadmap, none live) |
| Add-on: Live Overnight Team | +$590 | Trained agents from our answering partner, 7 PM–7 AM, working behind the AI under a subcontractor BAA |

Setup: $0 on annual; live in 14 days. Home care / hospice priced per agency (same tiers).

**Conversations and overage.** A conversation is one call, or one SMS, website-chat or family-app thread (a thread closes after 24 h without messages). Evenline never stops answering and never throttles when a building passes its plan's conversations, and there are no per-conversation overage fees. If a building is over its allowance two months in a row, we propose the right plan; any price change needs at least 30 days' written notice or waits for renewal.

## 8. Design system

Apple/Tesla restraint: one typeface stack (system SF/Segoe/Roboto), lots of air, hairline borders, big confident numbers, a single warm accent. The brand idea: **a warm line of light in the night**.

- Night `#0A0E1A` (hero, dark mode base), Ink `#111318`, Graphite `#5A5F6B`, Mist `#F5F5F7`, White.
- Accent **Ember** `#F59E2B` (gradient to `#FFC46B`) — used sparingly: the line, primary CTAs, live indicators.
- Status: Calm green `#2FB36D`, Alert red `#E5484D`, Info blue `#3D7BFA`, Amber `#F5A524`.
- Text on light backgrounds must meet WCAG AA: the site uses darker text shades of the accent and status colors (`--ember-text #9A520A`, `--ok-text #167A46`, `--warn-text #8F5E0E`, `--muted-text #646973`, defined in `site.css`, not in the shared tokens). Focus ring: ink on light sections, Ember-2 on dark ones.
- Radius 14 (cards) / 999 (pills). Shadows: soft, large, low opacity.
- Logo: a rounded horizontal line with a glowing dot rising off its right end (a light that is "on").
- Tokens: `public/evenline/assets/tokens.css` (shared by the site, the app, the extension and the mobile apps). Icon: `public/evenline/assets/icon.svg`.

## 9. Repo layout

```
public/evenline/                 marketing site: index.html, security.html, privacy.html, support.html, og.png
public/evenline/assets/          tokens.css, site.css, site.js, icon.svg, mark.svg, icon-*.png
public/evenline/app/             platform PWA: index.html, app.css, app.js, data.js, concierge.js, sw.js, manifest.webmanifest
evenline/SPEC.md                 this file
evenline/backend/                README + supabase/
  supabase/migrations/           0001_evenline_core, 0002_care_packs, 0003_channels_and_hardening
  supabase/functions/            line-inbound (Twilio voice + SMS), line-chat (website chat + family app),
                                 broadcast-send, notify, sla-sweeper (pg_cron, every minute), _shared/, tests/
  supabase/tests/sql/            RLS and rules tests
evenline/chrome-extension/       MV3 extension (side panel, capture referral, log a call) + store/listing.md
evenline/mobile/                 Capacitor 6 project (ios/, android/, src/native-bridge.js) + store/ (app-store.md, google-play.md)
```
All pages: static, no third-party scripts or fonts, strict CSP (`script-src 'self'`, no inline scripts or handlers), system font stack, same conventions as `public/surveypass/`.
