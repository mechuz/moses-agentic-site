# App Store Connect: Family Concierge (iOS / iPadOS)

Everything to paste into App Store Connect. Limits are App Store Connect's. "Family Concierge" is a working name with the
trademark search pending (SPEC); clear it before the name is reserved here.

## Read first: which build goes where

The answers on this page must match the build you upload. Two switches in `package.json` decide what the build
does, and `npm run sync` keeps the native projects in step with them:

```json
"evenline": { "liveSignIn": false, "appLinks": false }
```

**Today (`liveSignIn: false`): a demo build.** No sign-in. It opens with fictional sample data (a fictional
operator, residents and phone numbers), and nothing leaves the device: the console's Content Security Policy only
allows `connect-src 'self'`, there is no analytics or crash SDK, and it never asks for notification permission.
`sync-web` refuses to build if the console could reach a server while `liveSignIn` is false.

- Ship it through **TestFlight**: internal testers, and external testers (prospects, a public link) after Beta App
  Review. Use the [TestFlight](#testflight-demo-build) answers below.
- **Do not submit it for App Store review.** Guideline 2.2 sends demos to TestFlight, and a demo-only wrapper of a
  web console invites a 4.2 (minimum functionality) rejection.

**Later (`liveSignIn: true`): the App Store release.** Staff and families sign in with the account their community
gives them. Switch the privacy answers to [When live sign-in ships](#when-live-sign-in-ships) and set up the reviewer
account there. `patch-native` then declares the collected data in `PrivacyInfo.xcprivacy` as well.

## App information

| Field | Value |
|---|---|
| Name (30) | **Family Concierge** |
| Subtitle (30) | **The line that never sleeps** (26) |
| Bundle ID | `com.mosesagentic.familyconcierge` |
| SKU | `family-concierge-ios` |
| Primary language | English (U.S.) |
| Primary category | **Business** |
| Secondary category | Productivity |
| Content rights | Does not contain, show or access third-party content |
| Age rating | see below (expected 4+) |
| Price | Free. Communities subscribe to Family Concierge directly; nothing is sold in the app. |
| Availability | United States first |

### Category: Business, not Medical

Recommend **Business** (secondary **Productivity**):

- **What the app is.** Family Concierge is operations and communication software for senior care businesses: a call and
  message queue, routed cases with response-time targets, an admissions pipeline, staffing call-offs, family
  updates. Its buyers and main users are the operator's staff, and it is sold per building, B2B.
- **What it is not.** It does not diagnose, treat, monitor vitals or give medical advice; the concierge rules
  forbid clinical advice and hand clinical questions to the nurse on duty (SPEC §5). Apple's Medical category is
  for apps with medical content and functionality, and App Review checks those under guideline 1.4.1 (accuracy
  claims, regulatory clearance, citations). Listing Family Concierge there invites that review for features it does not
  have, and puts it next to symptom checkers and medical references, where buyers do not look for it.
- **Where buyers look.** Administrators and admissions directors expect it next to other business tools
  (CRMs, scheduling, answering services). Families install it because their community sends an invite link, not
  through category browsing.
- **Fit with privacy answers.** Declaring Health data in the privacy label (live build) is about the data handled,
  not the category; it does not require the Medical category.

## Version information

**Promotional text** (170, can change without a new build)
> Every call, text and referral for your senior care community, answered in seconds, 24/7. See who is waiting, act on emergencies first, and keep families in the loop.

*(165 characters)*

**Description** (4,000). Written for what the app shows; the last two paragraphs change when live sign-in ships.

> Family Concierge answers every call, text, web chat, family message and referral for your senior living or care community, around the clock, with a person always one step away. The Family Concierge app puts that line in your pocket.
>
> THE LINE
> See every conversation as it happens: who is calling, how they are related to the resident, and a one-line summary of what they need. See who is waiting and for how long, and take over any conversation in one tap.
>
> CASES WITH A CLOCK
> Every request and concern becomes a case routed to the right department, with an owner and a response-time target. Severity 5 emergencies come first, with the emergency steps on screen. Mark a concern as a grievance and it moves into the grievance log, ready for surveyors.
>
> ADMISSIONS
> Inquiries and hospital referrals land in your pipeline with their source, so you can see speed to lead, book tours and follow up the same day.
>
> STAFFING
> Call-offs are taken, logged and covered: Family Concierge texts your replacement list in order and tells the scheduler when the shift is filled.
>
> FAMILIES
> Families get their own view of the app: message the community, follow their requests, see updates and events.
>
> FOR EVERY KIND OF SENIOR CARE
> Skilled nursing, assisted living, memory care, CCRC, home care, hospice and adult day, each with its own departments, vocabulary and admissions stages.
>
> PRIVATE BY DESIGN
> No ads, no tracking, no third-party analytics. This version runs on fictional sample data, and nothing you do in it leaves your device.
>
> Explore every screen with a fictional senior care operator: no account needed. Made by Moses Agentic.

When live sign-in ships, replace the last two paragraphs with:

> PRIVATE BY DESIGN
> Role-based access, encryption in transit and at rest, a full audit log, and a BAA for every customer. No ads, no tracking, no third-party analytics.
>
> Sign in with the account your community gives you. Made by Moses Agentic.

**Keywords** (100, comma-separated, no spaces after commas; do not repeat name/subtitle words)
`senior living,assisted living,nursing home,memory care,hospice,home care,answering,admissions,CRM` (97)

| URL | Value |
|---|---|
| Support URL | https://mosesagentic.com/concierge/support.html |
| Marketing URL | https://mosesagentic.com/concierge/ |
| Privacy Policy URL | https://mosesagentic.com/concierge/privacy.html (covers the iPhone and Android apps, push tokens, deletion) |
| Copyright | 2026 Moses Agentic |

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
The Line (dark). Screenshots must show the real app; captions on a coloured frame are allowed. Every name, building
and number in them is fictional sample data.

App icon: the 1024 x 1024 icon comes from the build (`Assets.xcassets/AppIcon`), opaque RGB, no rounded corners.

## Age rating

Answer App Store Connect's questionnaire as follows. Expected result **4+**; accept whatever rating the
questionnaire computes rather than adjusting answers.

| Question | Answer |
|---|---|
| Parental controls | No |
| Age assurance | No |
| Unrestricted web access | No (support, privacy and security pages open in Safari; no in-app browser) |
| User-generated content | No public UGC. Content is private to a care community's staff and its verified families. |
| Messaging and chat | Demo build: **No** (conversations are simulated on the device). Live build: **Yes**: families and staff of the same community message each other; no contact with strangers. |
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

### This build (`liveSignIn: false`): Data Not Collected

**Do you or your third-party partners collect data from this app?** **No** -> the label reads **Data Not
Collected**.

Why that is true for this build: the console is bundled in the app and runs on fictional sample data; its CSP
allows network requests only to the app itself (`connect-src 'self'`), so nothing is sent to Moses Agentic or anyone
else. The theme setting is kept in UserDefaults through `@capacitor/preferences`, on the device only. No analytics,
advertising or crash-reporting SDK is in the app. The app never asks for notification permission, so no push token
exists. Links to the support, privacy and security pages open in Safari.

`PrivacyInfo.xcprivacy` (generated by `patch-native`, in Copy Bundle Resources) says the same: no tracking, no
tracking domains, no collected data, and one required-reason API: **UserDefaults, reason CA92.1** (data read and
written only by the app). Capacitor's own privacy manifest declares no required-reason APIs; the other plugins
(App, Haptics, Push Notifications, Splash Screen) use none.

### When live sign-in ships

Set `"liveSignIn": true`, run `npm run sync` (the privacy manifest then lists the types below), and answer:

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
line. Device ID covers the push token once the app lets users turn notifications on. **Tracking: No** (no data is
linked with third-party data for advertising, and no data broker sharing), so no App Tracking Transparency prompt.

Reviewer account for the live build: create `appreview@mosesagentic.com` on a demo organisation with fictional
residents only (Supabase Auth), set its password in App Store Connect only (never in git), and check it signs in on
the day you submit. Then set **Sign-in required: Yes** and add a line to the notes below.

## TestFlight (demo build)

**Test information** (TestFlight > Test Information):

| Field | Value |
|---|---|
| Beta App Description | Family Concierge for senior living and care teams: the 24/7 line, cases, admissions and the family view, with fictional sample data. No sign-in. |
| Feedback email | the Family Concierge support address on call |
| Marketing URL | https://mosesagentic.com/concierge/ |
| Privacy Policy URL | https://mosesagentic.com/concierge/privacy.html |
| Sign-in required | **No** |

**What to Test**
> Explore Family Concierge with a fictional senior care operator. Try Today > "Talk to Family Concierge", open the Line and take over a waiting conversation, and open the Family app preview from More.

## App Review information

**Sign-in required: No.** No sign-in; opens with fictional sample data. (Beta App Review for external TestFlight
testers uses the same answers.)

| Field | Value |
|---|---|
| Contact | Moses Agentic: name, phone and email of the person on call during review |
| Demo account | Not needed |

**Notes for the reviewer** (paste into App Review Information > Notes):

> Family Concierge is a B2B operations app for senior living and care communities (assisted living, nursing homes, memory care, home care, hospice). Staff use it to see and answer the community's 24/7 phone, text and chat line, handle cases with response-time targets, and manage admissions inquiries. Families of residents have their own view.
>
> No sign-in: the app opens with fictional sample data (a fictional operator, its residents, families and phone numbers). Nothing you do leaves the device.
>
> Things to try: Today > "Talk to Family Concierge" simulates a phone call answered by the AI concierge. Line lists conversations; choose Waiting to see who is waiting and for how long, open one and tap Take over. Cases shows routed requests with response-time targets. Leads (Admissions in the iPad sidebar) shows admissions inquiries and referrals. More > Family app preview shows the family experience.
>
> Account deletion: staff use Settings > Account > Request account deletion (on iPhone: More > Account; on iPad also Account & privacy in the sidebar). Family members use Account > Delete my account at the bottom of the family app. Both take two steps and can be cancelled. In this build the request stays on the device; on the live service the community administrator completes it within 30 days. Web route: https://mosesagentic.com/concierge/support.html#delete-account
>
> The app does not provide medical advice. Clinical questions are routed to the community's nurse on duty.

**Attachment**: none needed. If asked for a demo video, record the steps above on a device.

## Account deletion (guideline 5.1.1(v))

Accounts are created by each community's administrator, not in the app, so 5.1.1(v) does not strictly apply. The
app offers deletion anyway, in the app and on the web:

| Who | In the app | What happens |
|---|---|---|
| Staff | **Settings > Account > Request account deletion** (iPhone: More > Account) | Two-step sheet: what is deleted, what the community must keep, optional reason, confirm. A banner shows the due date, with **Cancel request**. |
| Family members | Family app > **Account** > **Delete my account** | Same sheet, plus "reply STOP to stop texts right away". |

The community administrator completes the request **within 30 days** and the person gets an email when it is done.
Deleted: sign-in, profile, contact details, notification settings, device push tokens and, for family members, the
passcode. Kept, because care communities must keep them by law: messages and call transcripts about a resident's
care, requests and concerns raised, grievance and incident records, and the audit trail. Web route (no app
needed): https://mosesagentic.com/concierge/support.html#delete-account (email from the account's address).

## Other questions in App Store Connect

| Question | Answer |
|---|---|
| Export compliance | Uses encryption: exempt (HTTPS only). Already declared in the build: `ITSAppUsesNonExemptEncryption = NO`. |
| Advertising identifier (IDFA) | No |
| Sign in with Apple | Not required: no third-party or social login; accounts are issued by the employer or community. |
| Content rights | No third-party content |
| Regulated medical device | No |
| Kids category | No |

## Review risks and how the build handles them

- **2.2 Beta testing**: the demo build is TestFlight-only (see "Read first").
- **4.2 Minimum functionality** (web wrapper): the console ships inside the binary and works offline, with the
  Android back button, haptics, system bars that follow the page, the `evenline://` scheme and a native splash. The
  strong case for 4.2 is the live build (real data, a signed-in team); keep the bundled mode (not `server.url`).
- **2.1 App completeness**: every screen is reachable without an account; deletion is reachable in two taps.
- **2.3.1 Accurate metadata**: the description promises only what the build shows. No push notification claims
  until the console has a notifications switch that calls `EvenlineNative.push.enable()`.
- **5.1.1 Data collection**: this build collects nothing (above). The live build asks for notification permission
  only when the user turns notifications on; the bridge never prompts by itself.
- **3.1.1 / 3.1.3(c) Payments**: Family Concierge is sold to organisations for their staff (3.1.3(c), enterprise
  services), and the app has no purchase flow, price list or upsell. In-app links go to the support, privacy and
  security pages, not to the marketing home or pricing. Those pages carry the site's standard navigation, which is
  fine for a B2B service; do not add a "buy" or pricing call to action inside the app.

## Release checklist

1. Xcode 27 or later on macOS (Capacitor 9's minimum; App Store Connect has required the iOS 26 SDK since
   28 Apr 2026). `npm run sync`, Xcode: bump Build, Archive, upload.
2. TestFlight: internal testers on at least one iPhone and one iPad; dark mode, rotation on iPad, deep link
   `evenline://cases`, the deletion sheet, Safari opening for support/privacy links.
3. External TestFlight group with the test information above; Beta App Review.
4. App Store review only with the live build: switch the privacy answers, add the reviewer account, attach the
   build, screenshots, age rating; choose manual release for 1.0.
