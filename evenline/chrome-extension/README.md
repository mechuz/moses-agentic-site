# Evenline for Chrome

A Manifest V3 extension for admissions and front-desk staff who work in the browser all day (hospital referral
portals, email, the EHR). It puts the Line next to every tab, captures referrals from whatever page you are
reading, and logs phone calls as cases in a few seconds.

No remote code, no third-party libraries, no external fonts. Plain ES modules, HTML and CSS built from the Evenline
tokens (`lib/tokens.css` is a copy of `public/evenline/assets/tokens.css`).

## What it does

| Surface | What you get |
|---|---|
| **Side panel** (toolbar icon, or Alt+Shift+E) | Live Line queue: waiting conversations with channel, caller, AI summary and an SLA timer that turns amber, then red. Open cases and today's inquiries. Tapping a conversation opens `https://mosesagentic.com/evenline/app/#/line/<id>`. |
| **Capture referral** (select text > right-click > Capture referral with Evenline; right-click a page > Capture referral from this page; Alt+Shift+L; or the Capture tab) | Reads the selection, or the page if nothing is selected, and pulls out name, age, phone, care need, payer and discharge date with simple heuristics (`lib/parse.js`). You check and edit the form, then save it as a lead. |
| **Log a call** (Log call tab, or select text > right-click > Log a call with this text) | Caller, reason, department, priority P1–P4. Creates a case with the SLA for that priority. P1 shows the 911 / charge nurse guidance. |
| **Background** | Badge shows how many conversations are waiting (red when a P1 or an SLA breach is open). Desktop notification for each new P1 case. Polls with `chrome.alarms` (default every minute). |
| **Options** | Connect your account (API URL, publishable key, access token), pick the building, notification preferences, theme, demo controls, keyboard shortcuts. |

Until an account is connected the extension runs in **demo mode**: realistic, entirely fictional buildings,
families and referrals, generated and kept in `chrome.storage.local`, with a gentle simulation (new conversations
arrive, old ones get answered). Options > Demo can trigger a P1 or reset the data.

## Load it unpacked

1. Open `chrome://extensions`, turn on **Developer mode** (top right).
2. **Load unpacked** and choose this folder (`evenline/chrome-extension/`).
3. Pin Evenline from the puzzle-piece menu. Click the icon to open the side panel.
4. Optional: `chrome://extensions/shortcuts` to change Alt+Shift+E (open panel) or Alt+Shift+L (capture referral).
   Chrome skips a suggested shortcut if another extension already uses it; Options > Shortcuts shows what is set.

Requires Chrome 116+ (side panel API with `sidePanel.open()`).

## Connect to a real Evenline account

Options > Account:

- **API URL**: the Supabase project URL, e.g. `https://<project-ref>.supabase.co`.
- **Publishable key**: the project's anon/publishable key (safe to ship; row-level security does the work).
- **Access token**: the signed-in user's token, from Evenline > Settings > Browser extension.

On **Connect**, Chrome asks once for permission to reach that origin (it is an optional host permission, so the
extension has no site access until then), then the extension calls `testConnection` and switches to live mode.
Disconnect returns to demo mode and clears the token.

What live mode reads and writes (PostgREST, `apikey` + `Authorization: Bearer <token>`):

| Call | Used for |
|---|---|
| `GET /rest/v1/facilities?select=id,name,care_type` | building picker |
| `GET /rest/v1/conversations?select=*,contact:contacts(name,relation)&facility_id=eq.<id>&status=eq.waiting` | the queue |
| `GET /rest/v1/cases?...&status=in.(new,assigned,in_progress)` (`Prefer: count=exact`) | open cases, P1 alerts |
| `GET /rest/v1/leads?select=id&created_at=gte.<today>` (`count=exact`, range 0-0) | today's inquiries |
| `POST /rest/v1/rpc/capture_referral { p_facility_id, p_lead }` | save a referral (falls back to `POST /rest/v1/leads`) |
| `POST /rest/v1/rpc/log_call { p_facility_id, p_case }` | log a call (falls back to `POST /rest/v1/cases`) |

The RPCs are the preferred path (one transaction: contact + lead/case + audit entry). If the backend has not
deployed them yet (PostgREST 404), the extension inserts directly into the SPEC §6 tables instead.

**Backend to-do:** Supabase access tokens expire after an hour by default. For a smooth experience the console's
"Browser extension" screen should mint a long-lived, extension-scoped token (or the extension should gain an
OAuth sign-in with refresh). Today an expired token shows "Your Evenline session expired. Reconnect in Options."

## Privacy and PHI

- Nothing leaves the browser in demo mode.
- In live mode the extension talks only to the API URL you entered.
- Page text is read only when you ask (context menu, shortcut, or Capture > "Read this page"), via `activeTab`
  plus `scripting`. It is parsed locally; only the fields you save are sent.
- Notifications do not show names or details unless you turn on "Show details in alerts" in Options.
- Tokens and settings live in `chrome.storage.local` for this profile; the pending capture hand-off uses
  `chrome.storage.session` (memory only).

## Files

```
manifest.json         MV3 manifest (permissions are justified in store/listing.md)
background.js         service worker: alarms, polling, badge, notifications, context menus, commands, messages
sidepanel.html/.css/.js   the panel: Line, Capture, Log call
options.html/.css/.js     settings
lib/config.js         routes, SLAs, channels, care-type packs, default settings
lib/api.js            demo/live data layer (PostgREST + RPC)
lib/demo.js           fictional demo data and simulation
lib/parse.js          referral heuristics
lib/grab.js           reads the selection or page text from the active tab
lib/store.js          chrome.storage helpers
lib/icons.js          inline SVG icons
lib/base.css, lib/tokens.css, lib/theme-boot.js   shared styles, light/dark
icons/                16/32/48/128 PNG rendered from public/evenline/assets/icon.svg
tools/                tests and asset scripts (not shipped)
store/                listing copy, screenshots, promo tiles (not shipped)
```

## Test

```bash
# Referral parser (Node 18+)
node evenline/chrome-extension/tools/parse.test.mjs

# Loads the unpacked extension in Playwright Chromium and drives the panel and options page:
# queue, timers, capture -> lead, log call -> case, P1 badge + notification path, theme, overflow at 400/320 px,
# shortcuts assigned. Writes screenshots to store/screens/.
xvfb-run -a node evenline/chrome-extension/tools/verify.cjs

# Re-render icons and store images
node evenline/chrome-extension/tools/render-icons.cjs
node evenline/chrome-extension/tools/store-assets.cjs
```

`verify.cjs` and the asset scripts need Playwright with Chromium (`npm i -g playwright && npx playwright install
chromium`, or set `NODE_PATH` to wherever Playwright lives).

## Package for the Chrome Web Store

The store zip contains only what the extension runs, without `tools/` or `store/`:

```bash
cd evenline/chrome-extension
VERSION=$(node -p "require('./manifest.json').version")
rm -f ../evenline-chrome-$VERSION.zip
zip -r -X ../evenline-chrome-$VERSION.zip . -x 'tools/*' 'store/*' 'README.md' '.*' '*/.DS_Store'
unzip -l ../evenline-chrome-$VERSION.zip
```

Then in the [Chrome Web Store developer dashboard](https://chrome.google.com/webstore/devconsole): New item >
upload the zip > fill in the listing from `store/listing.md` > upload `store/screenshot-*.png` (1280x800) and the
promo tiles > Privacy practices tab (answers are in `store/listing.md`) > Submit for review.

Bump `version` in `manifest.json` for every upload. Consider publishing as **Private** or **Unlisted** to
customer domains first (Google Workspace admins can force-install it for front-desk staff).
