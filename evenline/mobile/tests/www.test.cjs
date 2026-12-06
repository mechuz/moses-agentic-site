#!/usr/bin/env node
/* Checks the bundled web app (www/) the way the native shell will load it, plus native-bridge.js against a
 * fake Capacitor bridge. Run after `npm run sync:web`:
 *
 *   NODE_PATH=<dir with playwright> node tests/www.test.cjs
 *
 * 1. Browser mode: / redirects into the console, it renders with no console errors, CSP violations or 404s,
 *    marketing links point at the live site, and the bridge stays inert.
 * 2. Native mode (fake window.Capacitor, Android and iOS): splash hidden, status bar follows the page colour
 *    and theme, back button walks detail -> section -> home -> minimize, deep links and notification taps
 *    route, push registration hands out a token, P1 pushes buzz and toast, haptics fire on tab taps,
 *    external links leave the app, the theme survives a localStorage wipe via Preferences.
 * Screenshots go to tests/screens/.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const WWW = path.join(ROOT, 'www');
const SHOTS = path.join(__dirname, 'screens');
const SITE = 'https://mosesagentic.com';
let failures = 0;
let passes = 0;
function check(name, ok, info) {
  if (ok) { passes++; console.log('  PASS ' + name); } else { failures++; console.log('  FAIL ' + name + (info !== undefined ? '  -> ' + JSON.stringify(info) : '')); }
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
function serve() {
  const notFound = [];
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const f = path.join(WWW, path.normalize(p));
    if (!f.startsWith(WWW) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { notFound.push(p); res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(f).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, notFound, base: `http://127.0.0.1:${server.address().port}` })));
}

/* A stand-in for the bridge Capacitor injects: records every plugin call and keeps listeners callable. */
function fakeCapacitor({ platform, prefs }) {
  window.__calls = [];
  window.__listeners = {};
  const store = Object.assign({}, prefs || {});
  const rec = (plugin, method, result) => (opts) => { window.__calls.push({ plugin, method, opts: opts || {} }); return Promise.resolve(typeof result === 'function' ? result(opts || {}) : result); };
  const mk = (name, methods) => {
    const p = { addListener(ev, cb) { window.__listeners[name + ':' + ev] = cb; window.__calls.push({ plugin: name, method: 'addListener', opts: { eventName: ev } }); return { remove() {} }; } };
    for (const [m, r] of Object.entries(methods)) p[m] = rec(name, m, r);
    return p;
  };
  window.Capacitor = {
    isNativePlatform: () => true,
    getPlatform: () => platform,
    Plugins: {
      StatusBar: mk('StatusBar', { setStyle: undefined, setBackgroundColor: undefined }),
      SplashScreen: mk('SplashScreen', { hide: undefined }),
      App: mk('App', { minimizeApp: undefined, getInfo: { name: 'Evenline', id: 'com.mosesagentic.evenline', version: '1.0.0', build: '1' } }),
      Haptics: mk('Haptics', { impact: undefined, notification: undefined, selectionStart: undefined, selectionChanged: undefined, selectionEnd: undefined }),
      Preferences: mk('Preferences', {
        get: (o) => ({ value: Object.prototype.hasOwnProperty.call(store, o.key) ? store[o.key] : null }),
        set: (o) => { store[o.key] = o.value; },
        remove: (o) => { delete store[o.key]; }
      }),
      PushNotifications: mk('PushNotifications', {
        checkPermissions: { receive: 'prompt' }, requestPermissions: { receive: 'granted' }, register: undefined, createChannel: undefined
      })
    }
  };
  window.__prefs = store;
}

async function main() {
  if (!fs.existsSync(path.join(WWW, 'evenline', 'app', 'index.html'))) { console.error('www/ is missing: run npm run sync:web first'); process.exit(2); }
  fs.mkdirSync(SHOTS, { recursive: true });
  const { server, notFound, base } = await serve();
  const browser = await chromium.launch();

  async function open(opts) {
    const ctx = await browser.newContext(Object.assign({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: 'light', hasTouch: true }, opts.ctx || {}));
    const page = await ctx.newPage();
    const errors = [];
    const external = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    await ctx.route(SITE + '/**', (r) => { external.push(r.request().url()); r.fulfill({ status: 200, contentType: 'text/html', body: '<h1>site</h1>' }); });
    if (opts.native) await page.addInitScript(fakeCapacitor, { platform: opts.native.platform, prefs: opts.native.prefs || {} });
    if (opts.config) {
      await page.route('**/evenline/native/native-config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: 'window.EVENLINE_NATIVE_CONFIG = ' + JSON.stringify(opts.config) + ';' }));
    }
    return { ctx, page, errors, external };
  }
  const calls = (page, plugin, method) => page.evaluate(([p, m]) => window.__calls.filter((c) => c.plugin === p && (!m || c.method === m)), [plugin, method]);
  const fire = (page, key, data) => page.evaluate(([k, d]) => window.__listeners[k](d), [key, data]);
  const settle = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 30)))));
  async function shot(page, name) {
    await page.evaluate(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
    await page.screenshot({ path: path.join(SHOTS, name + '.png') });
    console.log('  shot tests/screens/' + name + '.png');
  }

  /* ---------------- 1. browser ---------------- */
  console.log('browser (bridge inert)');
  {
    const { ctx, page, errors, external } = await open({});
    await page.goto(base + '/');
    await page.waitForURL(/\/evenline\/app\/#\/today$/);
    await page.waitForSelector('#view > *');
    check('root redirects to /evenline/app/#/today', /\/evenline\/app\/#\/today$/.test(page.url()), page.url());
    check('console renders', await page.locator('#view > *').count() > 0);
    const api = await page.evaluate(() => ({ native: window.EvenlineNative.isNative, platform: window.EvenlineNative.platform, cls: document.documentElement.className }));
    check('EvenlineNative is inert in a browser', api.native === false && api.platform === 'web' && !/ev-native/.test(api.cls), api);
    check('push.enable() resolves null in a browser', (await page.evaluate(() => window.EvenlineNative.push.enable())) === null);
    const brand = await page.evaluate(() => [...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')).filter((h) => /evenline\/?$/.test(h)));
    check('marketing links point at the live site', brand.length > 0 && brand.every((h) => h.startsWith(SITE + '/evenline')), brand);
    const local = await page.evaluate(() => [...document.querySelectorAll('[src],[href]')].map((e) => e.getAttribute('src') || e.getAttribute('href')).filter((u) => /^\/evenline\//.test(u)));
    check('every local reference is under /evenline/app|assets|native', local.every((u) => /^\/evenline\/(app|assets|native)\//.test(u)), local.filter((u) => !/^\/evenline\/(app|assets|native)\//.test(u)));
    for (const r of ['line', 'cases', 'admissions', 'family']) { await page.evaluate((h) => { location.hash = h; }, '#/' + r); await page.waitForTimeout(150); }
    await page.waitForTimeout(300);
    check('no console errors or CSP violations', errors.length === 0, errors);
    check('no 404s', notFound.length === 0, notFound);
    check('no requests to the live site', external.length === 0, external);
    await ctx.close();
  }

  /* ---------------- 2. native: Android ---------------- */
  console.log('native (fake Capacitor, android)');
  {
    const { ctx, page, errors, external } = await open({ native: { platform: 'android', prefs: { 'ls:evenline-theme': 'dark' } }, config: { siteOrigin: SITE, push: { android: true, ios: true }, persistKeys: ['evenline-theme'], homeRoute: 'today' } });
    await page.goto(base + '/');
    await page.waitForURL(/#\/today$/);
    await page.waitForSelector('#view > *');
    await page.evaluate(() => window.EvenlineNative.ready);
    await settle(page);
    const html = await page.evaluate(() => ({ cls: document.documentElement.className, theme: document.documentElement.dataset.theme, ls: localStorage.getItem('evenline-theme'), native: window.EvenlineNative.isNative }));
    check('html marked ev-native ev-android', /ev-native/.test(html.cls) && /ev-android/.test(html.cls), html.cls);
    check('theme restored from Preferences after a storage wipe', html.theme === 'dark' && html.ls === 'dark', html);
    check('splash hidden after first paint', (await calls(page, 'SplashScreen', 'hide')).length === 1);
    let sb = await calls(page, 'StatusBar');
    const lastStyle = () => sb.filter((c) => c.method === 'setStyle').pop();
    const lastBg = () => sb.filter((c) => c.method === 'setBackgroundColor').pop();
    check('status bar: light text on the dark console', lastStyle() && lastStyle().opts.style === 'DARK', sb);
    check('status bar background matches the header (android)', lastBg() && /^#[0-9A-F]{6}$/.test(lastBg().opts.color) && parseInt(lastBg().opts.color.slice(1, 3), 16) < 60, lastBg());
    await shot(page, 'native-android-today-dark');

    // theme toggle -> status bar flips
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; localStorage.setItem('evenline-theme', 'light'); });
    await settle(page);
    sb = await calls(page, 'StatusBar');
    check('status bar: dark text after switching to light', lastStyle().opts.style === 'LIGHT', lastStyle());
    check('status bar background follows (light)', parseInt(lastBg().opts.color.slice(1, 3), 16) > 200, lastBg());
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.evaluate(() => Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }));
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.waitForTimeout(50);
    check('theme mirrored to Preferences on background', (await page.evaluate(() => window.__prefs['ls:evenline-theme'])) === 'light');
    await page.evaluate(() => Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }));
    await shot(page, 'native-android-today-light');

    // haptics on the tab bar
    const tab = page.locator('#tabbar a, #tabbar button').nth(1);
    if (await tab.count()) {
      await tab.click();
      await page.waitForTimeout(80);
      check('tab bar tap gives a selection haptic', (await calls(page, 'Haptics', 'selectionChanged')).length >= 1);
    } else check('tab bar present at phone width', false);

    // back button: detail -> section -> home -> minimize
    await page.evaluate(() => { location.hash = '#/line'; });
    await page.waitForTimeout(60);
    await page.evaluate(() => { location.hash = '#/line/demo-1'; });
    await page.waitForTimeout(60);
    await fire(page, 'App:backButton', { canGoBack: true });
    await page.waitForFunction(() => location.hash === '#/line');
    check('back from a detail returns to its section', (await page.evaluate(() => location.hash)) === '#/line');
    await fire(page, 'App:backButton', { canGoBack: true });
    await page.waitForFunction(() => location.hash === '#/today');
    check('back from a section goes home', (await page.evaluate(() => location.hash)) === '#/today');
    await fire(page, 'App:backButton', { canGoBack: false });
    check('back at home minimizes the app', (await calls(page, 'App', 'minimizeApp')).length === 1);
    await page.evaluate(() => window.addEventListener('evenline-native:back', (e) => { window.__backHandled = true; e.preventDefault(); }, { once: true }));
    await page.evaluate(() => { location.hash = '#/cases'; });
    await page.waitForTimeout(60);
    await fire(page, 'App:backButton', { canGoBack: true });
    await page.waitForTimeout(60);
    check('page can claim the back button (evenline-native:back)', (await page.evaluate(() => window.__backHandled && location.hash)) === '#/cases');

    // deep link
    await fire(page, 'App:appUrlOpen', { url: 'evenline://admissions' });
    await page.waitForTimeout(60);
    check('evenline:// deep link routes', (await page.evaluate(() => location.hash)) === '#/admissions');
    await fire(page, 'App:appUrlOpen', { url: SITE + '/evenline/app/#/cases' });
    await page.waitForTimeout(60);
    check('https app link routes', (await page.evaluate(() => location.hash)) === '#/cases');

    // push
    const ch = await calls(page, 'PushNotifications', 'createChannel');
    check('android channels created (p1, line, updates)', ch.map((c) => c.opts.id).join() === 'p1,line,updates', ch.map((c) => c.opts.id));
    check('no permission prompt at launch', (await calls(page, 'PushNotifications', 'requestPermissions')).length === 0);
    const tokenP = page.evaluate(() => new Promise((res) => {
      window.addEventListener('evenline-native:push-token', (e) => res({ event: e.detail }), { once: true });
      window.EvenlineNative.push.enable().then((t) => { window.__enabled = t; });
    }));
    await page.waitForFunction(() => window.__calls.some((c) => c.method === 'register'));
    await fire(page, 'PushNotifications:registration', { value: 'fcm-token-123' });
    const tok = await tokenP;
    await page.waitForFunction(() => window.__enabled !== undefined);
    check('push.enable(): permission -> register -> token', (await page.evaluate(() => window.__enabled)) === 'fcm-token-123' && tok.event.token === 'fcm-token-123' && tok.event.platform === 'android', tok);
    check('push token kept in Preferences', (await page.evaluate(() => window.__prefs['evenline.pushToken'])) === 'fcm-token-123');
    await fire(page, 'PushNotifications:pushNotificationReceived', { title: 'P1 · Fall reported', body: 'Room 214 · nurse paged', data: { priority: '1', case_id: '77' } });
    await page.waitForTimeout(80);
    const warn = (await calls(page, 'Haptics', 'notification')).filter((c) => c.opts.type === 'WARNING');
    check('foreground P1 push buzzes', warn.length >= 1);
    check('foreground push shows an in-app toast (android)', await page.locator('#toasts .toast', { hasText: 'Fall reported' }).count() === 1);
    await page.screenshot({ path: path.join(SHOTS, 'native-android-push-toast.png') });
    console.log('  shot tests/screens/native-android-push-toast.png');
    await fire(page, 'PushNotifications:pushNotificationActionPerformed', { actionId: 'tap', notification: { data: { case_id: '77' } } });
    await page.waitForTimeout(60);
    check('notification tap opens the case', (await page.evaluate(() => location.hash)) === '#/cases/77');
    await fire(page, 'PushNotifications:pushNotificationActionPerformed', { actionId: 'tap', notification: { data: { route: '/evenline/app/#/line/c-9' } } });
    await page.waitForTimeout(60);
    check('notification tap honours data.route', (await page.evaluate(() => location.hash)) === '#/line/c-9');

    // external link leaves the app
    await page.evaluate(() => { location.hash = '#/today'; });
    await page.waitForTimeout(100);
    await page.evaluate(() => { const a = document.createElement('a'); a.href = '/evenline/security.html'; a.id = 'ext'; a.textContent = 'x'; a.style.cssText = 'position:fixed;top:200px;left:20px;z-index:9999;padding:10px;background:#fff'; document.body.appendChild(a); });
    await Promise.all([page.waitForRequest(SITE + '/evenline/security.html').catch(() => null), page.click('#ext')]);
    await page.waitForTimeout(200);
    check('marketing links open the live site (system browser)', external.includes(SITE + '/evenline/security.html'), external);
    check('no console errors (android)', errors.length === 0, errors);
    await ctx.close();
  }

  /* ---------------- 3. native: iOS ---------------- */
  console.log('native (fake Capacitor, ios)');
  {
    const { ctx, page, errors } = await open({ ctx: { colorScheme: 'light' }, native: { platform: 'ios' } });
    await page.goto(base + '/evenline/app/#/line');
    await page.waitForSelector('#view > *');
    await page.evaluate(() => window.EvenlineNative.ready);
    await settle(page);
    const sb = await calls(page, 'StatusBar');
    check('ios: status bar style set, no background colour call', sb.some((c) => c.method === 'setStyle') && !sb.some((c) => c.method === 'setBackgroundColor'), sb);
    check('ios: push available by default, no channels', (await page.evaluate(() => window.EvenlineNative.push.available)) === true && (await calls(page, 'PushNotifications', 'createChannel')).length === 0);
    await fire(page, 'PushNotifications:pushNotificationReceived', { title: 'New lead', body: 'Inquiry', data: {} });
    await page.waitForTimeout(60);
    check('ios: no in-app toast (system banner shows instead)', await page.locator('#toasts .toast', { hasText: 'New lead' }).count() === 0);
    await shot(page, 'native-ios-line-light');
    check('no console errors (ios)', errors.length === 0, errors);
    await ctx.close();
  }

  /* ---------------- 4. native: Android without google-services.json ---------------- */
  console.log('native (android, push not configured)');
  {
    const { ctx, page } = await open({ native: { platform: 'android' } });
    await page.goto(base + '/');
    await page.waitForSelector('#view > *');
    await settle(page);
    const cfgPush = await page.evaluate(() => window.EVENLINE_NATIVE_CONFIG.push.android);
    const avail = await page.evaluate(() => window.EvenlineNative.push.available);
    const reg = await calls(page, 'PushNotifications');
    check('android push stays off until google-services.json exists (register() would crash)', cfgPush === false ? (avail === false && reg.length === 0) : true, { cfgPush, avail, reg });
    check('push.enable() is a safe no-op then', cfgPush === false ? (await page.evaluate(() => window.EvenlineNative.push.enable())) === null : true);
    await ctx.close();
  }

  await browser.close();
  server.close();
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
