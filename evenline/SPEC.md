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
| No reputation | Every family with a rated, resolved case gets the same honest review request, whatever the score (no gating); never after a grievance, allegation, P1, crisis or end-of-life case; low ratings also alert the administrator for same-day service recovery |
| Single building portal | Owner portfolio roll-up across every building and care type |
| HIPAA badge only | BAA, encryption, audit log, role-based access, PHI-safe AI rules, published security page |
| No pricing | Published pricing |

## 2. Surfaces

| Surface | Who | Path | Status |
|---|---|---|---|
| Marketing site | Buyers (owners, operators, administrators) | `public/evenline/` | built |
| Demo-request form | Buyers | `public/evenline/#demo` (form in `index.html`, logic in `assets/site.js`) | built |
| Privacy Policy and SMS terms | Everyone; store listings link here | `public/evenline/privacy.html` | built |
| Support and account deletion | Families, staff, administrators; store listings link here | `public/evenline/support.html` (`#delete-account`) | built |
| Platform console (PWA) | Administrator, department heads, admissions, on-call staff, owners | `public/evenline/app/` | built (demo data in the browser) |
| Family app (in the PWA, `#/family`) | Residents' families, residents | `public/evenline/app/#/family` | built (demo data in the browser) |
| iOS + Android apps | Staff + family; Capacitor 9 shell around the PWA; push via FCM/APNs is wired in the native bridge but off in the demo build (`liveSignIn: false`; the console never calls `push.enable()`, so the app never asks for permission) | `evenline/mobile/` | built, demo build only (no sign-in, no push); not yet published |
| Chrome extension | Admissions & front-desk staff working in the browser (hospital portals, email, EHR) | `evenline/chrome-extension/` | built (MV3, Chrome 116+), demo mode until an account is connected; not yet published |
| Backend | Supabase (Postgres + Auth + Edge Functions), Twilio (voice/SMS), Anthropic API (concierge AI), Brevo (email), FCM/APNs (push) | `evenline/backend/` | built |
| Onboarding and provisioning | Our onboarding lead | `evenline/backend/onboarding/` (README with the file format and the 14-day go-live checklist, fictional `example.json` / `example.sql`), `evenline/backend/tools/provision.ts` (Deno: onboarding JSON → idempotent SQL; `--check` validates only) | built |

Store URLs (App Store, Google Play, Chrome Web Store): privacy `https://mosesagentic.com/evenline/privacy.html` (Chrome Web Store Limited Use statement at `#limited-use`), support `https://mosesagentic.com/evenline/support.html`, account deletion `https://mosesagentic.com/evenline/support.html#delete-account`, contact `welcome@mosesagentic.com`. The extension's `store/listing.md` and options page link these exact URLs (`tools/verify.cjs` checks the options page).

**Demo-request form.** Name, work email, organization, role, number of buildings, care types (any of the 7), phone (optional), message (optional), with the note "Please don't include resident or patient health information." Client-side validation with an error summary, a honeypot, and a success state. It POSTs JSON as `text/plain` (no preflight) to the same Zapier intake as `/subscribe/` (`kind: "evenline-demo"`, `subject: "Evenline demo request: <organization>"`, `source: location.hostname`); if the request fails, a prefilled `mailto:welcome@mosesagentic.com` link appears. `index.html` is the only site page whose CSP allows a connection, to that origin only (`connect-src https://hooks.zapier.com`; the other pages keep `connect-src 'none'`); `form-action 'none'` stays. Every "Book a demo" button points to `/evenline/#demo`.

The demo runs entirely in the browser (localStorage demo backend, fictional data). No real resident data ever goes in the repo.

## 3. Modules

1. **The Line** — unified inbox of every voice call, SMS, website chat and family-app message. AI transcript (calls are never recorded), summary, intent, sentiment, language. When a person is needed, calls transfer live (screened dial: the person answering presses 1) and chats hand over in the thread (team replies reach the website widget and the family app). Ingress: `line-inbound` (Twilio voice + SMS) and `line-chat` (website widget, anonymous; family app, signed in). **Planned:** email ingress; staff replying by SMS from the console.
2. **Cases** — every request/concern routed to a department with an owner and an SLA clock. Statuses: New → Assigned → In progress → Resolved → Closed. "Mark as grievance" moves it into the grievance log. A grievance or allegation can be resolved (not only closed) only once the written investigation summary and decision are on its grievance record. Once a case has been an allegation of abuse, neglect, exploitation or mistreatment it stays one (`cases.is_allegation`, set by the database and never cleared): open or resolved, nobody can change its category to a non-allegation one, lower it below P1, take it off the grievance log or move it out of Administration, whoever writes the row (staff, the clinical lead, the edge functions, a database superuser). Moving between allegation categories (abuse → neglect) is allowed. A wrongly filed allegation is resolved with the investigation's written finding (for example "not substantiated"), never recategorised. SLA and escalation:

   | Priority | Meaning | SLA (`sla_interval`) | Ladder step default (`settings.oncall.escalation_minutes`) | Escalation |
   |---|---|---|---|---|
   | P1 | Emergency | 15 min | 5 min | Charge nurse and administrator paged at once; keeps re-paging the top rung until someone acts |
   | P2 | Urgent | 2 h | 15 min | Climbs the on-call ladder at any hour; re-pages the top rung |
   | P3 | Routine | 24 h | 60 min | Climbs the ladder during business hours only |
   | P4 | Low | 72 h | 240 min | Climbs the ladder during business hours only |

   Escalation starts at `sla_due_at`; one rung per step; `escalation_minutes` is configurable per facility. Business hours default to 08:00–20:00 local when not set. **Demo only:** "Resolve & notify family" (the backend has no case-resolved family notification yet; families follow their case in the family app).
3. **Admissions** — pipeline per care type, lead detail with every touch, tour booking, referral partners with ROI, speed-to-lead (median first response), waitlist.
4. **Census** — occupancy by level of care / unit type, bed board, move-ins/move-outs, projected census from pipeline.
5. **Staffing** — staff call-off line: the AI reads the call-off back (date, shift, reason category; never medical details) and texts the staff member's phone on file; no replacement is texted until that phone replies YES (caller ID can be spoofed; NO tells the scheduler). Website chat refuses call-offs. Replacements are texted in waves in list order, first YES wins; the scheduler is told when it is covered, or when nobody confirmed.
6. **Families** — family directory; broadcasts (events, menus, closures, weather) by SMS, email and push to contacts who opted in, with consent checks, STOP, quiet hours 08:00–20:00 in the recipient's time zone (urgent notices may text during quiet hours) and a PHI check before sending (`broadcast-send`); care-conference requests become cases for the right team. **Planned:** care-conference scheduling, post-move-in check-ins.
7. **Reputation** — after a resolved case gets a satisfaction rating, every family that rated gets the same review request, whatever the score (FTC and Google rules: no gating, no incentives; `settings.reputation.ask_all` cannot be false and `min_rating` is ignored; no `review_url`, no requests). Ratings of 1–2 also alert the administrator for service recovery. Sensitive cases are never rated or reviewed (§5). **Planned:** review ingestion (Google, Yelp, Caring.com) and AI-drafted replies, which need a Google Business Profile integration; low-star replies will need human approval.
8. **Compliance** — grievance log (complainant, date, issue, investigation, findings, written decision, date closed — meets CMS F585 for SNF, state rules for ALF), SurveyPass readiness score. **Demo only:** incident log (no backend table yet; `incidents` is planned).
9. **Portfolio** — owner roll-up across buildings: census %, open cases, SLA %, inquiries, move-ins, rating, readiness.
10. **Settings** — care type, departments & routing, on-call ladder and escalation minutes, business hours, AI knowledge base (rates, menus, visiting hours, FAQs), languages (English, Spanish), overnight partner, users & roles, notification preferences, account deletion requests. **Planned:** integrations (PointClickCare, MatrixCare, Yardi, WellSky, ALIS; none live — the console must not show them as connected).

## 4. Care-type packs

Each pack sets: vocabulary (resident / patient / client / participant), departments, intents → department routing, admissions stages, levels of care, payers, compliance pack, emergency rules. Stored in `care_packs` (migrations 0002 and 0004), mirrored in the demo's `data.js`. **Administration** is in every pack and takes allegations (§5); a facility's department settings can never drop it, and an allegation case never leaves it (§3, Cases).

| Pack | Term | Departments | Admissions stages | Compliance |
|---|---|---|---|---|
| `snf` Skilled Nursing | Resident | Nursing, Rehab, Social Services, Admissions, Dietary, Housekeeping, Maintenance, Business Office, Activities, Medical Records, Administration | Referral → Clinical review → Insurance verified → Bed offered → Accepted → Admitted | CMS F-tags (F585 grievances), state DOH |
| `alf` Assisted Living | Resident | Wellness, Life Enrichment, Dining, Housekeeping, Maintenance, Business Office, Sales, Administration | Inquiry → Contacted → Tour scheduled → Toured → Assessment → Deposit → Moved in | State ALF rules |
| `mc` Memory Care | Resident | Wellness, Memory Care Program, Dining, Housekeeping, Maintenance, Business Office, Sales, Administration | as ALF | State rules + elopement protocol |
| `ccrc` CCRC / Life Plan | Resident | Independent Living, Assisted Living, Memory Care, Health Center, Dining, Maintenance, Business Office, Sales, Administration | Inquiry → Discovery visit → Priority list → Deposit → Contract signed → Moved in | Multi-level |
| `home` Home Care | Client | Scheduling, Care Management, Intake, Billing, HR, Administration | Inquiry → Assessment booked → Assessed → Care plan signed → Service started | State home care, EVV |
| `hospice` Hospice | Patient | Intake, Clinical (RN case manager), Social Work, Spiritual Care, Bereavement, Billing, Administration | Referral → Eligibility → Consent → Admitted | CMS hospice CoPs |
| `adc` Adult Day | Participant | Program, Nursing, Transportation, Enrollment, Billing, Administration | Inquiry → Visit → Assessment → Enrolled | State ADC |

## 5. AI concierge rules (non-negotiable)

- **AI disclosure**: every call and chat starts by saying it is an AI assistant for the community; calls also give the 911 line.
- **Emergencies** (chest pain, whether the caller's or a family member's; a fall with an injury, a head strike, or where the person can't get up; can't breathe; unresponsive; fire, smoke or gas; a weapon or attack; missing resident): tell the caller to hang up and dial 911 if life-threatening, page the on-duty charge nurse and administrator immediately, open a P1 case. Memory care "missing resident" triggers the elopement protocol. "Says he's fine but can't get up" is still an emergency: nothing that sounds reassuring cancels a danger that is still there.
- **Falls with no injury stated** ("Dad fell", "se cayó mi mamá"), not resolved ("she's fine now") and not in the past: never a routine 2-hour callback. Open a P2 case and page the pack's clinical on-call role at once (the nurse on duty; the med tech in assisted living; the hospice nurse in hospice). It is not a 911 script: the reply says the nurse was paged to check on the person now and to call 911 if they are hurt, hit their head or can't get up (by voice: hang up and dial 911; in hospice: "you can also call 911"). This applies to residents, families and staff. From a prospect or a referral partner a fall is history for the admissions team, so no page is sent.
- **Allegations** (abuse, neglect, exploitation or mistreatment, by anyone): always a P1 grievance, routed to Administration in every pack (no override; never Business Office or Billing). The administrator and the pack's clinical lead are paged: SNF Administrator + Director of Nursing; ALF and Memory Care Executive Director + Health & Wellness Director; CCRC Executive Director + Director of Nursing (Health Center); Home Care Agency Director + Clinical Manager; Hospice Administrator + Clinical Director; Adult Day Center Director + Program Director. The caller is told who was paged, that one of them calls back within 15 minutes, and that allegations are reported to the state as the law requires. A family member can always file one.
- **Clinical questions** never get medical advice; they go to the nurse on duty.
- **PHI**: resident information only for verified contacts (passcode on file by phone/SMS; the sign-in itself in the family app). Never to an unverified caller. **Website chat is never verified**: general information only, never resident data or "verified" knowledge, and every session is rate limited (per session, per IP, per facility).
- **No call recording.** Twilio speech recognition only; Evenline keeps a text transcript. `messages.audio_url` is reserved and unused.
- **No voicemail, ever.** Evenline never leaves a voicemail, for anyone. An unanswered transfer walks the rest of the on-call ladder, then opens a call-back case.
- **No PHI in email or push** (or in staff alert texts): alerts carry the building, case number, department and priority with a link to the console; never resident names, health details or what the caller said. Family broadcasts are checked for resident names and identifiers before they go out. Push and email providers (FCM, APNs, Brevo) have no BAA and must never receive PHI.
- **Pricing**: shares published rates only if the building turned that on.
- **Outbound**: Fair Housing, TCPA (consent, STOP/START/HELP in plain words too, quiet hours 08:00–20:00 recipient-local, A2P 10DLC), CAN-SPAM (unsubscribe) and FTC review rules (no gating) apply to everything outbound. Every outbound message is logged in `outbound_messages`.
- **Call-offs** are read back and must be confirmed with YES by text from the staff member's phone on file before any replacement offer goes out.
- **SMS keywords**: STOP words (and plain-words revocations such as "stop texting me", English and Spanish) opt out; START / UNSTOP opt back in; HELP / AYUDA answer with the building and 911. A bare **YES opts back in only a number that has opted out** (carrier behaviour); otherwise YES is an ordinary reply, e.g. confirming a call-off or taking a shift. **Safety comes first:** a short "stop" that also reports an emergency ("stop he can't breathe", "she won't stop bleeding") is distress, not an opt-out; a message that clearly revokes consent and also reports one ("stop texting me, there's a fire") is recorded as an opt-out but still runs the safety turn (staff paged, safety reply first), and the opt-out is confirmed after it. In the same way a YES or NO that also reports danger ("yes but mom just fell and can't get up") is handled as the safety event, never as the answer to a pending shift or call-off offer.
- **No rating or review request on sensitive cases**: grievances, allegations, any P1, crisis or self-harm, a death, possible death or end of life, or a case staff flag as sensitive. The flag (`cases.sensitive`) is set automatically and is sticky (a P1 lowered to P2 stays excluded), and the database enforces it on the case row, in `rate_case()` and on `outbound_messages`. Every other rated, resolved case gets the same review request (no gating).
- **Hand-off**: caller asks for a person ("human", "agent", "real person"…), sentiment drops, or AI confidence < 0.7 → live transfer to on-call staff, or to the overnight answering partner (`settings.overnight_partner`, a third party under a subcontractor BAA) when the Live Overnight Team add-on is on.
- **Languages**: English and Spanish, detected automatically. Other languages: on the phone the caller is offered a team member; by text the AI replies in the person's language and says a team member may follow up in English. A language is added only once its safety rules are written and tested.
- **Alerts people choose**: each member picks push, SMS or email per alert type (`members.notification_prefs`); P1 pages cannot be turned off.
- Every AI action is written to the audit log.

**How detection works.** The demo and the backend share one word list, the `SAFETY-LEXICON` block, which is byte-identical in `public/evenline/app/concierge.js` and `_shared/safety.ts`; each side compiles it with the same small engine. Text is first normalised (accents folded, lower case, apostrophes restored, repeated letters and common typos fixed: "cant breath", "siezure", "moms pills"). Then concepts are matched in priority order, each in English and Spanish (self-harm, violence, fire, breathing, collapse, seizure, stroke, cardiac, bleeding, poisoning, other medical, injured fall, death, missing person, behaviour; then allegations; then a bare fall). Each concept has phrase lists and signal rules. A signal rule combines cue families, so danger described without the textbook word is still caught: "a bite of chicken caught" + "no noise" is choking, "dropped" + "gray" is a collapse, "left on foot" + "has dementia" is a missing person, "says she's a burden" + "giving away her jewelry" is a crisis, "grabbed her arm" + "left bruises" is an allegation. A single weak word ("dropped", "stiff", "pale") never pages on its own, and every cue goes through the same filters as a phrase. Last, narrow guards drop known non-events: history, past and resolved events ("fell last month, doing better"), what-if, policy and admission questions ("what do you do if someone has a seizure?", "¿qué pasa si se cae?"), drills and alarm tests, fireplaces, bills and gas stations, belongings and pets rather than people ("the TV fell", "her phone died", "her hearing aid is missing", "the dog was on the floor all night"), idioms ("dying to see", "my heart stopped when I saw the bill", "me muero de risa"), and stories rather than events ("a movie with a guy with a gun", "una película de balazos", a nightmare, the news). A guard never cancels ongoing danger ("still on the floor", "can't get up", "right now", "not a drill"). Allegations cover physical, verbal and sexual abuse, threats, mocking, rough handling, neglect (left wet or soiled, not fed, not turned, call light ignored), punishment, chemical restraint (medication to keep someone quiet), financial exploitation and theft, including drug diversion, in English and Spanish. An allegation counts when it is about this provider; abuse at a previous provider ("her old nursing home", "la otra residencia"), or long ago in the person's own life, goes to admissions as history. A clinical word in a what-if question, a habit or a resolved problem ("she used to get confused at night") is a routine nurse follow-up, not a P1.

**Safety corpus and parity test.** `evenline/tests/safety-corpus.json` is one shared list of fictional phrases (English and Spanish, at least a quarter Spanish) with the class each must get (emergency, missing person, crisis, allegation, fall — a bare fall, P2 with the nurse paged — request for a person, opt-out / opt-in, clinical, call-off, admissions, grievance, none, or no_safety — a negative whose routing is a judgement call, where only "no safety event" is checked) and the packs it applies to. Every new pattern family is added with positive and negative examples. `node evenline/tests/safety-parity.mjs` runs every phrase through the demo concierge (`public/evenline/app/concierge.js`) and the backend's deterministic layer (`_shared/safety.ts`, through `evenline/tests/safety-backend.ts` in Deno) and fails on any mismatch; life-safety classes and SMS opt-out / opt-in must be caught by the deterministic layer of both. It also checks that the two copies of the lexicon are identical, and the multi-turn rules above: allegation routing in every pack, bare falls (P2, nurse paged), call-off confirmation, and YES only after STOP. The backend's Deno suite (`functions/tests/safety_test.ts`) runs the same corpus.

## 6. Data model (Postgres; every row has `org_id`, `facility_id` where relevant; RLS by membership)

Migrations: `0001_evenline_core.sql`, `0002_care_packs.sql`, `0003_channels_and_hardening.sql`, `0004_care_rules_and_onboarding.sql` (Administration in every pack and allegation routing, the allegation lock, sensitive cases and the rating/review exclusion, no review gating, the grievance/allegation resolve gate, onboarding slugs).

- `orgs` (id, slug, name, plan)
- `facilities` (id, org_id, slug — unique within the org, name, care_type, beds, units jsonb, timezone, phone, settings jsonb — business_hours, oncall {ladder, escalation_minutes}, overnight_partner, reputation {review_url, ask_all — always true; min_rating ignored}, languages, …)
- `care_packs` (care_type, name, vocabulary, departments, stages, intents → department — allegations always Administration, levels_of_care, payers, compliance, emergency_rules — who an allegation pages)
- `members` (user_id, org_id, facility_ids uuid[], role: owner|admin|director|staff|oncall|family, departments text[], contact_id for family, notification_prefs jsonb)
- `contacts` (id, facility_id, kind: resident|family|prospect|referral_partner|staff|vendor, name, phone, email, relation, resident_id, passcode_hash, consent_sms, consent_email, sms_opted_out_at, language, timezone — quiet hours in the recipient's zone; null = the facility's)
- `residents` (id, facility_id, name, unit, level_of_care, payer, move_in_date, status)
- `conversations` (id, facility_id, channel: voice|sms|chat|app|email, contact_id, started_at, ended_at, ai_summary, intent, sentiment, language, handled_by: ai|human, status, transfer_accepted_at)
- `messages` (id, conversation_id, at, author: caller|ai|staff, staff_id, body, audio_url — reserved, unused: calls are never recorded)
- `cases` (id, facility_id, conversation_id, contact_id, resident_id, title, category, department, priority P1–P4, status, assignee_id, sla_due_at, sla_breached_at, next_escalation_at, resolved_at, is_grievance, is_allegation — set by the database, never cleared; while true the case stays an allegation category, P1, a grievance and in Administration (trigger plus a check constraint), sensitive, sensitive_reason: grievance|allegation|p1|crisis|end_of_life|flagged, satisfaction 1–5 — written only through `rate_case()`, never on a sensitive case, reputation_processed_at, corrective_action_ref)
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
public/evenline/                 marketing site: index.html (incl. the #demo request form), security.html,
                                 privacy.html, support.html, og.png
public/evenline/assets/          tokens.css, site.css, site.js (site behaviour + demo form), icon.svg, mark.svg, icon-*.png
public/evenline/app/             platform PWA: index.html, app.css, app.js, data.js, concierge.js, sw.js, manifest.webmanifest
evenline/SPEC.md                 this file
evenline/tests/                  safety-corpus.json, safety-parity.mjs (demo vs backend), safety-backend.ts
evenline/backend/                README.md
  onboarding/                    README (file format, 14-day go-live checklist), example.json, example.sql (fictional)
  tools/provision.ts             onboarding JSON -> idempotent SQL (Deno)
  supabase/migrations/           0001_evenline_core, 0002_care_packs, 0003_channels_and_hardening,
                                 0004_care_rules_and_onboarding
  supabase/functions/            line-inbound (Twilio voice + SMS), line-chat (website chat + family app),
                                 broadcast-send, notify, sla-sweeper (pg_cron, every minute),
                                 _shared/ (safety, care-rules, concierge, notify-core, ...), tests/ (Deno)
  supabase/seed.sql              fictional demo data
  supabase/tests/sql/            00 plain-Postgres stub, 10 RLS and rules, 20 channels and hardening,
                                 30 care rules, 40 provisioning; run.sh
evenline/chrome-extension/       MV3 extension (side panel, capture referral, log a call, options), lib/, icons/,
                                 tools/ (parse + auth tests, verify.cjs, fake-supabase, store assets), store/ (listing.md, images)
evenline/mobile/                 Capacitor 9 project: capacitor.config.ts, ios/, android/, src/ (native-bridge.js, native.css),
                                 scripts/ (sync-web.sh, prepare-www, patch-native, resources, store screenshots),
                                 tests/ (native, www), resources/, store/ (app-store.md, google-play.md, graphics/);
                                 www/, assets/ and store/screenshots/ are generated and not in git
```
All pages: static, no third-party scripts or fonts, strict CSP (`script-src 'self'`, `style-src 'self'`; no inline scripts, handlers or style attributes, the console included: its templates use `data-s` style tokens defined in `app.css`, and the few computed values (bar sizes, avatar and department colors) are validated and set through the CSSOM; on the site only `index.html` may connect, to the demo-request intake), absolute `/evenline/` paths, system font stack, same conventions as `public/surveypass/`.
