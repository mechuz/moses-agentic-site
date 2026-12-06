# Evenline — Product Spec (v1)

> **Evenline. The line that never sleeps.**
> One number for every resident, family, referral and staff call — answered in seconds, 24/7, by an AI concierge with a human always one step away. Every conversation becomes a routed case, a lead, a grievance record or a filled shift, on one platform built for every kind of senior care.

Working name; trademark search pending. Sold by Moses Agentic (listed in the marketplace next to Healthcare SurveyPass).

---

## 1. Why it wins (vs. answering-service products like CareLine Concierge)

| Them | Evenline |
|---|---|
| Never says who answers | AI answers in < 5 s, 40+ languages; written hand-off rules; clinical always to the nurse on duty |
| Residents & families only | Plus admissions inquiries, hospital referrals, staff call-offs, vendors |
| Nursing homes only | 7 care-type packs: SNF, ALF, Memory Care, CCRC, Home Care, Hospice, Adult Day |
| "Data" = complaint counts | Cases with SLA clocks, grievance log in surveyor format, corrective actions linked to SurveyPass |
| No CRM | Full admissions pipeline, referral-partner ROI, tour booking, speed-to-lead |
| No reputation | Happy family → review request; unhappy → service-recovery alert |
| Single building portal | Owner portfolio roll-up across every building and care type |
| HIPAA badge only | BAA, encryption, audit log, role-based access, PHI-safe AI rules, published security page |
| No pricing | Published pricing |

## 2. Surfaces

| Surface | Who | Path |
|---|---|---|
| Marketing site | Buyers (owners, operators, administrators) | `public/evenline/` |
| Platform console (PWA) | Administrator, department heads, admissions, on-call staff, owners | `public/evenline/app/` |
| Family app (in the PWA, `#/family`) | Residents' families, residents | `public/evenline/app/#/family` |
| iOS + Android apps | Staff + family; Capacitor wrapper of the PWA | `evenline/mobile/` |
| Chrome extension | Admissions & front-desk staff working in browser (hospital portals, email, EHR) | `evenline/chrome-extension/` |
| Backend | Supabase (Postgres + Auth + Edge Functions), Twilio (voice/SMS), Claude (concierge AI) | `evenline/backend/` |

The demo runs entirely in the browser (localStorage demo backend, fictional data). No real resident data ever goes in the repo.

## 3. Modules

1. **The Line** — unified inbox of every voice call, SMS, web chat, family-app message and email. AI transcript, summary, intent, sentiment, language. Staff can take over any conversation live.
2. **Cases** — every request/concern routed to a department with an owner and an SLA clock. Statuses: New → Assigned → In progress → Resolved → Closed. Escalation ladder when SLA breaches. "Mark as grievance" moves it into the grievance log.
3. **Admissions** — pipeline per care type, lead detail with every touch, tour booking, referral partners with ROI, speed-to-lead (median first response), waitlist.
4. **Census** — occupancy by level of care / unit type, bed board, move-ins/move-outs, projected census from pipeline.
5. **Staffing** — staff call-off line: AI takes the call-off, logs it, texts the replacement list in order, confirms coverage, alerts the scheduler.
6. **Families** — family directory, proactive broadcasts (events, menus, closures, weather), care-conference scheduling, post-move-in check-ins.
7. **Reputation** — Google/Yelp/Caring.com reviews, AI-drafted replies (low stars need human approval), automatic review requests after a resolved case with a positive rating.
8. **Compliance** — grievance log (complainant, date, issue, investigation, findings, written decision, date closed — meets CMS F585 for SNF, state rules for ALF), incident log, SurveyPass readiness score.
9. **Portfolio** — owner roll-up across buildings: census %, open cases, SLA %, inquiries, move-ins, rating, readiness.
10. **Settings** — care type, departments & routing, on-call ladder, business hours, AI knowledge base (rates, menus, visiting hours, FAQs), languages, integrations, users & roles.

## 4. Care-type packs

Each pack sets: vocabulary (resident / patient / client / participant), departments, intents → department routing, admissions stages, payers, compliance pack, emergency rules.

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

- **Emergencies** (chest pain, fall with injury, can't breathe, unresponsive, fire, missing resident): tell the caller to hang up and dial 911 if life-threatening, page the on-duty charge nurse and administrator immediately, open a P1 case. Memory care "missing resident" triggers the elopement protocol.
- **Clinical questions** never get medical advice; they go to the nurse on duty.
- **PHI**: the AI only shares resident information with verified contacts (passcode on file); never in a voicemail or to an unverified caller.
- **Pricing**: shares published rates only if the building turned that on.
- **Fair Housing, TCPA/STOP, CAN-SPAM, FTC review rules** apply to everything outbound.
- **Hand-off**: caller says "human", sentiment drops, or AI confidence < 0.7 → live transfer to on-call staff (or partner overnight team if subscribed).
- Every AI action is written to the audit log.

## 6. Data model (Postgres; every row has `org_id`, `facility_id` where relevant; RLS by membership)

- `orgs` (id, name, plan)
- `facilities` (id, org_id, name, care_type, beds, units jsonb, timezone, phone, settings jsonb)
- `members` (user_id, org_id, facility_ids uuid[], role: owner|admin|director|staff|oncall|family, departments text[])
- `contacts` (id, facility_id, kind: resident|family|prospect|referral_partner|staff|vendor, name, phone, email, relation, resident_id, passcode_hash, consent_sms, consent_email, language)
- `residents` (id, facility_id, name, unit, level_of_care, payer, move_in_date, status)
- `conversations` (id, facility_id, channel: voice|sms|chat|app|email, contact_id, started_at, ended_at, ai_summary, intent, sentiment, language, handled_by: ai|human, status)
- `messages` (id, conversation_id, at, author: caller|ai|staff, staff_id, body, audio_url)
- `cases` (id, facility_id, conversation_id, contact_id, resident_id, title, category, department, priority P1–P4, status, assignee_id, sla_due_at, resolved_at, is_grievance, satisfaction 1–5, corrective_action_ref)
- `case_events` (id, case_id, at, actor, kind, body)
- `grievances` (case_id, received_at, complainant, issue, investigation, findings, decision, decision_sent_at, closed_at)
- `leads` (id, facility_id, contact_id, name, for_whom, care_need, stage, source, partner_id, payer, budget, target_move_in, first_response_seconds, next_step, next_step_at, owner_id)
- `tours` (id, lead_id, at, type, status)
- `referral_partners` (id, facility_id, name, kind: hospital|placement|physician|home_health|hospice|other, contact)
- `call_offs` (id, facility_id, staff_contact_id, shift_date, shift, role, reason, received_at, status: open|offered|covered|uncovered, covered_by)
- `reviews` (id, facility_id, source, rating, author, body, at, reply, reply_status)
- `broadcasts` (id, facility_id, audience, channel, title, body, sent_at, stats jsonb)
- `knowledge` (id, facility_id, topic, answer, share_with: public|verified)
- `audit_log` (id, org_id, at, actor, action, entity, entity_id, detail jsonb) — append-only

## 7. Pricing (per building, per month; annual billing; launch pricing)

| Plan | Price | Includes |
|---|---|---|
| **Line** | $690 | 24/7 AI line (voice, SMS, chat, family app), Cases with SLA, grievance log, family broadcasts, 1,500 conversations/mo |
| **Growth** | $1,290 | Everything in Line + Admissions CRM, referral partners, staffing call-off line, reputation engine, SurveyPass included, 4,000 conversations/mo |
| **Portfolio** | from $990 / building (5+) | Everything in Growth + owner roll-up, EHR/CRM integrations, SSO, dedicated success manager |
| Add-on: Live Overnight Team | +$590 | Trained human agents 7 pm–7 am behind the AI |

Setup: $0 on annual; live in 14 days. Home care / hospice priced per agency (same tiers).

## 8. Design system

Apple/Tesla restraint: one typeface stack (system SF/Segoe/Roboto), lots of air, hairline borders, big confident numbers, a single warm accent. The brand idea: **a warm line of light in the night**.

- Night `#0A0E1A` (hero, dark mode base), Ink `#111318`, Graphite `#5A5F6B`, Mist `#F5F5F7`, White.
- Accent **Ember** `#F59E2B` (gradient to `#FFC46B`) — used sparingly: the line, primary CTAs, live indicators.
- Status: Calm green `#2FB36D`, Alert red `#E5484D`, Info blue `#3D7BFA`, Amber `#F5A524`.
- Radius 14 (cards) / 999 (pills). Shadows: soft, large, low opacity.
- Logo: a rounded horizontal line with a glowing dot rising off its right end (a light that is "on").
- Tokens: `public/evenline/assets/tokens.css`. Icon: `public/evenline/assets/icon.svg`.

## 9. Repo layout

```
public/evenline/            marketing site (index.html, security.html, assets/)
public/evenline/app/        platform PWA (index.html, app.css, app.js, demo-data.js, sw.js, manifest)
evenline/SPEC.md            this file
evenline/backend/           supabase migrations + edge functions + README
evenline/chrome-extension/  MV3 extension
evenline/mobile/            Capacitor project (iOS + Android) + store listings
```
All pages: static, no third-party scripts or fonts, strict CSP, same conventions as `public/surveypass/`.
