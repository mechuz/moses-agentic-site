// End-to-end check: loads the unpacked extension in Chromium, drives the side panel and
// service worker, asserts behaviour, and writes 400×800 screenshots to store/.
// Usage: xvfb-run -a node evenline/chrome-extension/tools/verify.cjs   (or HEADLESS=1 node …)
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');

const EXT = path.resolve(__dirname, '..');
const OUT = path.join(EXT, 'store', 'screens');
fs.mkdirSync(OUT, { recursive: true });

const SAMPLE = fs.readFileSync(path.join(__dirname, 'parse.test.mjs'), 'utf8').match(/portal: `([\s\S]*?)`,/)[1];

const results = [];
const ok = (name, cond, detail) => { results.push({ name, pass: !!cond, detail }); console.log((cond ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : '')); };

async function main() {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'evenline-ext-'));
  const headless = !!process.env.HEADLESS;
  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chromium',
    headless,
    viewport: { width: 400, height: 800 },
    deviceScaleFactor: 2,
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

  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push('[panel] ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('[panel] ' + m.text()); });
  const panelUrl = 'chrome-extension://' + extId + '/sidepanel.html';

  const shot = async (name) => {
    await page.mouse.move(1, 1);
    await page.waitForTimeout(150);
    await page.evaluate(() => { document.getElementById('toast').classList.remove('show'); if (document.activeElement) document.activeElement.blur(); });
    await page.waitForTimeout(450); await page.screenshot({ path: path.join(OUT, name + '.png') }); console.log('  screenshot store/screens/' + name + '.png'); };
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
  await page.click('#prioSeg button[data-p="3"]');
  await shot('panel-logcall-light');
  await setScheme('dark');
  await page.click('#prioSeg button[data-p="1"]');
  ok('P1 shows 911 guidance', await page.isVisible('#p1Warn'));
  await shot('panel-logcall-p1-dark');
  await page.click('#prioSeg button[data-p="3"]');
  const casesBefore = await page.textContent('#kCases');
  await page.click('#callSave');
  await page.waitForSelector('#callDone:not([hidden])');
  const casesAfter = await page.textContent('#kCases');
  ok('case created and open-case count rises', Number(casesAfter) === Number(casesBefore) + 1, casesBefore + ' → ' + casesAfter);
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
  ok('panel shows P1 banner for simulated case', (await page.locator('.banner-bad').allTextContents()).some((t) => t.includes(sim.case.title)), sim.case.title);
  await shot('panel-line-p1-dark');
  await setScheme('light');
  await shot('panel-line-p1-light');

  // ---------- Read-this-page permission flow (panel opened as a tab: active tab is not a web page) ----------
  await page.click('#t-capture');
  if (await page.isVisible('#capDone')) await page.click('#capAnother');
  await page.click('#readPage');
  await page.waitForSelector('#permCard:not([hidden])', { timeout: 4000 }).catch(() => {});
  ok('unreadable page shows a clear fallback', await page.isVisible('#permCard'), await page.textContent('#permTitle'));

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
  await opt.setViewportSize({ width: 900, height: 1400 });
  await opt.emulateMedia({ colorScheme: 'light' });
  await opt.goto('chrome-extension://' + extId + '/options.html');
  await opt.waitForSelector('.fac');
  ok('options lists 7 demo buildings', (await opt.locator('.fac').count()) === 7);
  ok('demo mode hides Disconnect, shows connect form', !(await opt.isVisible('#disconnect')) && (await opt.isVisible('#connectForm')));
  await opt.waitForTimeout(300);
  await opt.screenshot({ path: path.join(OUT, 'options-light.png'), fullPage: true });
  await opt.emulateMedia({ colorScheme: 'dark' });
  await opt.waitForTimeout(200);
  await opt.screenshot({ path: path.join(OUT, 'options-dark.png'), fullPage: true });
  // Theme override from options reaches the panel.
  await opt.click('#themeSeg button[data-theme="dark"]');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.waitForTimeout(400);
  ok('theme override applies to panel', (await page.getAttribute('html', 'data-theme')) === 'dark');
  await opt.click('#themeSeg button[data-theme="system"]');
  // Live mode with an unreachable API shows an honest error, then back to demo.
  await sw.evaluate(async () => {
    await self.__evenline.saveSettings({ mode: 'live', apiBase: 'https://evenline-api.invalid', anonKey: 'x', accessToken: 'y', facilityId: '00000000-0000-0000-0000-000000000000' });
    await self.__evenline.poll('test');
  });
  await page.waitForTimeout(700);
  ok('offline/live error is surfaced', await page.locator('.banner-warn').count() === 1, (await page.locator('.banner-warn').allTextContents()).join(' '));
  await sw.evaluate(async () => { await self.__evenline.saveSettings({ mode: 'demo', apiBase: '', anonKey: '', accessToken: '', facilityId: 'cedar' }); await self.__evenline.poll('test'); });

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

  ok('no runtime errors', errors.length === 0, errors.slice(0, 5).join(' | '));
  await context.close();
  fs.rmSync(userDataDir, { recursive: true, force: true });
  const failed = results.filter((r) => !r.pass);
  console.log('\n' + (results.length - failed.length) + '/' + results.length + ' checks passed');
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
