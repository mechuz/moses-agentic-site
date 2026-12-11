# Family Concierge for Chrome

A Manifest V3 extension for admissions and front-desk staff who work in the browser all day (hospital referral
portals, email, the EHR). It puts the Line next to every tab, captures referrals from whatever page you are
reading, and logs phone calls as routed cases.

No remote code, no third-party libraries, no external fonts. Plain ES modules, HTML and CSS built from the Family Concierge
tokens (`lib/tokens.css` is a copy of `public/concierge/assets/tokens.css`). Pages run under a strict CSP
(`script-src 'self'`, no inline scripts or handlers).

## What it does

| Surface | What you get |
|---|---|
| **Side panel** (toolbar icon, or Alt+Shift+E) | The Line: conversations waiting for a person, with channel, caller, AI summary and an SLA timer that turns amber, then red. Open severity 5 (Emergency) cases as red banners with their case number, open cases and today's inquiries. "Open" buttons go to the building's Family Concierge console. |
| **Capture referral** (select text > right-click > Capture referral with Family Concierge; right-click a page > Capture referral from this page; Alt+Shift+L; or the Capture tab) | Reads the selection, or the page if nothing is selected, and pulls out name, age, phone, care need, payer, discharge date and referrer (`lib/parse.js`, in the browser). You check and edit the form, then save it as a lead. |
| **Log a call** (Log call tab, or select text > right-click > Log a call with this text) | Caller, reason, department and severity (5 Emergency, 4 Urgent, 3 Routine, 2 Low, 1 Minor; stored as P1–P5) become a case routed to that department, with the server's due-time clock. For severity 5 the panel first says what to do (911 if life-threatening, then call the charge nurse), then reports exactly what Family Concierge did: "Family Concierge alerted the Nursing team" or, in red, "Not paged — call the charge nurse now." |
| **Toolbar and alerts** | The badge counts who is waiting (red when a severity 5 case or a late hand-off is open). When the extension cannot update, the badge is a red **!** and its tooltip says "not updating since 10:42 PM" and why, so silence never looks like all clear. Desktop alerts: each new severity 5 Emergency (click: the panel opens on that case, or the console at that case in that building); "Sign in to Family Concierge again" once when the sign-in ends; "Family Concierge isn't updating" after 3 failed checks in a row. Both stay until handled and clear themselves on the next good check. |
| **Options** | Sign in with your work email and a one-time code, pick the building, notification preferences, theme, keyboard shortcuts, console address (Advanced), sample-data controls. |

Until someone signs in the extension runs on **sample data**: realistic, entirely fictional buildings, families and
referrals, kept in `chrome.storage.local`, with a gentle simulation (new conversations arrive, old ones get
answered). Options > Demo can simulate an emergency case or reset the data. Sample-data cases say plainly that no one was alerted.

## Load it unpacked

1. Open `chrome://extensions`, turn on **Developer mode** (top right).
2. **Load unpacked** and choose this folder (`evenline/chrome-extension/`).
3. Pin Family Concierge from the puzzle-piece menu. Click the icon to open the side panel.
4. Optional: `chrome://extensions/shortcuts` to change Alt+Shift+E (open panel) or Alt+Shift+L (capture referral).
   Chrome skips a suggested shortcut if another extension already uses it; Options > Shortcuts shows what is set.

Requires Chrome 116+ (side panel API with `sidePanel.open()`).

## Sign in

Options > Account: **work email** > **Email me a code** > type or paste the code > **Sign in**.

1. Chrome asks once to let Family Concierge reach its server. That origin (`https://<project>.supabase.co/*`) is the only
   site access the extension ever holds.
2. Supabase Auth emails a one-time code (`POST /auth/v1/otp` with `create_user: false`: only invited accounts can
   sign in; an unknown address is told to ask its administrator).
3. The code is exchanged for a session (`POST /auth/v1/verify`). The extension then checks the account is
   community staff (`members`): a family account is told to use the Family Concierge app, an account that is not on a
   community yet is told to ask its administrator, and neither stays signed in.
4. The building list comes from the account; the panel switches to live data.

The server is built in: `DEFAULT_API` in `lib/config.js` holds Family Concierge's project URL and publishable key, and the
release build fills it in. While it is empty (as in this repository), or for a test or self-hosted server, Options >
Account > **Family Concierge server** takes the address and publishable key (public by design; row-level security protects
the data).

### Session, refresh and sign-out (`lib/auth.js`)

Supabase access tokens expire after about an hour; refresh tokens rotate (each works once).

- The access token is refreshed **2 minutes before it expires**, and on **any 401** from the API, after which the
  request is retried once.
- Refreshes are **single-flight**: while one is on the wire, every other request waits for it and uses its result.
  Two parallel refreshes with the same rotating token would make Supabase treat the second as a replay and revoke
  the session.
- If the refresh token is rejected (revoked by an administrator, expired, already used), the extension **signs out
  cleanly**: the session is forgotten, nothing from the last snapshot stays on screen, the badge shows "!", one
  sticky notification says "Sign in to Family Concierge again", and the panel and Options say "Signed out" with a Sign in
  button. A second 401 right after a successful refresh is treated the same way.
- Network failures, timeouts, 5xx and 429 during a refresh are temporary: the session is kept, the last data stays
  (marked "Not updating since …"), and the next check tries again.

**Where the session lives, and the trade-off.** By default it is kept in `chrome.storage.session`: in memory only,
never written to disk, readable only by the extension's own pages and service worker. It survives the service worker
being stopped and restarted (MV3 does that constantly) but not a Chrome restart or an extension update, so staff sign
in again once per Chrome session; the "!" badge and a notification tell them when. That is the right default for
shared front-desk computers. **"Stay signed in on this computer"** (on the code step, or later in Options) also keeps
a copy in `chrome.storage.local`, which survives restarts but sits in the Chrome profile on disk: fine on a personal
computer with an encrypted disk, not on a shared one. Turning it off deletes the copy. The session is never kept in
settings or sync storage and is never visible to web pages. Builds before 1.1 kept a pasted access token in
settings; 1.1 deletes it on update.

**Sign out** revokes the session on the server (`POST /auth/v1/logout?scope=local`), forgets it here, gives back
the server's site access, clears the panel's forms and receipts, and returns to sample data.

## What live mode reads and writes

All requests go to the signed-in account's server with `apikey: <publishable key>` and
`Authorization: Bearer <access token>`, as that user, so row-level security decides what they see and do.

| Call | Used for |
|---|---|
| `POST /auth/v1/otp`, `/auth/v1/verify`, `/auth/v1/token?grant_type=refresh_token`, `/auth/v1/logout?scope=local` | sign-in, refresh, sign-out |
| `GET /rest/v1/members?select=role,org_id,display_name&user_id=eq.<me>` | staff check and role |
| `GET /rest/v1/facilities?select=id,name,care_type&active=is.true&order=name.asc` | building picker |
| `GET /rest/v1/facilities?select=id,name,care_type,console_url:settings->>console_url&id=eq.<building>` | building name, console address for "Open" links |
| `POST /rest/v1/rpc/facility_departments {p_facility}` | department names (honours the building's own list) |
| `POST /rest/v1/rpc/facility_stages {p_facility}` | first admissions stage for new leads |
| `GET /rest/v1/conversations?select=…,contact:contacts(name,relation)&facility_id=eq.<building>&status=eq.handed_off&handled_by=eq.ai&assigned_staff_id=is.null&transfer_accepted_at=is.null&or=(channel.neq.voice,ended_at.is.null)&last_message_at=gte.<24 h ago>&order=started_at.asc&limit=50` | the queue |
| `GET /rest/v1/cases?select=…&facility_id=eq.<building>&status=in.(new,assigned,in_progress)&order=priority.asc,sla_due_at.asc&limit=100` (`Prefer: count=exact`) | open cases, P1 banners and alerts |
| `GET /rest/v1/leads?select=id&facility_id=eq.<building>&created_at=gte.<local midnight>&limit=1` (`count=exact`) | inquiries today |
| `POST /rest/v1/leads?select=id,stage` (`return=representation`) | save a referral |
| `POST /rest/v1/cases` (`return=minimal`), then `GET /rest/v1/cases?select=id,number,department,priority,sla_due_at&id=eq.<id>` | log a call, read back its number |
| `POST /functions/v1/notify {type: "case_alert", case_id}` | alert the case's department |

**Waiting** means what the backend means by it (migrations 0001/0003, `functions/_shared/concierge.ts`): the
concierge handed the conversation to a person (`status = handed_off`), nobody has taken it (`handled_by = ai`, no
`assigned_staff_id`, no accepted live transfer), and it is still current: a call while it is live (a call that ended
unanswered becomes a call-back case and is counted under open cases), a text or chat with a message in the last
24 hours. A hand-off whose reason starts with `emergency:` is severity 5 (P1). Calls wait from when they started, texts and chats
from their latest message. `sentiment` is a number from -1 to 1; the panel shows it as distressed, upset,
concerned, neutral or positive.

**Leads** (SPEC §6): `name` is the inquirer (the referrer when there is one), `for_whom` the person and their age,
`stage` the building's first admissions stage (validated by a trigger), `source` `referral` or `staff`, `payer`, and
`target_move_in` from the discharge date. Phone, discharge date, referrer, notes and the page it came from go in
`next_step` ("Review referral. Phone …"), with `next_step_at` in an hour, as the concierge does.

**Cases**: `priority` is the enum `P1`..`P5` (people see severity = 6 - p: `5 Emergency` ... `1 Minor`; P5 is due in `sla.minor_days`, default 5 days), `department` the department name (validated by a trigger), `source`
`staff`, `category` `phone_call`; the server sets the SLA clock and the org. The insert asks for no row back because
staff may log a case for any department but read only their own departments' cases.

**Retries are safe.** The panel makes the lead or case id and reuses it if the same form is sent again (after a
timeout, say): the second insert answers 409 and is read as "already saved", and notify alerts once per case.

**Who sees what** is decided by row-level security, not the extension: owners and administrators see every waiting
conversation and case; directors see waiting conversations and their departments' cases; on-call sees waiting
conversations and every open case; frontline staff see conversations assigned to them or tied to their cases, so
their Line is usually empty and the panel says why. Saving leads needs a day-team role (not on-call only); anyone
else gets "Your Family Concierge role can't do that at this building".

### Backend notes for the Family Concierge team

- **Release:** fill in `DEFAULT_API` (project URL and publishable key) in `lib/config.js`, and deploy
  `public/concierge/` so the sample console and the homepage URL resolve before store submission.
- **Auth:** enable Email OTP. The email template must show the code (`{{ .Token }}`); a magic link alone cannot be
  used from an extension. Codes of 6 to 10 digits work.
- **P1 paging:** `notify` `case_alert` texts, emails and pushes the case's department; it does not phone the charge
  nurse or administrator. SPEC §3 and §5 say a P1 pages both at once. Until the backend starts the P1 ladder for
  staff-created P1 cases, the panel tells the user to call the charge nurse themselves and never claims a page.
- **Alert permission:** `notify` reads the case through RLS as the caller, so staff who log a P1 for a department
  they cannot see get "Not paged — call the charge nurse now." Consider letting the creator of a staff-sourced case
  trigger its first alert.
- **CORS:** `notify` answers CORS only for `EVENLINE_CONSOLE_ORIGINS`. The extension calls it from its service
  worker under its host permission for the server, which Chrome does not subject to CORS, so nothing needs to
  change; do not add `chrome-extension://` origins.
- **Optional:** transactional RPCs (`capture_referral`, `log_call`: contact + lead/case + audit in one call) would
  let the extension link referrals and callers to `contacts`. The extension does not call them today.
- The console does not need a "Browser extension" screen: sign-in uses the same email code as the console.

## Site access

No host permissions at install. At sign-in Chrome asks for the Family Concierge server's origin, and that is the only one
the extension keeps (`optional_host_permissions` lists `https://*/*` because each deployment's address differs, plus
`localhost` and `127.0.0.1` for development). Reading a page uses `activeTab` + `scripting` after a user action
(context menu, shortcut, "Read this page"), so it needs no per-site grant; where Chrome does not allow it (its own
pages, the Web Store, the panel opened outside a tab) the panel explains and offers paste instead. Version 1.0 could
ask for access to individual sites; 1.1 removes any such grant when it starts, and sign-out removes the server's.

## Privacy and PHI

- Nothing leaves the browser on sample data.
- Signed in, the extension talks only to the Family Concierge server, as the signed-in user.
- Page text is read only when you ask and parsed in the browser; only the fields you save are sent.
- Notifications leave out names and details unless you turn on "Show details in alerts".
- When the sign-in ends or the account can no longer see the building, the last queue is removed from storage and
  from the screen; when the server is only unreachable, it is kept and marked as not updating.
- Switching building clears saved-case and saved-lead receipts; signing in or out also clears half-filled forms.

## Files

```
manifest.json         MV3 manifest (permissions are justified in store/listing.md)
background.js         service worker: alarms, polling, badge, health alerts, P1 notifications, context menus,
                      commands, sign-in, messages
sidepanel.html/.css/.js   the panel: Line, Capture, Log call
options.html/.css/.js     sign-in and settings
lib/auth.js           Supabase Auth: email code, refresh (single-flight), sign-out
lib/api.js            data layer: sample data or the live backend (PostgREST, notify)
lib/config.js         routes and console links, SLAs, channels, care-type packs, labels, default settings
lib/demo.js           fictional sample data and simulation
lib/parse.js          referral heuristics
lib/grab.js           reads the selection or page text from the active tab
lib/store.js          chrome.storage helpers and the session store
lib/icons.js          inline SVG icons
lib/base.css, lib/tokens.css, lib/theme-boot.js   shared styles, light/dark
icons/                16/32/48/128 PNG rendered from public/concierge/assets/icon.svg
tools/                tests, the local backend stand-in and asset scripts (not shipped)
store/                listing copy, screenshots, promo tiles (not shipped)
```

## Test

```bash
# Referral parser (Node 18+)
node evenline/chrome-extension/tools/parse.test.mjs

# Sign-in, refresh before expiry and on 401, single-flight, rotation, clean sign-out, offline handling,
# where the session is stored (Node 18+, no browser)
node --test evenline/chrome-extension/tools/auth.test.mjs

# The extension in Playwright Chromium. Part 1 on sample data: queue, timers, capture -> lead, log call -> case,
# P1 notification, theme, overflow at 400/320 px, shortcuts. Part 2 live, against tools/fake-supabase.cjs (the real
# migrations, seed and row-level security on a local Postgres, behind stand-ins for Supabase Auth, PostgREST and
# notify): every query and write accepted by the schema and returning the right rows, email-code sign-in, refresh on
# 401 and before expiry with one refresh at a time, sign-out on a rejected refresh with the "!" badge and one
# notification, offline after 3 checks and recovery, P1 alert outcomes, notification click, site access, sign-out.
# Screenshots go to a scratch folder ($TMPDIR/evenline-ext-verify/); the repository is not touched.
xvfb-run -a node evenline/chrome-extension/tools/verify.cjs

# Only when the panel or options UI changed: regenerate the tracked store screenshots in store/screens/
xvfb-run -a node evenline/chrome-extension/tools/verify.cjs --shots     # or SHOTS=1

# Re-render icons and store images
node evenline/chrome-extension/tools/render-icons.cjs
node evenline/chrome-extension/tools/store-assets.cjs
```

`verify.cjs` and the asset scripts need Playwright with Chromium (`npm i -g playwright && npx playwright install
chromium`, or set `NODE_PATH` to wherever Playwright lives). The live part needs `psql` and a local Postgres
superuser (as root it runs `runuser -u postgres -- psql`; `EVENLINE_PSQL` overrides the command). It drops and
recreates the database `evenline_ext_verify`; without Postgres it is skipped, and `EVENLINE_REQUIRE_LIVE=1` makes
that a failure. Screenshots: by default to `$TMPDIR/evenline-ext-verify/`, so a test run never rewrites tracked
files; `--shots` (or `SHOTS=1`) regenerates the 12 tracked screenshots in `store/screens/`; `SHOTS=<dir>` writes
to that folder and adds the live-mode ones; `SCALE=1` sets the device scale factor (default 2, for store artwork).

To try live mode by hand, run `node evenline/chrome-extension/tools/fake-supabase.cjs`: it prints a server address
and publishable key to paste into Options > Account > Family Concierge server. Sign in as `director@evenline.test`; the
code prints in that terminal. All accounts and data there are fictional.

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

Bump `version` in `manifest.json` (and `VERSION` in `lib/config.js`) for every upload. Consider publishing as
**Private** or **Unlisted** to customer domains first (Google Workspace admins can force-install it for front-desk
staff).
