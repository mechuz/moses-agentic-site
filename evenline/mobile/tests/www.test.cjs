#!/usr/bin/env node
/* Checks the bundled web app (www/) the way the native shell will load it, plus native-bridge.js against a
 * fake Capacitor bridge. Run after `npm run sync:web`:
 *
 *   NODE_PATH=<dir with playwright> node tests/www.test.cjs
 *
 * The local server answers like Capacitor's (Android WebViewLocalServer html5 mode, iOS Router): a path whose last
 * segment has no file extension (/, /concierge/app/) gets the root www/index.html. Pages open at server.appStartPath
 * from capacitor.config.ts, as the native shell does.
 *
 * 0. Static: no inline scripts or inline event handlers in any bundled page (script-src 'self').
 * 1. Browser mode: the start page renders with no console errors, CSP violations or 404s, the root fallback
 *    forwards to the console (keeping #/route), no in-app link leads to the marketing home (pricing), and the
 *    bridge stays inert.
 * 2. Native mode (fake window.Capacitor, Android and iOS): splash hidden, system bar icons follow the page colour
 *    and theme with no bar colour calls (edge to edge), the wide (tablet) layout clears emulated safe-area insets,
 *    older Android WebViews keep light icons on the padded night bars, back button walks detail -> section -> home -> minimize, deep links and notification taps route, push
 *    registration hands out a token, P1 pushes buzz and toast, haptics fire on tab taps, external links leave the
 *    app, the theme survives a localStorage wipe via Preferences.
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
const START = (/appStartPath:\s*'([^']+)'/.exec(fs.readFileSync(path.join(ROOT, 'capacitor.config.ts'), 'utf8')) || [])[1] || '/index.html';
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
    if (!p.split('/').pop().includes('.')) p = '/index.html';   // like Capacitor: no extension -> root index.html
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
      // Capacitor 9 core plugin. StatusBar stays in the fake only to catch colour calls that no longer work edge to edge.
      SystemBars: mk('SystemBars', { setStyle: undefined, hide: undefined, show: undefined }),
      StatusBar: mk('StatusBar', { setStyle: undefined, setBackgroundColor: undefined, setOverlaysWebView: undefined }),
      SplashScreen: mk('SplashScreen', { hide: undefined }),
      App: mk('App', { minimizeApp: undefined, getInfo: { name: 'Family Concierge', id: 'com.mosesagentic.familyconcierge', version: '1.0.0', build: '1' } }),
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
  if (!fs.existsSync(path.join(WWW, 'concierge', 'app', 'index.html'))) { console.error('www/ is missing: run npm run sync:web first'); process.exit(2); }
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
      await page.route('**/concierge/native/native-config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: 'window.EVENLINE_NATIVE_CONFIG = ' + JSON.stringify(opts.config) + ';' }));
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

  /* ---------------- 0. static ---------------- */
  console.log('static (bundled pages)');
  {
    const pages = [];
    (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else if (f.endsWith('.html')) pages.push(f); } })(WWW);
    const inline = pages.filter((f) => /<script(?![^>]*\ssrc=)[^>]*>/i.test(fs.readFileSync(f, 'utf8')));
    const handlers = pages.filter((f) => /<[a-z][^>]*\son[a-z]+\s*=/i.test(fs.readFileSync(f, 'utf8')));
    check('no inline <script> in any bundled page', pages.length > 1 && inline.length === 0, inline.map((f) => path.relative(WWW, f)));
    check('no inline event handlers in any bundled page', handlers.length === 0, handlers.map((f) => path.relative(WWW, f)));
    check('start page from capacitor.config.ts exists in www/', fs.existsSync(path.join(WWW, START)), START);
  }

  /* ---------------- 1. browser ---------------- */
  console.log('browser (bridge inert)');
  {
    const { ctx, page, errors, external } = await open({});
    await page.goto(base + START);
    await page.waitForSelector('#view > *');
    check('console renders at the start page (' + START + ')', new URL(page.url()).pathname === START && await page.locator('#view > *').count() > 0, page.url());
    const api = await page.evaluate(() => ({ native: window.EvenlineNative.isNative, platform: window.EvenlineNative.platform, cls: document.documentElement.className }));
    check('EvenlineNative is inert in a browser', api.native === false && api.platform === 'web' && !/ev-native/.test(api.cls), api);
    check('push.enable() resolves null in a browser', (await page.evaluate(() => window.EvenlineNative.push.enable())) === null);
    const local = await page.evaluate(() => [...document.querySelectorAll('[src],[href]')].map((e) => e.getAttribute('src') || e.getAttribute('href')).filter((u) => /^\/concierge\//.test(u)));
    check('every local reference is under /concierge/app|assets|native', local.every((u) => /^\/concierge\/(app|assets|native)\//.test(u)), local.filter((u) => !/^\/concierge\/(app|assets|native)\//.test(u)));
    const offsite = async () => page.evaluate(() => [...document.querySelectorAll('a[href]')].map((a) => [a.getAttribute('href'), a.textContent.trim()]).filter(([h]) => /^https?:/.test(h)));
    const allOffsite = [];
    for (const r of ['today', 'more', 'settings/account', 'line', 'cases', 'admissions', 'family']) {
      await page.evaluate((h) => { location.hash = h; }, '#/' + r); await page.waitForTimeout(150);
      allOffsite.push(...await offsite());
    }
    const pages = [...new Set(allOffsite.map(([h]) => h.split('#')[0]))];
    check('no in-app link leads to the marketing home or pricing', pages.length > 0 && pages.every((h) => h.startsWith(SITE + '/') && !/\/concierge\/?$|pricing/i.test(h)), pages);
    await page.evaluate(() => { location.hash = '#/more'; }); await page.waitForTimeout(150);
    const help = await page.evaluate(() => { const a = [...document.querySelectorAll('#view a[href]')].find((x) => /Help and support/.test(x.textContent)); return a && a.getAttribute('href'); });
    check('More > Help and support opens the support page (contacts, account deletion)', help === SITE + '/concierge/support.html', help);
    const brand = await page.evaluate(() => { const a = document.querySelector('a.brand'); return a && a.getAttribute('href'); });
    check('logo goes home inside the app', brand === '#/today', brand);
    await page.waitForTimeout(300);
    check('no console errors or CSP violations', errors.length === 0, errors);
    check('no 404s', notFound.length === 0, notFound);
    check('no requests to the live site', external.length === 0, external);

    // Capacitor answers extensionless paths with the root index.html, which forwards to the console file.
    for (const [from, hash] of [['/', '#/today'], ['/concierge/app/', '#/today'], ['/concierge/app/#/cases', '#/cases'], ['/concierge/', '#/today']]) {
      await page.goto(base + from);
      const ok = await page.waitForURL((u) => u.pathname === START && u.hash === hash, { timeout: 4000 }).then(() => true, () => false);
      check(`root fallback: ${from} -> ${START}${hash}`, ok, page.url());
    }
    await page.waitForSelector('#view > *');
    check('no console errors after the fallback redirects', errors.length === 0, errors);
    await ctx.close();
  }

  /* ---------------- 2. native: Android ---------------- */
  console.log('native (fake Capacitor, android)');
  {
    const { ctx, page, errors, external } = await open({ native: { platform: 'android', prefs: { 'ls:evenline-theme': 'dark' } }, config: { siteOrigin: SITE, push: { android: true, ios: true }, persistKeys: ['evenline-theme'], homeRoute: 'today' } });
    await page.goto(base + START);
    await page.waitForSelector('#view > *');
    await page.evaluate(() => window.EvenlineNative.ready);
    await settle(page);
    const html = await page.evaluate(() => ({ cls: document.documentElement.className, theme: document.documentElement.dataset.theme, ls: localStorage.getItem('evenline-theme'), native: window.EvenlineNative.isNative }));
    check('html marked ev-native ev-android', /ev-native/.test(html.cls) && /ev-android/.test(html.cls), html.cls);
    check('theme restored from Preferences after a storage wipe', html.theme === 'dark' && html.ls === 'dark', html);
    check('splash hidden after first paint', (await calls(page, 'SplashScreen', 'hide')).length === 1);
    let bars = await calls(page, 'SystemBars', 'setStyle');
    const last = (bar) => bars.filter((c) => c.opts.bar === bar).pop();
    check('edge to edge on a current WebView (data-edge=edge)', (await page.evaluate(() => document.documentElement.dataset.edge)) === 'edge');
    check('system bars: light status bar icons on the dark console', last('StatusBar') && last('StatusBar').opts.style === 'DARK', bars);
    check('system bars: light navigation bar icons on the dark tab bar', last('NavigationBar') && last('NavigationBar').opts.style === 'DARK', bars);
    await shot(page, 'native-android-today-dark');

    // theme toggle -> icons flip
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; localStorage.setItem('evenline-theme', 'light'); });
    await settle(page);
    bars = await calls(page, 'SystemBars', 'setStyle');
    check('system bars: dark status bar icons after switching to light', last('StatusBar').opts.style === 'LIGHT', last('StatusBar'));
    check('system bars: dark navigation bar icons after switching to light', last('NavigationBar').opts.style === 'LIGHT', last('NavigationBar'));
    const legacy = await calls(page, 'StatusBar');
    check('no bar colour or overlay calls (they do nothing edge to edge on Android 15+)', legacy.length === 0, legacy);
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
    // Only arrives when App Links / Universal Links are switched on (package.json evenline.appLinks); the bridge is ready.
    await fire(page, 'App:appUrlOpen', { url: SITE + '/concierge/app/#/cases' });
    await page.waitForTimeout(60);
    check('bridge routes an https console URL it is handed', (await page.evaluate(() => location.hash)) === '#/cases');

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
    await fire(page, 'PushNotifications:pushNotificationActionPerformed', { actionId: 'tap', notification: { data: { route: '/concierge/app/#/line/c-9' } } });
    await page.waitForTimeout(60);
    check('notification tap honours data.route', (await page.evaluate(() => location.hash)) === '#/line/c-9');

    // external link leaves the app
    await page.evaluate(() => { location.hash = '#/today'; });
    await page.waitForTimeout(100);
    await page.evaluate(() => { const a = document.createElement('a'); a.href = '/concierge/security.html'; a.id = 'ext'; a.textContent = 'x'; a.style.cssText = 'position:fixed;top:200px;left:20px;z-index:9999;padding:10px;background:#fff'; document.body.appendChild(a); });
    await Promise.all([page.waitForRequest(SITE + '/concierge/security.html').catch(() => null), page.click('#ext')]);
    await page.waitForTimeout(200);
    check('marketing links open the live site (system browser)', external.includes(SITE + '/concierge/security.html'), external);
    check('no console errors (android)', errors.length === 0, errors);
    await ctx.close();
  }

  /* ---------------- 3. native: iOS ---------------- */
  console.log('native (fake Capacitor, ios)');
  {
    const { ctx, page, errors } = await open({ ctx: { colorScheme: 'light' }, native: { platform: 'ios' } });
    await page.goto(base + START + '#/line');
    await page.waitForSelector('#view > *');
    await page.evaluate(() => window.EvenlineNative.ready);
    await settle(page);
    const sb = await calls(page, 'SystemBars', 'setStyle');
    check('ios: status bar icons dark on the light console (one setStyle, no bar option)', sb.length >= 1 && sb[sb.length - 1].opts.style === 'LIGHT' && !sb.some((c) => c.opts.bar), sb);
    check('ios: no StatusBar plugin calls', (await calls(page, 'StatusBar')).length === 0);
    check('ios: push available by default, no channels', (await page.evaluate(() => window.EvenlineNative.push.available)) === true && (await calls(page, 'PushNotifications', 'createChannel')).length === 0);
    await fire(page, 'PushNotifications:pushNotificationReceived', { title: 'New lead', body: 'Inquiry', data: {} });
    await page.waitForTimeout(60);
    check('ios: no in-app toast (system banner shows instead)', await page.locator('#toasts .toast', { hasText: 'New lead' }).count() === 0);
    await shot(page, 'native-ios-line-light');
    check('no console errors (ios)', errors.length === 0, errors);
    await ctx.close();
  }

  /* ---------------- 3b. native: iPad landscape with safe areas ---------------- */
  console.log('native (ios, iPad landscape, status bar and home indicator insets)');
  {
    const { ctx, page, errors } = await open({ ctx: { viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1 }, native: { platform: 'ios' } });
    const cdp = await ctx.newCDPSession(page);
    const emulated = await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 24, bottom: 20, left: 0, right: 0 } }).then(() => true, () => false);
    if (!emulated) check('safe-area emulation available in this Chromium (skipping wide-layout checks)', true);
    else {
      for (const r of ['today', 'line']) {
        await page.goto(base + START + '#/' + r);
        await page.waitForSelector('#view > *');
        await page.waitForTimeout(250);
        const m = await page.evaluate(() => {
          const top = document.querySelector('.top'); const brand = document.querySelector('a.brand'); const h1 = document.querySelector('.top h1'); const line = document.querySelector('.line');
          return { topPad: parseFloat(getComputedStyle(top).paddingTop), brandTop: brand.getBoundingClientRect().top, h1Top: h1.getBoundingClientRect().top, lineBottom: line ? line.getBoundingClientRect().bottom : null, vh: innerHeight };
        });
        check(`wide layout clears the status bar (#/${r}: header, logo, title below 24 px)`, m.topPad === 24 && m.brandTop >= 24 && m.h1Top >= 24, m);
        if (r === 'line') check('the Line panes stop above the home indicator', m.lineBottom !== null && m.lineBottom <= m.vh - 20 + 0.5, m);
      }
      await shot(page, 'native-ipad-line-insets');
    }
    check('no console errors (iPad)', errors.length === 0, errors);
    await ctx.close();
  }

  /* ---------------- 4. native: Android with a WebView older than 140 ---------------- */
  console.log('native (android, WebView 120: padded bars)');
  {
    const ua = 'Mozilla/5.0 (Linux; Android 15; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.6099.230 Mobile Safari/537.36';
    const { ctx, page, errors } = await open({ ctx: { userAgent: ua, colorScheme: 'light' }, native: { platform: 'android', prefs: { 'ls:evenline-theme': 'light' } } });
    await page.goto(base + START);
    await page.waitForSelector('#view > *');
    await page.evaluate(() => window.EvenlineNative.ready);
    await settle(page);
    const bars = await calls(page, 'SystemBars', 'setStyle');
    check('old WebView: data-edge=padded (Capacitor pads the WebView, bars sit on the night window)', (await page.evaluate(() => document.documentElement.dataset.edge)) === 'padded');
    check('old WebView: light icons on both bars even with the light theme', bars.length === 2 && bars.every((c) => c.opts.style === 'DARK'), bars);
    check('no console errors (old WebView)', errors.length === 0, errors);
    await ctx.close();
  }

  /* ---------------- 5. native: Android without google-services.json ---------------- */
  console.log('native (android, push not configured)');
  {
    const { ctx, page } = await open({ native: { platform: 'android' } });
    await page.goto(base + START);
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
