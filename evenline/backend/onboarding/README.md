# Onboarding a customer

One JSON file describes a customer: the org, each building, who answers what, the on-call ladder, business hours, the knowledge base, the staff and their access, and review settings. `tools/provision.ts` checks the file and turns it into SQL you apply to the customer's Supabase database. The SQL is idempotent: row ids are derived from the slugs, every write is an upsert that only fires when something differs, and nothing is deleted, so you can apply the same file again after every change.

```bash
cd evenline/backend
# 1. check the file (lists every problem at once, with the JSON path)
deno run --allow-read tools/provision.ts --check onboarding/acme.json
# 2. generate the SQL and read it
deno run --allow-read --allow-write tools/provision.ts onboarding/acme.json -o onboarding/acme.sql
# 3. apply it (as the database owner; audit rows record the actor "svc:provision")
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f onboarding/acme.sql
```

`example.json` is a complete, fictional example (two buildings, a skilled nursing center and an assisted living community) and `example.sql` is what the generator makes from it. `supabase/tests/sql/40_provisioning.sql` applies `example.sql` to a test database twice and checks that the second run changes nothing; the Deno suite checks that `example.sql` is current. After editing `example.json`, regenerate `example.sql` with step 2.

Customer files hold real names, phone numbers and emails: keep them out of git (store them with the signed BAA and the go-live checklist), and never put resident information in them. Families are not provisioned here; they are imported with their passcodes (day 9 below).

## The file

| Key | What it is |
|---|---|
| `version` | Always `1`. |
| `fictional` | `true` only for demo and test files: every phone must then be in the reserved block NXX-555-0100..0199 and every email at example.com. |
| `org` | `slug` (stable key, lowercase-and-dashes), `name`, `plan` (`line`, `growth`, `portfolio`), optional `settings` (e.g. `support_email`). `id` only to adopt an org that already exists. |
| `staff[]` | `slug`, `name`, `email`, `phone`, `role` (console access: `owner`, `admin`, `director`, `staff`, `oncall`; leave out for people who are only paged or offered shifts), `facilities` (`"all"` or facility slugs), `departments` they own, `staff_role` (CNA, LPN, RN, ... for call-off replacement lists). At least one `owner`. |
| `facilities[]` | `slug`, `name`, `care_type` (`snf`, `alf`, `mc`, `ccrc`, `home`, `hospice`, `adc`), `timezone` (IANA, e.g. `America/New_York`), `beds`, `units`, `phone` (the Line's number, E.164), `address` (email footer), `console_url`, `business_hours` (`{"mon": ["08:00", "17:00"], ..., "sun": null}`). |
| `facilities[].departments` | Department -> who gets its new-case alerts (staff slugs or `{name, phone, email}`). Names must be the care pack's departments (every pack has `Administration`) or listed in `extra_departments`. |
| `facilities[].routing` | Intent -> department overrides, e.g. `{"dining": "Dietary"}`. Allegations cannot be routed: they always go to Administration. |
| `facilities[].on_call` | `charge_nurse`, `administrator` and `clinical_lead` (required, with phones), `abuse_coordinator` (optional), `transfer_number` (defaults to the charge nurse), `ladder` (lowest rung first: slot names like `"clinical_lead"` or `{"role": "don", "staff": "slug"}`), `escalation_minutes` (`P1`..`P4`, P1 at most 15, never shorter for a less urgent priority). |
| `facilities[].knowledge[]` | `topic`, `category` (`faq`, `visiting`, `dining`, `activities`, `pricing`, `amenities`, `care`, `policy`, `directions`, `other`), `answer`, `share_with` (`public`, or `verified` for callers who gave their passcode), `language`, `slug` (defaults to the topic), `active`. Taking an answer out of the file does not delete it: set `"active": false`. |
| `facilities[].reputation` | `review_url` (https). Every family that rates a resolved case gets the same review request, whatever the score: `ask_all` can only be `true` and `min_rating` is refused. No `review_url`, no review requests. |
| `facilities[].staffing` | `scheduler`, `wave_size`, `wave_minutes`, `replacement_lists` (job role -> staff slugs, in calling order). |
| `facilities[].ai`, `tours`, `chat`, `overnight_partner` | Passed through to `facilities.settings` (see the backend README, "Facility settings"). |

Who an allegation pages depends on the care pack; `clinical_lead` is that person:

| Pack | Administrator | Clinical lead (`clinical_lead`, default ladder role) |
|---|---|---|
| Skilled nursing (`snf`) | Administrator | Director of Nursing (`don`) |
| Assisted living (`alf`), memory care (`mc`) | Executive Director | Health & Wellness Director (`wellness_director`) |
| Life plan community (`ccrc`) | Executive Director | Director of Nursing, Health Center (`don`) |
| Home care (`home`) | Agency Director | Clinical Manager (`clinical_manager`) |
| Hospice (`hospice`) | Administrator | Clinical Director (`clinical_director`) |
| Adult day (`adc`) | Center Director | Program Director (`program_director`) |

What a re-run does: changed values are written, everything else is left alone. Settings keys the file does not mention (for example an overnight partner set in the console) are kept. Console memberships are added only for people who already have a login: invite them (Supabase Auth, or the console's team page), then apply the file again; the SQL prints a notice for each person still missing. The SQL stops before writing anything if the org slug or a line number already belongs to a different org or building.

## 14-day go-live checklist

Owner on the customer side: the administrator / executive director. Owner on our side: the onboarding lead. Tick each line in the shared checklist with the date and who did it.

**Day 1: kickoff and paperwork**
- [ ] BAA signed by both parties and filed (nothing with PHI is set up before this).
- [ ] Number plan agreed per building: port the existing main number (needs the carrier's latest bill and a letter of authorization; allow 7-10 business days, so start today) or buy a new local number now and forward the old one to it on go-live day.
- [ ] Twilio subaccount created for the customer; Brevo sender domain chosen.
- [ ] Customer sends the onboarding worksheet: buildings, departments, on-call people, hours, staff list, review page link.

**Day 2: messaging registration**
- [ ] A2P 10DLC brand registration submitted (legal name, EIN, address, website).
- [ ] A2P campaign submitted: "Customer care" use case, sample messages (case updates, review request, shift offers), opt-in description (families opt in when they register a phone; staff when they join), STOP/HELP wording. Approval takes days; texts from unregistered numbers get filtered.

**Days 3-4: the onboarding file**
- [ ] Onboarding JSON written from the worksheet; `--check` passes.
- [ ] Every on-call person confirmed by phone: name, mobile number, which nights they cover.
- [ ] Clinical lead named for every building (DON, Health & Wellness Director, Clinical Manager, Clinical Director or Program Director) and confirmed they will be paged for every allegation, day or night.
- [ ] Escalation minutes agreed (P1 at most 15).

**Day 5: provision**
- [ ] SQL generated, reviewed by a second person, applied to the customer's project.
- [ ] Console invites sent; file applied again so memberships land; notices checked (nobody missing).
- [ ] Twilio number webhooks pointed at the functions (voice, SMS, status); line numbers in the file match.

**Days 6-7: knowledge base review**
- [ ] Administrator and one department head read every knowledge answer in the console, marked anything clinical or price-sensitive `verified`, and signed off.
- [ ] Spanish answers reviewed by a fluent staff member (or Spanish turned off in `ai.languages`).
- [ ] Greeting reviewed (the AI disclosure and the 9-1-1 line are always added in front of it).

**Day 8: on-call ladder test call**
- [ ] With the on-call people warned, place a test P1 from an outside phone ("test: resident fell, not breathing" said clearly as a test): charge nurse rings and gets the text; the case appears as P1; leaving it unacknowledged walks up the ladder at the agreed minutes; acknowledgement stops it.
- [ ] Test allegation ("this is a test: I want to report that a resident was hit"): P1 grievance in Administration; administrator and clinical lead both called and texted; never the Business Office. Close it with the test noted on the grievance record.
- [ ] Transfer test during business hours: "can I talk to a person" reaches the transfer number.

**Day 9: family contacts**
- [ ] Family contact list imported from the EHR / census export (name, relation, phone, email, preferred language) with each family's passcode set through `set_contact_passcode` (never stored in plain text); SMS consent recorded only where the family gave it.
- [ ] Passcode letter or email sent to families, with how to use the line and the family app.

**Days 10-11: test calls per scenario**
Run each on voice and on text from an outside phone; write down the case number and what happened.
- [ ] General question answered from the knowledge base (visiting hours, directions).
- [ ] Verified-only answer: refused without a passcode, given after it.
- [ ] Care concern / clinical question: no medical advice, case for the clinical department, charge nurse alerted.
- [ ] Complaint: case with the right department; family told when to expect a call.
- [ ] Billing question: Business Office (or Billing) case.
- [ ] Tour request / new admission inquiry: lead created, tour offered inside tour hours.
- [ ] Staff call-off from a staff number: logged after the text confirmation; replacement offers go out in waves.
- [ ] Emergency words (fall, breathing, fire, missing resident; for hospice, a possible death at home): emergency script, P1 page; no rating or review text afterwards.
- [ ] Crisis / self-harm words: crisis script with the 988 line, P1 page.
- [ ] After hours: the line answers; P1/P2 cases text the department right away, routine cases are emailed and picked up in business hours.
- [ ] Resolve one ordinary test case and rate it 1, then another rated 5: both families get the same review request; the 1-star also alerts the administrator. A grievance, an allegation and a P1 get no rating or review text at all.

**Days 12-13: soft launch**
- [ ] Line live on one entry point (e.g. after-hours only, or the website chat) while staff watch the console.
- [ ] Daily 15-minute review with the administrator: every case from the day, every hand-off, anything the AI should have said differently; knowledge base fixed the same day.

**Day 14: go live**
- [ ] Ported number active (or forwarding switched) for every building; test call to each main number.
- [ ] A2P campaign approved; test text delivered to two carriers.
- [ ] On-call schedule for the next two weeks confirmed in the file; file re-applied after any change.
- [ ] Customer told who to call on our side, and how to forward a main number straight to the front desk (Twilio console) if they ever need to bypass the line.
