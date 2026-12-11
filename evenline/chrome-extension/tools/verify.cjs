// End-to-end check: loads the unpacked extension in Chromium, drives the side panel, options page and service
// worker, asserts behaviour, and writes 400×800 screenshots (to a scratch folder unless asked for store/screens/).
//
// Part 1 runs on the built-in sample data. Part 2 ("live") runs the extension against tools/fake-supabase.cjs: the
// real backend schema (migrations + seed, row-level security included) on a local Postgres, behind stand-ins for
// Supabase Auth, PostgREST and the notify function. It checks the backend contract (every query and write the
// extension makes is accepted by the schema and returns what it should), email-code sign-in, token refresh
// (before expiry and on 401, one refresh at a time), sign-out on a rejected refresh, the "not updating" badge and
// notifications, P1 alert outcomes, notification clicks and site access. Without a local Postgres part 2 is
// skipped (EVENLINE_REQUIRE_LIVE=1 makes that a failure).
//
// Usage: xvfb-run -a node evenline/chrome-extension/tools/verify.cjs     (or HEADLESS=1 node …)
//   By default screenshots go to a scratch folder ($TMPDIR/evenline-ext-verify/), so a test run never rewrites the
//   tracked store screenshots.
//   --shots or SHOTS=1   regenerate the tracked store screenshots in store/screens/ (the 12 sample-data shots)
//   SHOTS=<dir>          write screenshots to <dir>, plus the live-mode ones
//   SCALE=1              device scale factor for screenshots (default 2, for the store artwork)
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const fakeSupabase = require('./fake-supabase.cjs');

const EXT = path.resolve(__dirname, '..');
const SHOTS = process.env.SHOTS || '';
const STORE = process.argv.includes('--shots') || SHOTS === '1' || SHOTS === 'store';
const OUT = STORE ? path.join(EXT, 'store', 'screens')
  : SHOTS ? path.resolve(SHOTS)
  : path.join(os.tmpdir(), 'evenline-ext-verify');
const QA = !!SHOTS && !STORE;   // live-mode screenshots only into an explicit folder
fs.mkdirSync(OUT, { recursive: true });
console.log('screenshots: ' + OUT + (STORE ? ' (tracked store screenshots)' : ''));

const SAMPLE = fs.readFileSync(path.join(__dirname, 'parse.test.mjs'), 'utf8').match(/portal: `([\s\S]*?)`,/)[1];

const results = [];
const ok = (name, cond, detail) => { results.push({ name, pass: !!cond, detail }); console.log((cond ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : '')); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/* Clicks an "Open" button in the panel and returns the URL it opens (chrome.tabs.create is stubbed for the click). */
const openedBy = (page, selector) => page.evaluate(async (sel) => {
  const orig = chrome.tabs.create;
  let url = null;
  chrome.tabs.create = (o) => { url = o.url; return Promise.resolve({}); };
  try { document.querySelector(sel).click(); await new Promise((r) => setTimeout(r, 50)); } finally { chrome.tabs.create = orig; }
  return url;
}, selector);

async function main() {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'evenline-ext-'));
  const headless = !!process.env.HEADLESS;
  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chromium',
    headless,
    viewport: { width: 400, height: 800 },
    deviceScaleFactor: Number(process.env.SCALE) || 2,
    args: ['--disable-extensions-except=' + EXT, '--load-extension=' + EXT, '--no-first-run', '--hide-crash-restore-bubble'],
  });
  const errors = [];
  context.on('weberror', (e) => errors.push(String(e.error())));

  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 15000 });
  const extId = sw.url().split('/')[2];
  ok('service worker registered', !!extId, sw.url());
  sw.on('console', (m) => { if (m.type() === 'error') errors.push('[sw] ' + m.text()); });

  // Wait for the first poll to land.
  await sw.evaluate(async () => { for (let i = 0; i < 50; i++) { const s = (await chrome.storage.local.get('snapshot')).snapshot; if (s && s.fetchedAt) return; await new Promise((r) => setTimeout(r, 100)); } });
  const first = await sw.evaluate(async () => ({ snap: (await chrome.storage.local.get('snapshot')).snapshot, badge: await chrome.action.getBadgeText({}), alarms: await chrome.alarms.getAll(), behavior: await chrome.sidePanel.getPanelBehavior() }));
  ok('demo snapshot produced', first.snap && first.snap.mode === 'demo' && first.snap.queue.length >= 3, first.snap && (first.snap.facility.name + ', ' + first.snap.queue.length + ' waiting'));
  ok('badge shows waiting count', first.badge === String(first.snap.queue.length), 'badge "' + first.badge + '"');
  ok('poll alarm scheduled', first.alarms.some((a) => a.name === 'evenline-poll' && a.periodInMinutes >= 0.5), JSON.stringify(first.alarms.map((a) => [a.name, a.periodInMinutes])));
  ok('action click opens side panel', first.behavior && first.behavior.openPanelOnActionClick === true);
  const cmds = await sw.evaluate(() => chrome.commands.getAll());
  ok('keyboard shortcuts assigned', cmds.every((c) => c.shortcut), cmds.map((c) => c.name + '=' + c.shortcut).join(', '));
  const manifest = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8'));
  ok('no site access at install; host access is optional (asked for the Family Concierge server at sign-in)',
    !manifest.host_permissions && Array.isArray(manifest.optional_host_permissions), JSON.stringify(manifest.optional_host_permissions));

  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push('[panel] ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('[panel] ' + m.text()); });
  const panelUrl = 'chrome-extension://' + extId + '/sidepanel.html';

  const shot = async (name, p = page) => {
    await p.mouse.move(1, 1);
    await p.waitForTimeout(150);
    await p.evaluate(() => { const t = document.getElementById('toast'); if (t) t.classList.remove('show'); if (document.activeElement) document.activeElement.blur(); });
    await p.waitForTimeout(450); await p.screenshot({ path: path.join(OUT, name + '.png') }); console.log('  screenshot ' + path.relative(process.cwd(), path.join(OUT, name + '.png')));
  };
  const setScheme = async (scheme) => { await page.emulateMedia({ colorScheme: scheme }); await page.waitForTimeout(150); };

  // ---------- Line ----------
  await setScheme('light');
  await page.goto(panelUrl);
  await page.waitForSelector('.q-card');
  await page.waitForTimeout(500);
  const nCards = await page.locator('.q-card').count();
  const nowSnap = await sw.evaluate(async () => (await chrome.storage.local.get('snapshot')).snapshot);
  ok('queue renders the current snapshot', nCards === nowSnap.queue.length && nCards >= 2, nCards + ' cards');
  const kWaiting = await page.textContent('#kWaiting');
  ok('KPI waiting matches', kWaiting === String(nCards));
  const t1 = await page.textContent('.q-card .q-sla .t');
  await page.waitForTimeout(1300);
  const t2 = await page.textContent('.q-card .q-sla .t');
  ok('SLA timers tick', t1 !== t2, t1 + ' → ' + t2);
  ok('P1 banner on seeded building', await page.locator('.banner-bad').count() >= 1);
  const p1Titles = await page.locator('.banner-bad b').allTextContents();
  ok('no two P1 banners alike', new Set(p1Titles).size === p1Titles.length, p1Titles.join(' | '));
  ok('emergency banner shows severity in words', p1Titles.every((t) => /^5 Emergency · /.test(t)), p1Titles.join(' | '));
  const sevPills = await page.locator('.q-card .pill[data-sev]').evaluateAll((els) => els.map((e) => e.dataset.sev + '|' + e.textContent + '|' + e.getAttribute('aria-label')));
  ok('severity pills carry number, word and label', sevPills.length >= 1 && sevPills.every((x) => /^([1-5])\|\1 (Emergency|Urgent|Routine|Low|Minor)\|Severity \1 of 5, /.test(x)), sevPills.join(', '));
  // Type floor: body 16 px, no visible text below 13 px (spec 3.9).
  const fontFloor = await page.evaluate(() => {
    const small = [];
    for (const el of document.querySelectorAll('body *')) {
      if (!el.offsetParent || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
      const fs = parseFloat(getComputedStyle(el).fontSize); if (fs < 13) small.push(el.className + ' ' + fs);
    }
    return { body: getComputedStyle(document.body).fontSize, small: small.slice(0, 6) };
  });
  ok('panel body text 16 px and nothing below 13 px', fontFloor.body === '16px' && fontFloor.small.length === 0, JSON.stringify(fontFloor));
  await shot('panel-line-light');
  await setScheme('dark');
  await shot('panel-line-dark');

  // ---------- Capture (context-menu hand-off) ----------
  await setScheme('light');
  await sw.evaluate(async (text) => { await self.__evenline.handleMenu({ menuItemId: 'ev-capture-selection', selectionText: text, pageUrl: 'https://portal.stbrendan.example/case-management/referrals/48213' }, { title: 'Discharge referral · St. Brendan Medical Center', url: 'https://portal.stbrendan.example/case-management/referrals/48213' }); }, SAMPLE);
  await page.waitForSelector('#capForm:not([hidden])', { timeout: 5000 });
  const vals = await page.evaluate(() => ({ name: fName.value, age: fAge.value, phone: fPhone.value, need: fNeed.value, payer: fPayer.value, dc: fDischarge.value, ref: fReferrer.value }));
  ok('context menu → capture form prefilled', vals.name === 'Ruth A. Holloway' && vals.phone === '(901) 555-0148' && vals.payer === 'Medicare A' && /^\d{4}-12-09$/.test(vals.dc), JSON.stringify(vals));
  await shot('panel-capture-light');
  await setScheme('dark');
  await shot('panel-capture-dark');
  await setScheme('light');
  await page.click('#capSave');
  await page.waitForSelector('#capDone:not([hidden])');
  const leads = await sw.evaluate(async () => { const d = (await chrome.storage.local.get('demo')).demo; const s = (await chrome.storage.local.get('settings')).settings || {}; return d.f[s.facilityId || 'cedar'].leads; });
  ok('lead saved to demo store', leads.length === 1 && leads[0].name === 'Ruth A. Holloway' && leads[0].stage === 'Referral', leads[0] && leads[0].id + ' ' + leads[0].stage);
  await shot('panel-capture-saved-light');

  // ---------- Log a call ----------
  await page.click('#t-call');
  await page.fill('#cCaller', 'Denise Holloway (daughter)');
  await page.fill('#cPhone', '(901) 555-0148');
  await page.fill('#cReason', 'Mom\'s hearing aid went missing after laundry day; would like someone to check the lost-and-found.');
  const autoDept = await page.getAttribute('.dept[aria-checked="true"]', 'data-id');
  ok('department suggested from reason', autoDept === 'house', autoDept);
  const sevChoices = await page.locator('#prioSeg button').evaluateAll((els) => els.map((e) => e.textContent + '|' + e.getAttribute('aria-label')));
  ok('severity picker: 5 Emergency down to 1 Minor, with labels', sevChoices.length === 5 && sevChoices[0] === '5Emergency|Severity 5 of 5, Emergency' && sevChoices[4] === '1Minor|Severity 1 of 5, Minor', sevChoices.join(', '));
  await page.click('#prioSeg button[data-p="5"]');
  ok('severity 1 due hint', /Due within 5 days/.test(await page.textContent('#slaHint')), await page.textContent('#slaHint'));
  await page.click('#prioSeg button[data-p="3"]');
  await shot('panel-logcall-light');
  await setScheme('dark');
  await page.click('#prioSeg button[data-p="1"]');
  const p1Warn = await page.isVisible('#p1Warn') ? await page.textContent('#p1Warn') : '';
  ok('P1 shows 911 guidance without promising a page', /911/.test(p1Warn) && /charge nurse yourself/.test(p1Warn) && !/have been paged/.test(p1Warn), p1Warn.trim().slice(0, 90));
  ok('P1 button says what it does', /alert the team/i.test(await page.textContent('#callSave')), await page.textContent('#callSave'));
  await shot('panel-logcall-p1-dark');
  await page.click('#prioSeg button[data-p="3"]');
  const casesBefore = await page.textContent('#kCases');
  await page.click('#callSave');
  await page.waitForSelector('#callDone:not([hidden])');
  const casesAfter = await page.textContent('#kCases');
  ok('case created and open-case count rises', Number(casesAfter) === Number(casesBefore) + 1, casesBefore + ' → ' + casesAfter);
  ok('saved case shows its severity', /Severity\s*3 Routine/.test(await page.textContent('#callDone dl')), (await page.textContent('#callDone dl')).slice(0, 60));
  // A severity 1 (Minor) case is accepted end to end (P5).
  await page.click('#callAnother');
  await page.fill('#cReason', 'Would like a second reading lamp in the room when someone has a moment.');
  if (!(await page.locator('.dept[aria-checked="true"]').count())) await page.click('.dept >> nth=0');
  await page.click('#prioSeg button[data-p="5"]');
  await page.click('#callSave');
  await page.waitForSelector('#callDone:not([hidden])');
  const minor = await sw.evaluate(async () => { const d = (await chrome.storage.local.get('demo')).demo; const c = d.f.cedar.cases; return c[c.length - 1]; });
  ok('severity 1 case saved as priority 5 with a 5-day due time', minor && minor.priority === 5 && Math.round((minor.slaDueAt - minor.createdAt) / 86400000) === 5 && /1 Minor/.test(await page.textContent('#callDone dl')), minor && minor.priority + ' ' + (minor.slaDueAt - minor.createdAt));
  const demoOutcome = await page.textContent('#callDone .outcome');
  ok('sample-data case says no one was alerted', /Sample data: no one was alerted/.test(demoOutcome), demoOutcome.trim().slice(0, 80));
  await shot('panel-logcall-saved-dark');

  // ---------- P1 notification ----------
  await sw.evaluate(async () => { await chrome.notifications.getAll().then((n) => Promise.all(Object.keys(n).map((id) => chrome.notifications.clear(id)))); });
  const sim = await sw.evaluate(async () => self.__evenline.handle({ type: 'simulateP1' }));
  const after = await sw.evaluate(async () => ({ notes: await chrome.notifications.getAll(), badge: await chrome.action.getBadgeText({}), color: await chrome.action.getBadgeBackgroundColor({}) }));
  const noteIds = Object.keys(after.notes);
  ok('new P1 raises a notification', noteIds.some((id) => id.startsWith('p1|') && id.endsWith('|' + sim.case.id)), noteIds.join(', '));
  ok('badge turns red for P1', after.color[0] === 229 && after.color[1] === 72, JSON.stringify(after.color));
  await page.click('#t-line');
  await page.waitForTimeout(600);
  const banners = await page.locator('.banner-bad').allTextContents();
  ok('panel shows P1 banner for simulated case', banners.some((t) => t.includes(sim.case.title)), sim.case.title);
  ok('simulated P1 differs from the open ones', banners.filter((t) => t.includes(sim.case.title)).length === 1, banners.length + ' P1 banners');
  const firstP1 = await page.getAttribute('.banner-bad[data-case-id]', 'data-case-id');
  const demoOpen = await openedBy(page, '.banner-bad[data-case-id] [data-act="case"]');
  ok('"Open" on a P1 goes to that case in the same building (?fac=)', demoOpen === 'https://mosesagentic.com/concierge/app/#/cases/' + encodeURIComponent(firstP1) + '?fac=cedar', demoOpen);
  await shot('panel-line-p1-dark');
  await setScheme('light');
  await shot('panel-line-p1-light');

  // ---------- Read-this-page fallback (panel opened as a tab: the active tab is not a web page) ----------
  await page.click('#t-capture');
  if (await page.isVisible('#capDone')) await page.click('#capAnother');
  await page.click('#readPage');
  await page.waitForSelector('#permCard:not([hidden])', { timeout: 4000 }).catch(() => {});
  ok('unreadable page shows a clear fallback', await page.isVisible('#permCard'), await page.textContent('#permTitle'));
  const permButtons = await page.locator('#permCard button').allTextContents();
  const permText = await page.textContent('#permText');
  ok('fallback never asks for access to the site', permButtons.every((t) => !/allow/i.test(t)) && /Alt\+Shift\+L|right-click|Paste/i.test(permText + permButtons.join(' ')), permButtons.join(', ') + ' · ' + permText.trim().slice(0, 80));

  // ---------- Facility switch ----------
  await page.click('#t-line');
  await page.selectOption('#facSelect', 'laurel');
  await page.waitForFunction(() => document.querySelector('#facName').textContent.includes('Laurel') && document.querySelectorAll('.q-card').length > 0, null, { timeout: 5000 });
  ok('switching building reloads the queue', true, await page.textContent('#facName'));
  await page.selectOption('#facSelect', 'cedar');
  await page.waitForTimeout(500);

  // ---------- Options ----------
  const opt = await context.newPage();
  opt.on('pageerror', (e) => errors.push('[options] ' + e.message));
  opt.on('console', (m) => { if (m.type() === 'error') errors.push('[options] ' + m.text()); });
  // Chrome's site-access prompt cannot be clicked from automation: record the request and answer yes.
  await opt.addInitScript(() => {
    window.__permRequests = [];
    if (globalThis.chrome && chrome.permissions) chrome.permissions.request = (p) => { window.__permRequests.push(p); return Promise.resolve(true); };
  });
  await opt.setViewportSize({ width: 900, height: 1400 });
  await opt.emulateMedia({ colorScheme: 'light' });
  const optionsUrl = 'chrome-extension://' + extId + '/options.html';
  await opt.goto(optionsUrl);
  await opt.waitForSelector('.fac');
  ok('options lists 7 demo buildings', (await opt.locator('.fac').count()) === 7);
  ok('demo mode offers email sign-in, no sign-out', !(await opt.isVisible('#signOut')) && (await opt.isVisible('#emailForm')) && !(await opt.isVisible('#codeForm')));
  const optText = await opt.textContent('body');
  ok('options never asks for a pasted token', !/access token|paste.*token/i.test(optText));
  const optLinks = await opt.$$eval('a[href^="http"]', (as) => as.map((x) => x.href));
  ok('options links the Family Concierge privacy policy, support and account deletion pages',
    optLinks.includes('https://mosesagentic.com/concierge/privacy.html') && optLinks.includes('https://mosesagentic.com/concierge/support.html')
    && optLinks.includes('https://mosesagentic.com/concierge/support.html#delete-account')
    && !optLinks.some((h) => /mosesagentic\.com\/(privacy|support)\//.test(h)), optLinks.join(' '));
  await opt.waitForTimeout(300);
  await opt.screenshot({ path: path.join(OUT, 'options-light.png'), fullPage: true });
  await opt.emulateMedia({ colorScheme: 'dark' });
  await opt.waitForTimeout(200);
  await opt.screenshot({ path: path.join(OUT, 'options-dark.png'), fullPage: true });
  await opt.emulateMedia({ colorScheme: 'light' });
  // Theme override from options reaches the panel.
  await opt.click('#themeSeg button[data-theme="dark"]');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.waitForTimeout(400);
  ok('theme override applies to panel', (await page.getAttribute('html', 'data-theme')) === 'dark');
  await opt.click('#themeSeg button[data-theme="system"]');

  // Live mode without a sign-in: nothing stale on screen, the badge says so.
  await sw.evaluate(async () => {
    await self.__evenline.saveSettings({ mode: 'live', apiBase: 'https://evenline-api.invalid', anonKey: 'x', facilityId: '00000000-0000-0000-0000-000000000000' });
    await self.__evenline.poll('test');
  });
  await page.waitForTimeout(700);
  const noSession = await sw.evaluate(async () => ({ badge: await chrome.action.getBadgeText({}), title: await chrome.action.getTitle({}), snap: (await chrome.storage.local.get('snapshot')).snapshot }));
  ok('live without a session: signed-out banner, "!" badge, no data', (await page.locator('.banner-bad', { hasText: 'Signed out of Family Concierge' }).count()) === 1 && noSession.badge === '!' && noSession.snap.queue.length === 0, noSession.title);
  await sw.evaluate(async () => { await self.__evenline.saveSettings({ mode: 'demo', apiBase: '', anonKey: '', facilityId: 'cedar' }); await self.__evenline.poll('test'); await chrome.storage.local.remove('health'); });

  // Layout guard: nothing in the panel may be wider than the viewport at 400 px (and at 320 px).
  for (const w of [400, 320]) {
    await page.setViewportSize({ width: w, height: 800 });
    const over = [];
    for (const t of ['call', 'capture', 'line']) {
      await page.click('#t-' + t);
      await page.waitForTimeout(350);
      over.push(...await page.evaluate((t) => [...document.querySelectorAll('.main *, .top *, .tabs *')].filter((el) => { const r = el.getBoundingClientRect(); return r.width && el.offsetParent !== null && r.right > document.documentElement.clientWidth + 0.5; }).map((el) => t + ':' + (el.className.baseVal !== undefined ? el.className.baseVal : el.className || el.tagName)).slice(0, 4), t));
    }
    ok('no horizontal overflow at ' + w + ' px (all tabs)', over.length === 0, over.join(', '));
  }
  await page.setViewportSize({ width: 400, height: 800 });
  await page.click('#t-line');

  // ---------- Live: the backend contract, sign-in, refresh, health ----------
  if (fakeSupabase.available()) {
    await liveChecks({ context, sw, page, opt, optionsUrl, shot });
  } else if (process.env.EVENLINE_REQUIRE_LIVE) {
    ok('local Postgres available for the live checks', false, 'psql could not connect');
  } else {
    console.log('SKIP live checks: no local Postgres (psql). Set EVENLINE_REQUIRE_LIVE=1 to make this a failure.');
  }

  ok('no runtime errors', errors.length === 0, errors.slice(0, 5).join(' | '));
  await context.close();
  fs.rmSync(userDataDir, { recursive: true, force: true });
  const failed = results.filter((r) => !r.pass);
  console.log('\n' + (results.length - failed.length) + '/' + results.length + ' checks passed');
  process.exit(failed.length ? 1 : 0);
}

/* ------------------------------------------------------------------ live mode against the real schema */

async function liveChecks({ context, sw, page, opt, optionsUrl, shot }) {
  const t0 = Date.now();
  const fake = await fakeSupabase.start({ consoleUrl: 'self' });   // Cedar Glen's console address points at the fake
  console.log('  fake Supabase on ' + fake.url + ' (database ' + fake.db + ', built in ' + (Date.now() - t0) + ' ms)');
  const { cedar, conv, openP1, org } = fake.ids;
  const D = fake.users.director;
  const origin = 'http://127.0.0.1/*';
  const qaShot = async (name, p) => { if (QA) await shot(name, p); };
  const sws = (fn, arg) => sw.evaluate(fn, arg);
  const snapNow = () => sws(async () => (await chrome.storage.local.get('snapshot')).snapshot);
  const poll = () => sws(() => self.__evenline.poll('test'));
  const notes = () => sws(async () => Object.keys(await chrome.notifications.getAll()).sort());
  const badge = () => sws(async () => ({ text: await chrome.action.getBadgeText({}), title: await chrome.action.getTitle({}), color: await chrome.action.getBadgeBackgroundColor({}) }));
  const session = () => sws(async () => ({ mem: (await chrome.storage.session.get('evAuth')).evAuth || null, disk: (await chrome.storage.local.get('evAuthKeep')).evAuthKeep || null }));
  const restLog = () => fake.stats.log.filter((l) => l.path.startsWith('/rest/v1/'));
  /* Spy on chrome.permissions in the worker for the duration of fn (Chrome's prompt can't be driven here). */
  const withPermissionSpy = (granted, fn) => sws(async ({ granted }) => {
    const p = chrome.permissions;
    self.__permSpy = { removed: [], orig: { getAll: p.getAll, remove: p.remove } };
    p.getAll = async () => ({ origins: granted.slice(), permissions: [] });
    p.remove = async (x) => { self.__permSpy.removed.push(...((x && x.origins) || [])); return true; };
    return p.getAll !== self.__permSpy.orig.getAll;
  }, { granted }).then(async (installed) => {
    try { await fn(); } finally { await sws(() => { const p = chrome.permissions; Object.assign(p, self.__permSpy.orig); }); }
    return { installed, removed: await sws(() => self.__permSpy.removed) };
  });

  try {
    // -- The harness is strict: what the old build sent is refused by the schema.
    const otp = await fetch(fake.url + '/auth/v1/otp', { method: 'POST', headers: { apikey: fake.anonKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: fake.users.owner.email, create_user: false }) });
    const ver = await (await fetch(fake.url + '/auth/v1/verify', { method: 'POST', headers: { apikey: fake.anonKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'email', email: fake.users.owner.email, token: fake.code(fake.users.owner.email) }) })).json();
    const H = { apikey: fake.anonKey, Authorization: 'Bearer ' + ver.access_token, 'Content-Type': 'application/json', Prefer: 'return=minimal' };
    const old1 = await fetch(fake.url + '/rest/v1/conversations?select=id&facility_id=eq.' + cedar + '&status=eq.waiting', { headers: H });
    const old2 = await fetch(fake.url + '/rest/v1/rpc/capture_referral', { method: 'POST', headers: H, body: '{}' });
    const old3 = await fetch(fake.url + '/rest/v1/leads', { method: 'POST', headers: H, body: JSON.stringify({ facility_id: cedar, name: 'Test', stage: null }) });
    const old4 = await fetch(fake.url + '/rest/v1/cases', { method: 'POST', headers: H, body: JSON.stringify({ facility_id: cedar, title: 'Test', department: 'nurse', priority: 1, source: 'staff' }) });
    ok('contract harness rejects what the old build sent (status=waiting, capture_referral, stage null, priority 1, department id)',
      otp.status === 200 && old1.status === 400 && old2.status === 404 && old3.status === 400 && old4.status === 400,
      [old1.status, old2.status, old3.status, old4.status].join(' '));

    // -- Sign in from the options page with an email code.
    fake.resetStats();
    await opt.goto(optionsUrl);
    await opt.waitForSelector('#emailForm:not([hidden])');
    await opt.evaluate(() => { document.getElementById('serverBox').open = true; });
    await opt.fill('#apiBase', fake.url);
    await opt.fill('#anonKey', fake.anonKey);
    await opt.fill('#email', 'someone.else@evenline.test');
    await opt.click('#sendCode');
    await opt.waitForFunction(() => /isn.t on a Family Concierge account/.test(document.getElementById('emailResult').textContent), null, { timeout: 8000 }).catch(() => {});
    ok('sign-in: an unknown email gets a clear answer', /isn.t on a Family Concierge account/.test(await opt.textContent('#emailResult')), (await opt.textContent('#emailResult')).trim());
    await opt.fill('#email', D.email);
    await opt.click('#sendCode');
    await opt.waitForSelector('#codeForm:not([hidden])', { timeout: 8000 });
    const permReqs = await opt.evaluate(() => window.__permRequests);
    ok('sign-in asks Chrome for the Family Concierge server only', permReqs.length >= 1 && permReqs.every((r) => JSON.stringify(r.origins) === JSON.stringify([origin])), JSON.stringify(permReqs));
    await qaShot('live-options-code', opt);
    await opt.fill('#code', '000000');
    await opt.click('#verify');
    await opt.waitForFunction(() => /didn.t work/.test(document.getElementById('codeResult').textContent), null, { timeout: 8000 }).catch(() => {});
    ok('sign-in: a wrong code is refused with a clear message', /didn.t work/.test(await opt.textContent('#codeResult')), (await opt.textContent('#codeResult')).trim());
    await opt.fill('#code', fake.code(D.email));
    await opt.waitForTimeout(150);
    if (await opt.isVisible('#codeForm') && !(await opt.isDisabled('#verify'))) await opt.click('#verify');
    await opt.waitForSelector('#signOut:not([hidden])', { timeout: 10000 });
    const status = (await opt.textContent('#statusTitle')) + ' · ' + (await opt.textContent('#statusText'));
    ok('signed in with an email code: account, role and server shown', status.includes(D.email) && /Director/.test(status), status);
    await qaShot('live-options-signed-in', opt);
    const sess = await session();
    const settingsNow = await sws(async () => (await chrome.storage.local.get('settings')).settings);
    ok('session kept in chrome.storage.session only by default (not on disk, not in settings)',
      sess.mem && sess.mem.refreshToken && !sess.disk && !JSON.stringify(settingsNow).includes(sess.mem.refreshToken) && !('accessToken' in settingsNow),
      'expires in ' + Math.round((sess.mem.expiresAt - Date.now()) / 60000) + ' min');
    ok('the building is picked from the account', settingsNow.mode === 'live' && settingsNow.facilityId === cedar && settingsNow.role === 'director', settingsNow.facilityId);
    ok('signing in clears the sample-data receipts in the panel', !(await page.isVisible('#callDone')) && !(await page.isVisible('#capDone')));

    // -- The snapshot, read through RLS with the schema's own vocabulary.
    let snap = await snapNow();
    for (let i = 0; i < 40 && !(snap && snap.mode === 'live' && snap.fetchedAt); i++) { await sleep(150); snap = await snapNow(); }
    ok('live snapshot loads without errors', snap && snap.mode === 'live' && !snap.error && snap.fetchedAt > 0, snap && snap.error && snap.error.message);
    const q = snap.queue || [];
    ok('contract: waiting = handed off to a person, unassigned, live calls and texts from the last 24 h',
      JSON.stringify(q.map((c) => c.id)) === JSON.stringify([conv.liveEmergencyCall, conv.recentText]), q.map((c) => c.id.slice(-2) + ' ' + c.channel).join(', '));
    ok('contract: emergency hand-off is P1; numeric sentiment, intent and language mapped for people',
      q[0] && q[0].priority === 1 && q[0].name === 'Nora Ellison' && q[0].who === 'Daughter' && q[0].sentiment === 'distressed' && q[0].handoff === 'Emergency: fall with injury' &&
      q[1] && q[1].priority === null && q[1].channel === 'sms' && q[1].sentiment === 'concerned' && q[1].language === 'Spanish' && q[1].handoff === 'Billing question',
      q.map((c) => [c.name, c.who, c.sentiment, c.intent, c.language, c.handoff].join('/')).join(' | '));
    const textWait = q[1] ? Math.round((Date.now() - q[1].startedAt) / 60000) : -1;
    ok('a text waits from its latest message, a call from when it started', textWait >= 9 && textWait <= 12, textWait + ' min for the text');
    const [{ n: openExpected }] = await fake.sql(`select count(*)::int as n from public.cases where facility_id = '${cedar}' and status in ('new', 'assigned', 'in_progress') and department = 'Nursing'`);
    ok('contract: open cases counted with the case_status enum, as RLS shows them to a Nursing director', snap.openCases === openExpected && openExpected >= 2, snap.openCases + ' of expected ' + openExpected);
    ok('contract: open P1 cases listed with their number', snap.p1Cases.length === 1 && snap.p1Cases[0].id === openP1 && Number(snap.p1Cases[0].number) > 0, snap.p1Cases.map((c) => '#' + c.number + ' ' + c.title).join(', '));
    const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
    const leadCount = async () => (await fake.sql(`select count(*)::int as n from public.leads where facility_id = '${cedar}' and created_at >= '${midnight.toISOString()}'`))[0].n;
    const leadsBefore = await leadCount();
    ok('contract: inquiries today counted from leads', snap.inquiriesToday === leadsBefore, String(snap.inquiriesToday));
    const [{ d: deptNames }] = await fake.sql(`select public.facility_departments('${cedar}') as d`);
    ok('contract: building, console address and departments come from the backend',
      snap.facility.name === 'Cedar Glen Health & Rehab' && snap.facility.consoleUrl === fake.consoleUrl &&
      JSON.stringify(snap.facility.departments.map((d) => d.name)) === JSON.stringify(deptNames), snap.facility.departments.map((d) => d.name).join(', '));
    const b1 = await badge();
    ok('badge counts the live queue, red for a P1', b1.text === '2' && b1.color[0] === 229, b1.text + ' · ' + b1.title);
    const rejected = restLog().filter((l) => l.status >= 400);
    ok('contract: every query the extension sent was accepted by the schema', restLog().length >= 6 && rejected.length === 0,
      restLog().length + ' requests' + (rejected.length ? '; rejected: ' + rejected.map((l) => l.status + ' ' + l.path).join(', ') : ''));

    // -- The panel shows the live Line.
    await page.click('#t-line');
    await page.waitForFunction(() => document.querySelectorAll('.q-card').length === 2, null, { timeout: 5000 }).catch(() => {});
    const p1Banner = await page.locator('.banner-bad').first().textContent().catch(() => '');
    ok('panel shows the live Line and the open P1 with its case number', (await page.locator('.q-card').count()) === 2 && /5 Emergency · #\d+ · Fall with injury/.test(p1Banner) && (await page.locator('.banner-bad [data-act="case"]').count()) === 1, p1Banner.trim().slice(0, 70));
    await qaShot('live-line');
    const liveOpen = await openedBy(page, '.banner-bad[data-case-id="' + openP1 + '"] [data-act="case"]');
    ok('live "Open" goes to the building\'s own console at that case, never the sample console', liveOpen === fake.consoleUrl + '/#/cases/' + openP1 + '?fac=' + cedar, liveOpen);

    // -- Capture a referral: a lead the schema accepts, saved once even if sent twice.
    fake.resetStats();
    await sws(async (text) => { await self.__evenline.handleMenu({ menuItemId: 'ev-capture-selection', selectionText: text, pageUrl: 'https://portal.stbrendan.example/case-management/referrals/48213' }, { title: 'Discharge referral', url: 'https://portal.stbrendan.example/case-management/referrals/48213' }); }, SAMPLE);
    await page.waitForSelector('#capForm:not([hidden])', { timeout: 5000 });
    await page.click('#capSave');
    await page.waitForSelector('#capDone:not([hidden])', { timeout: 8000 }).catch(() => {});
    const leadRows = await fake.sql(`select id, name, for_whom, stage, source, payer, target_move_in::text as move_in, next_step, next_step_at is not null as has_next, org_id
                                     from public.leads where facility_id = '${cedar}' and for_whom like 'Ruth A. Holloway%'`);
    const L = leadRows[0] || {};
    ok('contract: captured referral saved as a lead (first admissions stage, referrer as inquirer, org stamped)',
      leadRows.length === 1 && L.stage === 'Referral' && L.source === 'referral' && L.org_id === org && /Monica Greer/.test(L.name) &&
      /^Ruth A. Holloway/.test(L.for_whom) && L.payer === 'Medicare A' && /-12-09$/.test(L.move_in || '') && /Phone \(901\) 555-0148/.test(L.next_step) && L.has_next,
      [L.name, L.for_whom, L.stage, L.source, L.move_in].join(' / '));
    const again = await sws((id) => self.__evenline.handle({ type: 'createLead', lead: { clientId: id, name: 'Ruth A. Holloway', referrer: 'St. Brendan Medical Center · Monica Greer, RN' } }).then((r) => r.row, (e) => ({ error: e.message })), L.id);
    const [{ n: sameLead }] = await fake.sql(`select count(*)::int as n from public.leads where for_whom like 'Ruth A. Holloway%'`);
    ok('saving the same referral again keeps one lead', again && again.id === L.id && sameLead === 1, JSON.stringify(again));
    const snapLead = await snapNow();
    ok('inquiries today rises with the new lead', snapLead.inquiriesToday === leadsBefore + 1, leadsBefore + ' → ' + snapLead.inquiriesToday);
    // The deliberate second save answers 409 (the lead exists), which the extension reads as "already saved".
    const leadRejects = restLog().filter((l) => l.status >= 400 && !(l.status === 409 && l.path === '/rest/v1/leads'));
    ok('contract: lead writes accepted by the schema (the repeat is a 409 the extension treats as saved)',
      leadRejects.length === 0 && restLog().filter((l) => l.status === 409).length === 1, leadRejects.map((l) => l.status + ' ' + l.path).join(', '));
    await page.click('#capAnother').catch(() => {});

    // -- Log a P1 call for Nursing: a case the schema accepts, and an honest alert outcome.
    fake.resetStats();
    await page.click('#t-call');
    await page.fill('#cCaller', 'Nora Ellison (daughter)');
    await page.fill('#cPhone', '(615) 555-0141');
    await page.fill('#cReason', 'Daughter says her father has new chest pain and is short of breath. Asked for the nurse to check on him now.');
    await page.click('.dept:has-text("Nursing")');
    await page.click('#prioSeg button[data-p="1"]');
    await page.click('#callSave');
    await page.waitForSelector('#callDone:not([hidden])', { timeout: 10000 }).catch(() => {});
    const cs = await fake.sql(`select id, number, priority::text as priority, department, source, category, status::text as status, sla_due_at, created_at, org_id, description
                               from public.cases where facility_id = '${cedar}' and description like '%chest pain%'`);
    const K = cs[0] || {};
    const slaMin = K.sla_due_at ? Math.round((Date.parse(K.sla_due_at) - Date.parse(K.created_at)) / 60000) : null;
    ok('contract: logged call saved as a case (P1 enum, department name, staff source, server SLA clock)',
      cs.length === 1 && K.priority === 'P1' && K.department === 'Nursing' && K.source === 'staff' && K.category === 'phone_call' && K.status === 'new' && K.org_id === org && slaMin === 15 && /Caller: Nora Ellison/.test(K.description),
      '#' + K.number + ' ' + [K.priority, K.department, K.source, slaMin + ' min SLA'].join(' / '));
    const sentNote = fake.stats.notify.find((n) => n.caseId === K.id);
    const outSent = await page.locator('#callDone .outcome').textContent().catch(() => '');
    ok('P1 alert goes through notify and the panel reports exactly what it did',
      sentNote && sentNote.sent === 1 && (await page.locator('#callDone .outcome-ok').count()) === 1 && /Family Concierge alerted the Nursing team/.test(outSent) && /does not phone anyone/.test(outSent) &&
      new RegExp('Case #' + K.number + ' created').test(await page.textContent('#callDone h3')), outSent.trim().slice(0, 110));
    await qaShot('live-logcall-p1-sent');
    const retry = await sws((id) => self.__evenline.handle({ type: 'createCase', case: { clientId: id, reason: 'Daughter says her father has new chest pain', department: 'nurse', departmentName: 'Nursing', priority: 1 } }).then((r) => r.row, (e) => ({ error: e.message })), K.id);
    const [{ n: sameCase }] = await fake.sql(`select count(*)::int as n from public.cases where description like '%chest pain%'`);
    ok('saving the same call again keeps one case and does not alert twice', retry && retry.fresh === false && retry.alert && retry.alert.status === 'already' && sameCase === 1, JSON.stringify(retry && retry.alert));

    // -- A P1 for a department this director can't see: saved, but nobody was paged, and the panel says so in red.
    await page.click('#callAnother');
    await page.fill('#cReason', 'Caller reports a strong smell of smoke near the laundry room.');
    await page.click('.dept:has-text("Housekeeping")');
    await page.click('#prioSeg button[data-p="1"]');
    await page.click('#callSave');
    await page.waitForSelector('#callDone:not([hidden])', { timeout: 10000 }).catch(() => {});
    const hk = await fake.sql(`select id, priority::text as priority, department from public.cases where description like '%smell of smoke%'`);
    const outBad = await page.locator('#callDone .outcome').textContent().catch(() => '');
    ok('P1 the user cannot alert: saved, and the panel says "Not paged — call the charge nurse now."',
      hk.length === 1 && hk[0].department === 'Housekeeping' && (await page.locator('#callDone .outcome-bad').count()) === 1 && /Not paged — call the charge nurse now\./.test(outBad) &&
      (await page.locator('#openCase').count()) === 0 && fake.stats.notify.some((n) => n.caseId === hk[0].id && n.status === 404), outBad.trim().slice(0, 100));
    await qaShot('live-logcall-p1-not-paged');
    const caseRejects = restLog().filter((l) => l.status >= 400 && !(l.status === 409 && l.path === '/rest/v1/cases'));
    ok('contract: case writes and reads accepted by the schema (the repeat is a 409 the extension treats as saved)',
      caseRejects.length === 0 && restLog().filter((l) => l.status === 409).length === 1, caseRejects.map((l) => l.status + ' ' + l.path).join(', '));
    await page.click('#callAnother');
    await page.click('#t-line');

    // -- Token refresh: on 401, one refresh shared by every request in flight.
    fake.resetStats();
    fake.expireAccess();
    const r401 = await poll();
    ok('expired access token: one refresh for all parallel requests, then the poll succeeds',
      fake.stats.refresh === 1 && fake.stats.refreshOk === 1 && fake.stats.unauthorized >= 2 && !r401.error,
      fake.stats.unauthorized + ' × 401, ' + fake.stats.refresh + ' refresh');
    // -- … and shortly before expiry, before any request is refused.
    fake.resetStats();
    await sws(async () => { const s = (await chrome.storage.session.get('evAuth')).evAuth; s.expiresAt = Date.now() + 60000; await chrome.storage.session.set({ evAuth: s }); });
    const rSoon = await poll();
    ok('token about to expire: refreshed once before the requests, no 401', fake.stats.refresh === 1 && fake.stats.unauthorized === 0 && !rSoon.error,
      fake.stats.refresh + ' refresh, ' + fake.stats.unauthorized + ' × 401');

    // -- Refresh refused (revoked or expired session): sign out cleanly, say so everywhere, once.
    await sws(async () => { const n = await chrome.notifications.getAll(); await Promise.all(Object.keys(n).map((id) => chrome.notifications.clear(id))); });
    fake.expireAccess();
    fake.revokeRefresh();
    fake.resetStats();
    const rOut = await poll();
    const sessOut = await session();
    ok('refresh refused: signed out cleanly, session forgotten, no patient data left on screen',
      rOut.error && rOut.error.code === 'signed_out' && rOut.queue.length === 0 && rOut.p1Cases.length === 0 && !sessOut.mem && !sessOut.disk && fake.stats.refresh === 1,
      rOut.error && rOut.error.message);
    const bOut = await badge();
    ok('badge turns to a red "!" saying since when it has not updated', bOut.text === '!' && bOut.color[0] === 229 && /not updating since \d{1,2}:\d{2}/.test(bOut.title), bOut.title);
    await poll();
    const nOut = await notes();
    ok('one sticky "sign in again" notification, not repeated by the next poll', JSON.stringify(nOut) === JSON.stringify(['health|auth']) && fake.stats.refresh === 1, nOut.join(', '));
    await page.waitForTimeout(500);
    ok('panel says signed out and offers sign-in', (await page.locator('.banner-bad', { hasText: 'Signed out of Family Concierge' }).count()) === 1 &&
      (await page.locator('.q-card').count()) === 0 && (await page.locator('[data-act="signin"]').count()) >= 1);
    await qaShot('live-signed-out');
    await opt.reload();
    await opt.waitForSelector('#emailForm:not([hidden])');
    ok('options shows "Signed out" with the email form and a way back to sample data', /Signed out/.test(await opt.textContent('#statusTitle')) && (await opt.isVisible('#useDemo')));
    await qaShot('live-options-signed-out', opt);

    // -- Sign in again ("Stay signed in" on): alert and badge clear.
    await sws((m) => self.__evenline.handle({ type: 'auth.sendCode', email: m.email, apiBase: m.url, anonKey: m.key }), { email: D.email, url: fake.url, key: fake.anonKey });
    const back = await sws((m) => self.__evenline.handle({ type: 'auth.verify', email: m.email, code: m.code, persist: true }).then((r) => ({ ok: true, n: r.facilities.length }), (e) => ({ ok: false, e: e.message })), { email: D.email, code: fake.code(D.email) });
    const b2 = await badge();
    ok('signing in again clears the notification and the "!"', back.ok && (await notes()).length === 0 && b2.text === '2', JSON.stringify(back) + ' badge ' + b2.text);
    const kept = await session();
    ok('"Stay signed in" also keeps the session in chrome.storage.local', !!(kept.disk && kept.disk.refreshToken === kept.mem.refreshToken));
    await sws(() => self.__evenline.handle({ type: 'auth.keep', persist: false }));
    ok('turning it off removes the copy on disk', !(await session()).disk && !!(await session()).mem);

    // -- Offline: keep the last data marked stale; alert after three failed checks; clear on recovery.
    fake.setDown(true);
    const off1 = await poll();
    await poll();
    const n2 = await notes();
    const b3 = await badge();
    await page.waitForTimeout(400);
    const staleShown = (await page.locator('.queue.stale').count()) === 1 && (await page.locator('.banner-warn', { hasText: 'Not updating since' }).count()) === 1;
    await qaShot('live-offline');
    await poll();
    const n3 = await notes();
    ok('offline: last data kept, marked stale, "!" badge', off1.error && off1.error.code === 'offline' && off1.queue.length === 2 && b3.text === '!' && staleShown, b3.title);
    ok('offline: no alert for a blip, one alert after 3 failed checks', n2.length === 0 && JSON.stringify(n3) === JSON.stringify(['health|offline']), n2.join(',') + ' → ' + n3.join(','));
    fake.setDown(false);
    await poll();
    const b4 = await badge();
    ok('back online: alert cleared, count back on the badge', (await notes()).length === 0 && b4.text === '2', b4.title);

    // -- A P1 notification click: the panel at that case, or the console at that case in that building.
    const opened = context.waitForEvent('page', { timeout: 6000 }).catch(() => null);
    const clicked = await sws((id) => self.__evenline.onNotification(id), 'p1|' + cedar + '|' + openP1);
    const focus = await sws(async () => (await chrome.storage.session.get('panelFocus')).panelFocus || null);
    const want = fake.consoleUrl + '/#/cases/' + openP1 + '?fac=' + cedar;
    let consoleAt = '';
    if (clicked === 'console') {
      const tab = await opened;
      if (tab) { await tab.waitForLoadState().catch(() => {}); consoleAt = tab.url(); await tab.close(); }
    }
    ok('P1 click opens the case in its building (side panel, else the console with ?fac=)',
      clicked === 'panel' || (clicked === 'console' && consoleAt === want), clicked + (clicked === 'console' ? ' ' + consoleAt : ''));
    ok('… and the open panel brings that case into view', await page.waitForSelector('.banner-bad.is-focus[data-case-id="' + openP1 + '"]', { timeout: 4000 }).then(() => true, () => false),
      focus ? 'focus ' + focus.kind + ' ' + focus.id.slice(-4) : 'focus taken by the panel');

    // -- Site access: only the Family Concierge server; dropped at sign-out.
    const pruned = await withPermissionSpy(['https://portal.stbrendan.example/*', 'https://mail.example.com/*', origin], () => sws(() => self.__evenline.setup()));
    ok('setup removes any other site access and keeps the Family Concierge server', pruned.installed && JSON.stringify(pruned.removed) === JSON.stringify(['https://portal.stbrendan.example/*', 'https://mail.example.com/*']), JSON.stringify(pruned.removed));
    fake.resetStats();
    await opt.reload();
    await opt.waitForSelector('#signOut:not([hidden])');
    const out = await withPermissionSpy([origin], async () => {
      await opt.click('#signOut');
      await opt.waitForSelector('#emailForm:not([hidden])', { timeout: 8000 });
    });
    const sAfter = await sws(async () => (await chrome.storage.local.get('settings')).settings);
    const sessAfter = await session();
    ok('sign out: session revoked on the server and forgotten here, server access given back, sample data again',
      fake.stats.logout === 1 && !sessAfter.mem && !sessAfter.disk && out.removed.includes(origin) && sAfter.mode === 'demo' && /sample data/.test(await opt.textContent('#statusTitle')),
      'removed ' + JSON.stringify(out.removed));

    // -- Accounts that are not community staff.
    const tryAs = (u) => sws(async (m) => {
      await self.__evenline.handle({ type: 'auth.sendCode', email: m.email, apiBase: m.url, anonKey: m.key });
      return null;
    }, { email: u.email, url: fake.url, key: fake.anonKey }).then(() => sws((m) => self.__evenline.handle({ type: 'auth.verify', email: m.email, code: m.code })
      .then(() => ({ ok: true }), (e) => ({ ok: false, code: e.code, message: e.message })), { email: u.email, code: fake.code(u.email) }));
    const fam = await tryAs(fake.users.family);
    const hire = await tryAs(fake.users.newhire);
    const sFinal = await sws(async () => (await chrome.storage.local.get('settings')).settings);
    ok('family and not-yet-added accounts are told why, and stay signed out',
      !fam.ok && fam.code === 'not_staff' && /family account/.test(fam.message) && !hire.ok && /isn.t on a Family Concierge community yet/.test(hire.message) &&
      !(await session()).mem && sFinal.mode === 'demo', fam.message + ' | ' + hire.message);
  } finally {
    await sws(async () => {
      await self.__evenline.saveSettings({ mode: 'demo', apiBase: '', anonKey: '', facilityId: 'cedar', role: '' });
      await chrome.storage.session.remove('evAuth'); await chrome.storage.local.remove(['evAuthKeep', 'health']);
      await self.__evenline.poll('test');
    }).catch(() => {});
    await fake.close();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
