# App Store Connect: Evenline (iOS / iPadOS)

Everything to paste into App Store Connect for the first submission. Limits are App Store Connect's. "Evenline"
is a working name with the trademark search pending (SPEC); clear it before the name is reserved here.

## App information

| Field | Value |
|---|---|
| Name (30) | **Evenline** |
| Subtitle (30) | **The line that never sleeps** (26) |
| Bundle ID | `com.mosesagentic.evenline` |
| SKU | `evenline-ios` |
| Primary language | English (U.S.) |
| Primary category | **Business** |
| Secondary category | Productivity |
| Content rights | Does not contain, show or access third-party content |
| Age rating | see below (expected 4+) |
| Price | Free (requires an Evenline subscription for a live account; demo works without one) |
| Availability | United States first |

### Category: Business, not Medical

Recommend **Business** (secondary **Productivity**):

- **What the app is.** Evenline is operations and communication software for senior care businesses: a call and
  message queue, routed cases with SLA clocks, an admissions pipeline, staffing call-offs, family updates. Its
  buyers and main users are the operator's staff, and it is sold per building, B2B.
- **What it is not.** It does not diagnose, treat, monitor vitals or give medical advice; the concierge rules
  forbid clinical advice and hand clinical questions to the nurse on duty (SPEC §5). Apple's Medical category is
  for apps with medical content and functionality, and App Review checks those under guideline 1.4.1 (accuracy
  claims, regulatory clearance, citations). Listing Evenline there invites that review for features it does not
  have, and puts it next to symptom checkers and medical references, where buyers do not look for it.
- **Where buyers look.** Administrators and admissions directors expect it next to other business tools
  (CRMs, scheduling, answering services). Families install it because their community sends an invite link, not
  through category browsing.
- **Fit with privacy answers.** Declaring Health data in the privacy label (below) is about the data handled, not
  the category; it does not require the Medical category.

## Version information

**Promotional text** (170, can change without a new build)
> Every call, text and referral for your senior care community, answered in seconds, 24/7. See who is waiting, act on emergencies first, and keep families in the loop.

*(165 characters)*

**Description** (4,000)

> Evenline answers every call, text, web chat, family message and referral for your senior living or care community, around the clock, with a person always one step away. The Evenline app puts that line in your pocket.
>
> THE LINE
> See every conversation as it happens: who is calling, how they are related to the resident, and a one-line summary of what they need. Waiting conversations count up against their hand-off time and turn amber, then red, before anyone is left waiting too long. Take over any conversation in one tap.
>
> CASES WITH A CLOCK
> Every request and concern becomes a case routed to the right department, with an owner and an SLA. P1 emergencies come first, with the emergency steps on screen. Mark a concern as a grievance and it moves into the grievance log, ready for surveyors.
>
> ADMISSIONS
> Inquiries and hospital referrals land in your pipeline with their source, so you can see speed to lead, book tours and follow up the same day.
>
> STAFFING
> Call-offs are taken, logged and covered: Evenline texts your replacement list in order and tells the scheduler when the shift is filled.
>
> FAMILIES
> Families get their own view of the app: message the community, follow their requests, see updates and events.
>
> FOR EVERY KIND OF SENIOR CARE
> Skilled nursing, assisted living, memory care, CCRC, home care, hospice and adult day, each with its own departments, vocabulary and admissions stages.
>
> NOTIFICATIONS THAT MATTER
> Get an alert the moment a P1 case opens or a hand-off is about to be late. Notifications never show resident details on your lock screen.
>
> PRIVATE BY DESIGN
> Role-based access, encryption in transit and at rest, a full audit log, and a BAA for every customer. No ads, no tracking, no third-party analytics.
>
> Evenline requires an Evenline account from your community. You can explore the app in demo mode with fictional sample data first.
>
> Made by Moses Agentic. https://mosesagentic.com/evenline/

**Keywords** (100, comma-separated, no spaces after commas; do not repeat name/subtitle words)
`senior living,assisted living,nursing home,memory care,hospice,home care,answering,admissions,CRM` (97)

**Support URL**: https://mosesagentic.com/support/
**Marketing URL**: https://mosesagentic.com/evenline/
**Privacy Policy URL**: https://mosesagentic.com/privacy/ (add an Evenline app section: data listed below, push tokens, BAA)
**Copyright**: 2026 Moses Agentic

**What's New** (first version): *Not shown for 1.0.*

## Screenshots

Generate with `node scripts/store-screenshots.cjs` (after `npm run sync:web`) into `store/screenshots/`. Use the
current console, not old images, right before submitting. Up to 10 per device size; the first 3 matter most.

| Display | Size (portrait) | Required? | Folder |
|---|---|---|---|
| iPhone 6.9" | **1320 x 2868** (also accepted: 1290 x 2796, 1260 x 2736) | **Yes** | `iphone-6.9/` |
| iPhone 6.5" | 1284 x 2778 or 1242 x 2688 | Only if no 6.9" set | |
| iPad 13" | **2064 x 2752** (or 2048 x 2732) | **Yes**, because the app runs on iPad (`TARGETED_DEVICE_FAMILY 1,2`) | `ipad-13/` |

Smaller devices are scaled from these. Suggested order: Today (dark), The Line, Cases, Admissions, Family view,
The Line (dark). Screenshots must show the real app; captions on a coloured frame are allowed.

App icon: the 1024 x 1024 icon comes from the build (`Assets.xcassets/AppIcon`), opaque RGB, no rounded corners.

## Age rating

Answer App Store Connect's questionnaire as follows. Expected result **4+**; accept whatever rating the
questionnaire computes rather than adjusting answers.

| Question | Answer |
|---|---|
| Parental controls | No |
| Age assurance | No |
| Unrestricted web access | No (marketing links open in Safari; no in-app browser) |
| User-generated content | No public UGC. Content is private to a care community's staff and its verified families. |
| Messaging and chat | **Yes**: families and staff of the same community message each other; no contact with strangers |
| Advertising | No |
| Profanity or crude humor | None |
| Horror / fear themes | None |
| Alcohol, tobacco or drug use or references | None |
| Mature or suggestive themes | None |
| Sexual content or nudity / graphic sexual content | None |
| Cartoon or fantasy violence / realistic violence / prolonged graphic violence | None |
| Guns or other weapons | None |
| Simulated gambling / contests / gambling | None |
| Medical or treatment information | None (no medical advice or treatment content; it routes requests to staff) |
| Health or wellness topics | Infrequent (care requests can mention health, e.g. "fall reported") |
| Made for Kids | No |

## App Privacy ("nutrition label")

Applies to a connected account. Demo mode keeps its fictional data on the device and transmits nothing. No
third-party SDKs (no analytics, ads or crash reporting) are in the app.

**Do you or your third-party partners collect data from this app?** Yes.

| Data type | Collected | Purpose | Linked to user | Used for tracking |
|---|---|---|---|---|
| Contact Info: Name | Yes | App Functionality | Yes | No |
| Contact Info: Email Address | Yes | App Functionality | Yes | No |
| Contact Info: Phone Number | Yes | App Functionality | Yes | No |
| Health & Fitness: Health | Yes | App Functionality | Yes | No |
| User Content: Emails or Text Messages | Yes | App Functionality | Yes | No |
| User Content: Other User Content (case notes, requests) | Yes | App Functionality | Yes | No |
| Identifiers: User ID | Yes | App Functionality | Yes | No |
| Identifiers: Device ID (push token) | Yes | App Functionality | Yes | No |
| Usage Data: Product Interaction (audit log of actions) | Yes | App Functionality | Yes | No |
| Location, Financial Info, Contacts, Browsing/Search History, Purchases, Sensitive Info, Diagnostics, Other | No | | | |

Notes: Health covers residents' care needs and requests that staff and families enter or that come through the
line. Device ID is declared conservatively for the push token. **Tracking: No** (no data is linked with
third-party data for advertising, and no data broker sharing), so no App Tracking Transparency prompt.

## App Review information

**Sign-in required:** Yes for live data. Provide a reviewer account on a demo organisation (fictional residents only):

| Field | Value |
|---|---|
| User name | `appreview@mosesagentic.com` *(create in Supabase Auth on a demo org before submitting)* |
| Password | *(set in App Store Connect only; never in git)* |
| Contact | Moses Agentic support, phone and email of the person on call during review |

**Notes for the reviewer** (paste into App Review Information > Notes):

> Evenline is a B2B operations app for senior living and care communities (assisted living, nursing homes, memory care, home care, hospice). Staff use it to see and answer the community's 24/7 phone, text and chat line, handle cases with response-time targets, and manage admissions inquiries. Families of residents use the family view (tap "Family app" on the Today screen).
>
> All data you will see is fictional sample data. You can use the app without signing in: it opens in demo mode. The account above shows the same features against our demo organisation.
>
> Things to try: Today > "Talk to Evenline" simulates a phone call answered by the AI concierge; The Line lists conversations; Cases shows routed requests with SLA timers; "Family app" shows the family experience.
>
> Push notifications are used only for urgent operational alerts (emergency cases, conversations waiting too long). The app asks for permission only when the user turns notifications on.
>
> Accounts are created by each community's administrator, not in the app; there is no in-app sign-up. Users can ask for their account to be deleted through their community administrator or at https://mosesagentic.com/support/.
>
> The app does not provide medical advice. Clinical questions are routed to the community's nurse on duty.

**Attachment**: none needed. If asked for a demo video, record the steps above on a device.

## Other questions in App Store Connect

| Question | Answer |
|---|---|
| Export compliance | Uses encryption: exempt (HTTPS only). Already declared in the build: `ITSAppUsesNonExemptEncryption = NO`. |
| Advertising identifier (IDFA) | No |
| Sign in with Apple | Not required: no third-party or social login, accounts are issued by the employer/community. |
| Account deletion (5.1.1(v)) | Applies to apps that let users create accounts; Evenline accounts are issued by the community. Still offer a deletion path: the support URL now, and an in-app "Delete my account" request in the PWA's settings before 1.0 if possible. |
| Content rights | No third-party content |
| Regulated medical device | No |
| Kids category | No |

## Review risks and how the build handles them

- **4.2 Minimum functionality** (web wrapper): the console ships inside the binary and works offline, and uses
  native push, haptics, status bar, deep links and the Android back button. Keep the bundled mode (not
  `server.url`) for submission.
- **2.1 App completeness**: the reviewer must be able to reach every feature; demo mode plus the reviewer account
  cover that. Make sure the reviewer account works the day you submit.
- **5.1.1 Data collection**: push permission is requested in context, never at launch (the bridge never prompts
  on its own).
- **3.1.1 Payments**: no purchases or subscription upsell inside the app; subscriptions are sold B2B outside it.
  Do not link to pricing from inside the app.

## Release checklist

1. `npm run sync`, Xcode: bump Build, Archive, upload.
2. TestFlight: internal testers on at least one iPhone and one iPad; check push (production APNs for TestFlight),
   dark mode, rotation on iPad, deep link `evenline://cases`.
3. Fill in this page's fields, attach the build, screenshots, age rating, privacy label.
4. Submit for review; choose manual release for 1.0.
