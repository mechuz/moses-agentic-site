# Chrome Web Store listing: Family Concierge

Copy for the Chrome Web Store developer dashboard. Character limits are noted where the store enforces them.

## Store listing tab

**Name** (max 75)
Family Concierge

**Summary / short description** (max 132; shown in search and on the tile)
Your senior-care line, beside every tab: live queue, SLA timers, referral capture and quick case logging.
*(105 characters. Same text as `description` in manifest.json.)*

**Category**
Productivity > Workflow & Planning *(the store's current tree; on the older tree pick "Productivity")*

**Language**
English (United States)

**Detailed description** (max 16,000)

> Family Concierge answers every call, text, chat and referral for senior living and care communities, 24/7, with a human always one step away. The Family Concierge extension brings that line into the browser where your admissions and front-desk team already work: hospital referral portals, email and the EHR.
>
> THE LINE, BESIDE EVERY TAB
> • See who is waiting for a person right now: phone, text, web chat, family app or email.
> • Each conversation shows the caller, how they are related to the resident, and Family Concierge's one-line summary.
> • SLA timers count up as people wait and turn amber, then red, before a hand-off is late.
> • Open cases, open emergencies (severity 5) and today's new inquiries at a glance. Open any of them in Family Concierge in one click.
>
> CAPTURE A REFERRAL WITHOUT RETYPING IT
> • Select the text of a hospital discharge referral or an inquiry email, right-click, and choose "Capture referral with Family Concierge". Or press Alt+Shift+L.
> • Family Concierge reads the name, age, phone number, care need, payer, discharge date and referrer, and shows them in a form you can check and edit.
> • Save it as a lead and it lands in your admissions pipeline with the source attached, ready for the first call back.
>
> LOG A CALL AS A CASE
> • Caller, reason, department and severity (5 Emergency down to 1 Minor): four fields, one click.
> • The case is routed to that department with the right due time (severity 5 Emergency: 15 minutes; severity 1 Minor: 5 days).
> • For a severity 5 Emergency, Family Concierge shows the emergency steps first: 911 if life-threatening, then call the charge nurse. Saving it alerts the department by text and push, and the panel tells you plainly what was sent, or that no one could be alerted.
>
> EMERGENCY ALERTS AND A BADGE YOU CAN TRUST
> • The toolbar badge shows how many people are waiting, and turns red when there is an emergency or a late hand-off.
> • A desktop alert for every new severity 5 (Emergency) case while Chrome is open, even with the panel closed. Family Concierge checks every minute, and the alert stays on screen until you open or dismiss it.
> • If Family Concierge can't update (no connection, or your sign-in ended), the badge shows a red "!" with the time of the last update, and one alert tells you what to do. Silence never looks like all clear.
> • Alerts leave out names and details unless you turn them on, so nothing sensitive pops up on a shared screen.
>
> TRY IT RIGHT AWAY
> The extension opens with fictional buildings, families and referrals, so you can try every feature first. When you are ready, sign in with your Family Concierge work email and a one-time code, and choose your building.
>
> BUILT FOR PHI
> • Reads a page only when you ask, and only the tab you are on. The text is read in your browser; only what you save is sent.
> • Talks only to your Family Concierge account. No analytics, no ads, no third-party code.
> • Your sign-in stays in memory and ends when Chrome closes, unless you choose to stay signed in on your own computer.
> • Works in light and dark mode, and at any side panel width.
>
> Family Concierge is made by Moses Agentic. Learn more at https://mosesagentic.com/concierge/

**Screenshots** (1280x800, up to 5; in `store/`)
1. `screenshot-1-line.png`: The Line beside an inbox
2. `screenshot-2-capture.png`: Referral captured from a referral portal, ready to save
3. `screenshot-3-logcall.png`: Log a call as a case
4. `screenshot-4-p1.png`: emergency (severity 5) alert and red badge
5. `screenshot-5-dark.png`: Dark mode

**Small promo tile** (440x280): `store/promo-small-440x280.png`
**Marquee promo tile** (1400x560): `store/promo-marquee-1400x560.png`
**Store icon** (128x128): `icons/icon-128.png`

**Official URL**: https://mosesagentic.com (verify the domain in Search Console and link it to the publisher account)
**Homepage URL**: https://mosesagentic.com/concierge/
**Support URL**: https://mosesagentic.com/concierge/support.html
**Account deletion URL**: https://mosesagentic.com/concierge/support.html#delete-account (also linked from Options > Account)

**Mature content**: No.

## Privacy practices tab

**Single purpose** (required)
Family Concierge shows a senior-care community's live call and message queue in the Chrome side panel and lets staff save referrals and phone calls from the browser into their Family Concierge account.

**Permission justifications**

| Permission | Justification (paste into the dashboard) |
|---|---|
| `sidePanel` | The extension's main interface is a side panel showing the live Line queue, referral capture and call logging next to the page the user is working on. |
| `storage` | Saves the user's settings (building, notification preferences, theme), the fictional sample data used before sign-in, and the latest queue snapshot so the panel opens instantly. `storage.session` (memory only) holds the sign-in session and briefly holds captured page text while it is handed to the panel. If the user turns on "Stay signed in on this computer", the session is also kept in `storage.local`. |
| `alarms` | Checks the Line for new waiting conversations and emergency (severity 5) cases every minute (configurable) so the badge and alerts stay current while the panel is closed. |
| `notifications` | Shows a desktop alert when a new severity 5 (Emergency) case opens, when the user's sign-in has ended, and when the extension has been unable to update for several checks; optionally when a conversation waits past its SLA. Details are hidden unless the user opts in. |
| `contextMenus` | Adds "Capture referral with Family Concierge" and "Log a call with this text" (on selected text) and "Capture referral from this page" (on pages) to the right-click menu. |
| `activeTab` | Reads the selected text, or the text of the current page, only after the user right-clicks "Capture referral", presses the shortcut, or clicks "Read this page", so the referral fields can be filled in. |
| `scripting` | Runs a one-time function in the active tab, after one of those user actions, to read the selection or page text. No persistent content scripts. |
| Optional host permission `https://*/*` (and `http://localhost/*`, `http://127.0.0.1/*` for development) | Requested at runtime, when the user signs in, for exactly one origin: the Family Concierge server their account lives on. The extension has no site access before that and never asks for any other site; reading pages uses activeTab only. Signing out gives the access back. A pattern is listed because the server address differs between Family Concierge deployments. |

**Remote code**: No, I am not using remote code. All JavaScript is in the package; the extension loads no external scripts, fonts, or `eval`.

**Data usage** (what the extension collects, per the dashboard checkboxes)

| Category | Collected? | Notes |
|---|---|---|
| Personally identifiable information | Yes | Names, phone numbers and ages of referred people or callers, only when the user saves a referral or logs a call. The user's own work email, to sign in. Sent only to the user's Family Concierge account. |
| Health information | Yes | Care needs, payer and discharge dates in referrals the user chooses to save, and the reason for a call the user logs. Sent only to the user's Family Concierge account. |
| Financial and payment information | No | Payer type only (e.g. Medicare), no payment data. |
| Authentication information | Yes | The user's Family Concierge sign-in session (an access token and a refresh token from Family Concierge's sign-in service). Kept in memory (`chrome.storage.session`) by default, or in the Chrome profile if the user turns on "Stay signed in on this computer". Sent only to the Family Concierge server; revoked and deleted at sign-out. |
| Personal communications | Yes | Conversation summaries shown in the queue are fetched from the user's Family Concierge account. Only the latest snapshot is kept, and it is removed when the sign-in ends. |
| Location | No | |
| Web history | No | |
| User activity | No | No analytics, clicks or keystrokes are recorded. |
| Website content | Yes | Text of the selected area or current page, only when the user asks to capture a referral; parsed locally, and only the fields the user saves are sent. |

**Certifications** (all three must be ticked):
- I do not sell or transfer user data to third parties, outside of the approved use cases.
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

**Privacy policy URL**: https://mosesagentic.com/concierge/privacy.html
The Family Concierge Privacy Policy names the extension ("The apps and the extension" section,
https://mosesagentic.com/concierge/privacy.html#apps): what it reads (only on request), where data goes (the customer's
Family Concierge account only), how the sign-in session is stored, no analytics or remote code. It carries the Chrome Web
Store Limited Use statement at https://mosesagentic.com/concierge/privacy.html#limited-use. Family Concierge's BAA covers PHI
handled in the customer's account. Options links to the policy, support and account deletion pages.

## Distribution tab

- **Visibility**: start as **Unlisted** (customers install from a link) or **Private** to trusted testers / a
  Google Workspace domain; switch to Public once the release build has Family Concierge's server built in (`DEFAULT_API`
  in `lib/config.js`) and sign-in has been tested against production.
- **Regions**: United States (expand as Family Concierge does).
- **Pricing**: Free (requires a Family Concierge subscription for live data; sample data works without one).

## Review notes (Test instructions field)

> No account is needed to review. The extension starts with fictional sample data.
> 1. Click the toolbar icon: the side panel shows the Line queue with SLA timers.
> 2. Select any paragraph of text on a page that includes a name and phone number, right-click > "Capture referral with Family Concierge". The Capture tab opens with the fields filled in; click "Save as lead".
> 3. Open the "Log call" tab, fill in a caller and reason, click "Create case". With sample data the confirmation says that no one was alerted.
> 4. Options > Demo > "Simulate an emergency case" shows the emergency alert and red badge.
> Signing in (Options > Account) needs an invited Family Concierge account: it emails a one-time code, and only then does Chrome ask for access to the Family Concierge server, the one site the extension talks to. A reviewer account on a staging server can be provided on request.
