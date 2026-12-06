# Chrome Web Store listing: Evenline

Copy for the Chrome Web Store developer dashboard. Character limits are noted where the store enforces them.

## Store listing tab

**Name** (max 75)
Evenline

**Summary / short description** (max 132; shown in search and on the tile)
Your senior-care line, beside every tab: live queue, SLA timers, referral capture and quick case logging.
*(105 characters. Same text as `description` in manifest.json.)*

**Category**
Productivity > Workflow & Planning *(the store's current tree; on the older tree pick "Productivity")*

**Language**
English (United States)

**Detailed description** (max 16,000)

> Evenline answers every call, text, chat and referral for senior living and care communities, 24/7, with a human always one step away. The Evenline extension brings that line into the browser where your admissions and front-desk team already work: hospital referral portals, email and the EHR.
>
> THE LINE, BESIDE EVERY TAB
> • See who is waiting right now: phone, text, web chat, family app or email.
> • Each conversation shows the caller, how they are related to the resident, and Evenline's one-line summary.
> • SLA timers count up as people wait and turn amber, then red, before a hand-off is late.
> • Open cases and today's new inquiries at a glance. Tap any conversation to pick it up in Evenline.
>
> CAPTURE A REFERRAL IN SECONDS
> • Select the text of a hospital discharge referral or an inquiry email, right-click, and choose "Capture referral with Evenline". Or press Alt+Shift+L.
> • Evenline reads the name, age, phone number, care need, payer and discharge date, and shows them in a form you can check and edit.
> • Save it as a lead and it lands in your admissions pipeline with the source attached. Speed-to-lead starts now, not when someone retypes it.
>
> LOG A CALL AS A CASE
> • Caller, reason, department and priority: four fields, one click.
> • The case is routed to the department with the right SLA clock (P1 15 minutes up to P4 three days).
> • P1 reminds you of the emergency steps: 911 if life-threatening, then the charge nurse.
>
> NEVER MISS A P1
> • The toolbar badge shows how many people are waiting, and turns red when there is an emergency or a late hand-off.
> • A desktop alert for every new P1 case, kept on screen until you act.
> • Alerts leave out names and details unless you turn them on, so nothing sensitive pops up on a shared screen.
>
> TRY IT RIGHT AWAY
> The extension opens in demo mode with fictional buildings, families and referrals, so you can try every feature before connecting. When you are ready, connect your Evenline account in Options and choose your building.
>
> BUILT FOR PHI
> • Reads a page only when you ask, and only the tab you are on.
> • Talks only to your Evenline account. No analytics, no ads, no third-party code.
> • Works in light and dark mode, and at any side panel width.
>
> Evenline is made by Moses Agentic. Learn more at https://mosesagentic.com/evenline/

**Screenshots** (1280x800, up to 5; in `store/`)
1. `screenshot-1-line.png`: The Line beside a referral portal
2. `screenshot-2-capture.png`: Referral captured from the page, ready to save
3. `screenshot-3-logcall.png`: Log a call as a case
4. `screenshot-4-p1.png`: P1 alert and red badge
5. `screenshot-5-dark.png`: Dark mode

**Small promo tile** (440x280): `store/promo-small-440x280.png`
**Marquee promo tile** (1400x560): `store/promo-marquee-1400x560.png`
**Store icon** (128x128): `icons/icon-128.png`

**Official URL**: https://mosesagentic.com (verify the domain in Search Console and link it to the publisher account)
**Homepage URL**: https://mosesagentic.com/evenline/
**Support URL**: https://mosesagentic.com/support/

**Mature content**: No.

## Privacy practices tab

**Single purpose** (required)
Evenline shows a senior-care community's live call and message queue in the Chrome side panel and lets staff save referrals and phone calls from the browser into their Evenline account.

**Permission justifications**

| Permission | Justification (paste into the dashboard) |
|---|---|
| `sidePanel` | The extension's main interface is a side panel showing the live Line queue, referral capture and call logging next to the page the user is working on. |
| `storage` | Saves the user's settings (API URL, building, notification preferences, theme), the demo data used before an account is connected, and the latest queue snapshot so the panel opens instantly. `storage.session` briefly holds captured page text while it is handed to the panel. |
| `alarms` | Checks the Line for new waiting conversations and P1 cases every minute (configurable) so the badge and alerts stay current while the panel is closed. |
| `notifications` | Shows a desktop alert when a new P1 (emergency) case opens, and optionally when a conversation waits past its SLA. Details are hidden unless the user opts in. |
| `contextMenus` | Adds "Capture referral with Evenline" and "Log a call with this text" (on selected text) and "Capture referral from this page" (on pages) to the right-click menu. |
| `activeTab` | Reads the selected text, or the text of the current page, only after the user right-clicks "Capture referral", presses the shortcut, or clicks "Read this page", so the referral fields can be filled in. |
| `scripting` | Runs a one-time function in the active tab, after one of those user actions, to read the selection or page text. No persistent content scripts. |
| Optional host permission `https://*/*` (and `http://localhost/*`, `http://127.0.0.1/*` for development) | Requested at runtime for one origin only: the Evenline API address the user types in Options > Connect. The extension has no site access until the user grants it. A pattern is needed because each customer's API address is different. |

**Remote code**: No, I am not using remote code. All JavaScript is in the package; the extension loads no external scripts, fonts, or `eval`.

**Data usage** (what the extension collects, per the dashboard checkboxes)

| Category | Collected? | Notes |
|---|---|---|
| Personally identifiable information | Yes | Names, phone numbers and ages of referred people or callers, only when the user saves a referral or logs a call. Sent to the user's own Evenline account. |
| Health information | Yes | Care needs, payer and discharge dates in referrals the user chooses to save. Sent to the user's own Evenline account. |
| Financial and payment information | No | Payer type only (e.g. Medicare), no payment data. |
| Authentication information | Yes | The user's Evenline access token, stored locally and sent only to the user's Evenline API address. |
| Personal communications | Yes | Conversation summaries shown in the queue are fetched from the user's Evenline account. Not stored beyond the latest snapshot. |
| Location | No | |
| Web history | No | |
| User activity | No | No analytics, clicks or keystrokes are recorded. |
| Website content | Yes | Text of the selected area or current page, only when the user asks to capture a referral; parsed locally, and only the fields the user saves are sent. |

**Certifications** (all three must be ticked):
- I do not sell or transfer user data to third parties, outside of the approved use cases.
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

**Privacy policy URL**: https://mosesagentic.com/privacy/
The policy should name the extension and state the points above. A short Evenline section is worth adding to
`/privacy/`: what the extension reads (only on request), where data goes (the customer's Evenline account only),
local storage of the token, no analytics. Evenline's BAA covers PHI handled in the customer's account.

## Distribution tab

- **Visibility**: start as **Unlisted** (customers install from a link) or **Private** to trusted testers / a
  Google Workspace domain; switch to Public once the live backend and token flow are final.
- **Regions**: United States (expand as Evenline does).
- **Pricing**: Free (requires an Evenline subscription for live data; demo mode works without one).

## Review notes (Test instructions field)

> No account is needed to review. The extension starts in demo mode with fictional data.
> 1. Click the toolbar icon: the side panel shows the Line queue with SLA timers.
> 2. Select any paragraph of text on a page that includes a name and phone number, right-click > "Capture referral with Evenline". The Capture tab opens with the fields filled in; click "Save as lead".
> 3. Open the "Log call" tab, fill in a caller and reason, click "Create case".
> 4. Options > Demo > "Simulate a P1 case" shows the emergency alert and red badge.
> The optional host permission is only requested when connecting a real Evenline account in Options.
