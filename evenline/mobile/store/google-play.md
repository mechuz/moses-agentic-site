# Google Play Console: Family Concierge (Android)

Everything to fill in for the first release. Limits are Play Console's. Clear the "Family Concierge" trademark search
(SPEC) before publishing.

## Read first: which build goes where

The answers on this page must match the build you upload. Two switches in `package.json` decide what the build
does, and `npm run sync` keeps the native project in step with them:

```json
"evenline": { "liveSignIn": false, "appLinks": false }
```

**Today (`liveSignIn: false`): a demo build.** No sign-in. It opens with fictional sample data, and nothing leaves
the device: the console's Content Security Policy only allows `connect-src 'self'`, there is no analytics or crash
SDK, the app never asks for notification permission, and Firebase Cloud Messaging is configured not to create a
token at launch (`firebase_messaging_auto_init_enabled=false`; without `google-services.json` Firebase does not
start at all). `sync-web` refuses to build if the console could reach a server while `liveSignIn` is false.

- Ship it to **Internal testing** (up to 100 testers, no review) or **Closed testing** (prospects by email list or
  Google Group). Use the answers marked "this build" below.
- Hold **Production** until live sign-in ships: the listing, Data safety form and App access answers then change
  (see [When live sign-in ships](#when-live-sign-in-ships)).

## Before you start

- **Developer account**: publish from an **Organization** account for Moses Agentic (needs a D-U-N-S number).
  Personal accounts created after Nov 2023 must run a closed test with at least 12 testers for 14 days before
  production; organization accounts skip that.
- **Target API level**: Play requires new apps and app updates to target **Android 16 (API 36)** since
  31 Aug 2026 (the extension to 1 Nov 2026 has passed). This project targets **API 37** (Capacitor 9:
  `compileSdkVersion`/`targetSdkVersion` 37, `minSdkVersion` 26 = Android 8.0), so it is ahead of the rule. Check
  Play Console's policy status page before each upload; the floor rises each August.
- **Package name**: `com.mosesagentic.familyconcierge` (permanent once uploaded).
- **Signing**: Play App Signing with your upload key (README > Signing and release > Android). Release builds are
  shrunk with R8.

## Main store listing

| Field | Value |
|---|---|
| App name (30) | **Family Concierge** |
| Short description (80) | **Every call, case and referral for your senior care community, answered 24/7.** (76) |
| App category | Application > **Business** |
| Tags (up to 5) | Business, Productivity, Communication, CRM, Customer support *(pick the closest from Play's tag list)* |
| Email | the Family Concierge support address on call |
| Website | https://mosesagentic.com/concierge/ |
| Privacy policy | https://mosesagentic.com/concierge/privacy.html |

**Full description** (4,000). Written for what the app shows; the last two paragraphs change when live sign-in
ships.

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
> No ads, no tracking, no third-party analytics. Nothing is kept in Android backups. This version runs on fictional sample data, and nothing you do in it leaves your device.
>
> Explore every screen with a fictional senior care operator: no account needed. Made by Moses Agentic.

When live sign-in ships, replace the last two paragraphs with:

> PRIVATE BY DESIGN
> Role-based access, encryption in transit and at rest, a full audit log, and a BAA for every customer. No ads, no tracking, no third-party analytics. Nothing is kept in Android backups.
>
> Sign in with the account your community gives you. Made by Moses Agentic.

### Category: Business, not Medical

Same reasoning as the App Store (see `app-store.md`): Family Concierge is B2B operations and communication software for
care providers. It does not diagnose, treat or advise, so the **Medical** category (and the extra scrutiny and
user expectations that come with it) does not fit; buyers look for it among business tools. The health-related
data the live service handles is declared in the Health apps declaration and the live Data safety answers below,
which are independent of the category.

### Graphics

| Asset | Spec | File |
|---|---|---|
| App icon | 512 x 512, 32-bit PNG, max 1 MB, full square (Play applies the mask) | `store/graphics/play-icon-512.png` |
| Feature graphic | **1024 x 500**, JPG or 24-bit PNG (no alpha), required | `store/graphics/play-feature-1024x500.png` |
| Phone screenshots | **2–8**, PNG/JPEG, each side 320–3840 px, long side at most 2x the short side. For promotion eligibility: at least 4 at 1080 px or more (9:16 portrait) | `store/screenshots/android/` (1080 x 1920) |
| 7" tablet screenshots | optional, up to 8 | (use `android-tab/` or add a 7" size) |
| 10" tablet screenshots | optional but recommended (the console has a tablet layout), up to 8 | `store/screenshots/android-tab/` (1600 x 2560) |
| Video | optional YouTube URL | |

Screenshots are generated by `node scripts/store-screenshots.cjs` after `npm run sync:web`; regenerate right
before submitting so they match the current console. Every name, building and number in them is fictional.

## App content (Policy > App content)

### Privacy policy
https://mosesagentic.com/concierge/privacy.html (covers the Android app: data per account, push tokens, no
analytics or crash SDKs, nothing in Android backups, deletion).

### App access
This build: **All functionality in my app is available without any access restrictions.** No sign-in; opens with
fictional sample data.

Optional note for reviewers (Play shows it with the app):
> No sign-in: the app opens with fictional sample data (a fictional operator, residents and phone numbers), and nothing you do leaves the device. Try Today > "Talk to Family Concierge" (simulated call), Line > Waiting > Take over, Cases, Leads (Admissions on tablets), and More > Family app preview (in the sidebar on tablets). Account deletion: Settings > Account > Request account deletion (on a phone: More > Account); family app: Account > Delete my account.

### Ads
No, the app does not contain ads.

### Content rating (IARC questionnaire)

| Question | Answer |
|---|---|
| Category | **All other app types** (utility, productivity, communication or other) |
| Violence, fear, sexuality, language, controlled substances, crude humour | No to all |
| Gambling, simulated gambling | No |
| Does the app let users interact or exchange content? | This build: **No** (conversations are simulated on the device). Live build: **Yes**, messaging between a care community's staff and residents' families; retake the questionnaire then. |
| Is the interaction moderated / limited? | Live build: limited to members of the same community (invited by the administrator); not public |
| Does the app share the user's current location? | No |
| Does the app allow purchases of digital goods? | No |
| Is it a web browser or search engine? | No |
| Is it primarily news or educational? | No |

Expected rating: **Everyone / PEGI 3 / USK 0** (live build adds the interactive element **"Users Interact"**).

### Target audience and content
- Target age groups: **18 and over** only.
- Not designed to appeal to children; no child-directed content. (Choosing only 18+ also keeps it out of the
  Families policy.)

### News app
No.

### Health apps declaration
Family Concierge is software for care-provider operations. Declare:
- **Medical > Healthcare services and management** (care-provider operations: requests, case routing, admissions,
  family communication). Do **not** select clinical decision support, disease management or medical device.
- No health-research or Health Connect data.

### Financial features, government apps, gambling
None / No / No.

### Data safety

**This build (`liveSignIn: false`): No data collected.**

| Question | Answer |
|---|---|
| Does your app collect or share any of the required user data types? | **No** |

The store listing then shows **No data collected** and **No data shared with third parties**. Why that is true: the
bundled console runs on fictional sample data and its CSP allows requests only to the app itself
(`connect-src 'self'`); app preferences stay in the app's private storage and are excluded from backups and device
transfer (`allowBackup=false`, data-extraction rules); no analytics, ads or crash SDKs; no push token is ever
created (the app never registers, and FCM auto-init is off). Links to the support, privacy and security pages open
in the browser.

**Delete account URL** (Data safety > Data deletion, and Play's account deletion requirement):
`https://mosesagentic.com/concierge/support.html#delete-account`

Play requires this web link for apps that let users create accounts in the app. Family Concierge accounts are created by
each community's administrator, so the requirement does not strictly apply, but give it anyway: it is the same path
the live build needs. The page meets Play's rules for the link: it names Family Concierge (the listing name) and Moses
Agentic, shows the steps prominently, works without the app (email route), and says which data is deleted and which
is kept and for how long:

- **In the app** (two steps, can be cancelled until completed):
  - Staff: **Settings > Account > Request account deletion** (on a phone: More > Account).
  - Family members: family app > **Account** > **Delete my account**.
- **On the web**: email welcome@mosesagentic.com from the account's address, subject "Delete my Family Concierge account".
- **Within 30 days** the community administrator completes it; the person gets an email when it is done.
- **Deleted**: sign-in, profile, contact details, notification settings, device push tokens and, for family
  members, the passcode.
- **Kept**, because care communities must keep them by law: messages and call transcripts about a resident's
  care, requests and concerns raised, grievance and incident records, and the audit trail, for as long as the law
  requires under the community's retention schedule.

In this build the in-app request stays on the device (it is sample data); on the live service it goes to the
administrator.

### When live sign-in ships

Set `"liveSignIn": true`, run `npm run sync`, then:

- **App access**: **All or some functionality is restricted**. Add a reviewer account on a demo organisation
  (fictional residents only): `appreview@mosesagentic.com`, password entered in Play Console only (never in git).
  Check it signs in the day you submit.
- **Content rating**: retake the questionnaire ("Users Interact").
- **Data safety overview**:

| Question | Answer |
|---|---|
| Does your app collect or share any of the required user data types? | **Yes** |
| Is all of the user data collected by your app encrypted in transit? | **Yes** (HTTPS/TLS only; cleartext disabled) |
| Do you provide a way for users to request that their data is deleted? | **Yes**: in the app (above) and at the Delete account URL |
| Data shared with third parties? | **No** (processors acting on Family Concierge's behalf, such as hosting and SMS/voice carriers, are not "sharing" under Play's definitions) |

**Data types collected** (all: collected, not shared, processed not ephemerally, **required**, purpose
**App functionality**; "Account management" where noted)

| Category | Type | Purposes |
|---|---|---|
| Personal info | Name | App functionality, Account management |
| Personal info | Email address | App functionality, Account management |
| Personal info | Phone number | App functionality |
| Personal info | User IDs | App functionality, Account management |
| Health and fitness | Health info (care needs and requests about residents) | App functionality |
| Messages | Other in-app messages | App functionality |
| App activity | Other user-generated content (case notes, requests) | App functionality |
| App activity | App interactions (audit log of who did what, a compliance requirement) | App functionality |
| Device or other IDs | Device or other IDs (FCM push token, once users can turn notifications on) | App functionality |

Not collected: location, financial info, contacts, calendar, photos/videos, audio files, files and docs, web
browsing, app info and performance (no crash/diagnostics SDK), installed apps.

### Permissions in the build

From the merged manifest of the release build (`aapt2 dump permissions`):

| Permission | Why |
|---|---|
| `INTERNET`, `ACCESS_NETWORK_STATE` | WebView and, in the live build, the Family Concierge backend. |
| `POST_NOTIFICATIONS` (Android 13+) | Declared for operational alerts. Never requested in this build; the live build asks only when the user turns notifications on. |
| `VIBRATE` | Haptic feedback. |
| `WAKE_LOCK`, `com.google.android.c2dm.permission.RECEIVE` | Added by Firebase Cloud Messaging (push delivery, when configured). |
| `com.mosesagentic.familyconcierge.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION` | Added by AndroidX; signature-level, internal to the app. |

No sensitive or restricted permissions (no location, SMS, call log, contacts, accessibility, all-files access),
so no permission declaration forms are needed.

## Notification channels (once push is configured)

The app creates these when Android push is on (`android/app/google-services.json` present at `npm run sync`).
Users see them in Android settings.

| Channel id | Name | Importance |
|---|---|---|
| `p1` | Emergencies (severity 5) | Max (heads-up, sound, vibration) |
| `line` | The Line | High |
| `updates` | Updates | Default |

The server picks the channel with `android.notification.channel_id`; `line` is the default.

## Release

1. `EVENLINE_BUILD_NUMBER=<n> npm run bundle:android` -> upload `app-release.aab` to **Internal testing**.
2. Install from the internal test link on a couple of devices (Android 8, Android 15 or 16 for edge-to-edge, a
   tablet). Check the system bars on light and dark screens, the back button, deep link `evenline://cases`, the
   deletion sheet, links opening in the browser, dark mode.
3. Closed testing for prospects. **Production** only with the live build, with a staged rollout (20% -> 100%).
4. Release name: `1.0.0 (n)`. Release notes (500 per language): "First release of Family Concierge for Android."
5. App Links are off (`appLinks: false`, no `autoVerify` filter). To turn them on: publish
   `https://mosesagentic.com/.well-known/assetlinks.json` with the Play App Signing certificate first (README),
   then set `"appLinks": true` and `npm run sync`.
