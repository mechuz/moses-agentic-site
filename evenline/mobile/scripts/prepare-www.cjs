#!/usr/bin/env node
/* Second half of scripts/sync-web.sh: adapts the copied PWA in www/ for the native shell.
 * Usage: node scripts/prepare-www.cjs <www dir>
 * Idempotent, and only touches www/ (never public/). */
'use strict';
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const OUT = path.resolve(process.argv[2] || path.join(__dirname, '..', 'www'));
const MOBILE = path.resolve(__dirname, '..');
const APP = path.join(OUT, 'concierge', 'app');
const NATIVE = path.join(OUT, 'concierge', 'native');
const SITE = (process.env.EVENLINE_SITE_ORIGIN || 'https://mosesagentic.com').replace(/\/$/, '');
const flag = (name, dflt) => { const v = process.env[name]; return v === undefined || v === '' ? dflt : /^(1|true|yes|on)$/i.test(v); };
const pkg = require(path.join(MOBILE, 'package.json'));
const FLAGS = Object.assign({ liveSignIn: false, appLinks: false }, pkg.evenline || {});

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}
const rel = (p) => path.relative(OUT, p);

// 1a. Links that make sense in a browser but not in an installed app (bundled copy only):
//     - the brand logo goes home (#/today) instead of opening the marketing site
//     - "About Family Concierge" becomes "Help and support" on the support page (contacts, account deletion, text controls),
//       which is also the store listings' support URL. No in-app link leads to the marketing home or its pricing.
function nativeLinks(file, rules) {
  const f = path.join(APP, file);
  let src = fs.readFileSync(f, 'utf8');
  for (const [re, to, what] of rules) {
    if (re.test(src)) { src = src.replace(re, to); console.log(`  ${what} (${file})`); }
    else console.warn(`  prepare-www: WARNING ${what}: pattern not found in ${file}; the PWA changed, update prepare-www.cjs`);
  }
  fs.writeFileSync(f, src);
}
nativeLinks('index.html', [
  [/(<a class="brand"[^>]*?href=")\/concierge\/(")/, '$1#/today$2', 'brand logo -> #/today'],
  [/<a href="\/concierge\/">((?:(?!<\/a>)[\s\S])*?)About Family Concierge<\/a>/, '<a href="/concierge/support.html">$1Help and support</a>', 'sidebar "About Family Concierge" -> Help and support']
]);
nativeLinks('app.js', [
  [/(about:\s*SITE\s*\+\s*')\/concierge\/(')/, '$1/concierge/support.html$2', 'LINKS.about -> support page'],
  [/(extLink\(LINKS\.about,\s*')About Family Concierge(')/, '$1Help and support$2', 'More > "About Family Concierge" -> Help and support']
]);

// 1b. Marketing links -> absolute URLs on the live site. Anything under /concierge/app|assets|native stays local.
//    Matches the path when it starts a quoted string or url(...): href="/concierge/", '/concierge/security.html'.
//    A string appended to something else (SITE + '/concierge/privacy.html') is already absolute and is left alone.
const EXTERNAL = /(?<!\+\s*)(["'`(=]\s*)\/concierge(\/(?!app\/|assets\/|native\/)[^"'`()\s>]*)?(?=["'`)\s>])/g;
let rewrites = 0;
for (const f of walk(APP)) {
  if (!/\.(html|js|css|webmanifest)$/.test(f) || path.basename(f) === 'sw.js') continue;
  const src = fs.readFileSync(f, 'utf8');
  let n = 0;
  const out = src.replace(EXTERNAL, (m, pre, rest) => { n++; return pre + SITE + '/concierge' + (rest || '/'); });
  if (n) { fs.writeFileSync(f, out); rewrites += n; console.log(`  rewrote ${n} marketing link(s) in ${rel(f)}`); }
}

// 2. Bridge scripts in app/index.html, before </head> so the html classes exist before first paint.
const indexPath = path.join(APP, 'index.html');
let html = fs.readFileSync(indexPath, 'utf8');
if (/native-bridge\.js/.test(html)) {
  console.log('  app/index.html already includes native-bridge.js; not injecting');
} else {
  const tags = '  <script src="/concierge/native/native-config.js"></script>\n  <script src="/concierge/native/native-bridge.js"></script>\n';
  if (!/<\/head>/i.test(html)) throw new Error('app/index.html has no </head>');
  html = html.replace(/<\/head>/i, tags + '</head>');
  console.log('  injected native-config.js + native-bridge.js into app/index.html');
}
// Safe-area padding for the wide layout (tablets, landscape phones), which the PWA only does for phones. After the
// last stylesheet so it wins on equal specificity.
if (/native\.css/.test(html)) {
  console.log('  app/index.html already links native.css; not injecting');
} else {
  const links = html.match(/<link rel="stylesheet"[^>]*>/gi) || [];
  if (!links.length) throw new Error('app/index.html links no stylesheet; cannot place native.css');
  const lastLink = links[links.length - 1];
  html = html.replace(lastLink, lastLink + '\n  <link rel="stylesheet" href="/concierge/native/native.css">');
  console.log('  linked native.css (safe areas in the wide layout) after ' + (/href="([^"]+)"/.exec(lastLink) || [])[1]);
}
// Optional CSP relaxation for WebViews without document-start injection (Capacitor then inlines its bridge).
if (flag('EVENLINE_CSP_INLINE', false)) {
  html = html.replace(/script-src 'self'(?! 'unsafe-inline')/, "script-src 'self' 'unsafe-inline'");
  console.log("  CSP: script-src now allows 'unsafe-inline' (EVENLINE_CSP_INLINE=1)");
}
// The web manifest only matters for browser installs; inside the app it would just be fetched for nothing.
html = html.replace(/\s*<link rel="manifest"[^>]*>/i, '');
fs.writeFileSync(indexPath, html);

// 3. Service worker stub. app.js registers /concierge/app/sw.js whenever the page is on https (which Android's
//    https://localhost is). The real worker caches cache-first; inside a binary that means stale files after
//    every update. This one clears any old caches and unregisters itself.
fs.writeFileSync(path.join(APP, 'sw.js'), `/* Family Concierge native shell: the app bundle is already offline, so no worker is needed.
   Clears caches from any earlier worker and unregisters itself. Generated by scripts/prepare-www.cjs. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.map((k) => caches.delete(k))))
    .then(() => self.registration.unregister()));
});
`);

// 4. native-config.js: build facts the bridge reads.
let commit = null;
try { commit = execSync('git rev-parse --short HEAD', { cwd: MOBILE, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch (e) { /* not a git checkout */ }
const hasGoogleServices = fs.existsSync(path.join(MOBILE, 'android', 'app', 'google-services.json'));
const config = {
  appVersion: pkg.version,
  web: { commit, builtAt: new Date().toISOString() },
  siteOrigin: SITE,
  appUrl: SITE + '/concierge/app/',
  push: { android: flag('EVENLINE_PUSH_ANDROID', hasGoogleServices), ios: flag('EVENLINE_PUSH_IOS', true) },
  persistKeys: ['evenline-theme'],
  homeRoute: 'today'
};
fs.mkdirSync(NATIVE, { recursive: true });
fs.writeFileSync(path.join(NATIVE, 'native-config.js'),
  '/* Generated by scripts/prepare-www.cjs. Do not edit; rerun npm run sync:web. */\n' +
  'window.EVENLINE_NATIVE_CONFIG = ' + JSON.stringify(config, null, 2) + ';\n');
console.log(`  native-config.js: push android=${config.push.android} ios=${config.push.ios}` +
  (config.push.android ? '' : ' (add android/app/google-services.json to enable Android push)'));

// 5. Root page. Capacitor starts at server.appStartPath (/concierge/app/index.html, see capacitor.config.ts), but it
//    answers every path without a file extension (/concierge/app/, /concierge/) with this root index.html, so this
//    page forwards to the console file, keeping any #/route. Same strict CSP as the PWA: no inline script, no
//    inline style (no <style>, no style= attribute, no 'unsafe-inline'); its look comes from start.css.
fs.writeFileSync(path.join(NATIVE, 'start.js'), `/* Generated by scripts/prepare-www.cjs. Forwards the root page to the console, keeping any #/route. */
location.replace('/concierge/app/index.html' + (location.hash.length > 2 ? location.hash : '#/today'));
`);
fs.writeFileSync(path.join(NATIVE, 'start.css'), `/* Generated by scripts/prepare-www.cjs. Root page (www/index.html), shown only for a moment or without JavaScript. */
html, body { margin: 0; height: 100%; background: #0A0E1A; color: #F5F5F7; font: 16px -apple-system, system-ui, sans-serif; }
a { color: #FFC46B; }
.start-fallback { padding: 24px; }
`);
const ROOT_CSP = "default-src 'self'; script-src 'self'; style-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'";
const rootHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta http-equiv="Content-Security-Policy" content="${ROOT_CSP}">
  <title>Family Concierge</title>
  <link rel="stylesheet" href="/concierge/native/start.css">
  <script src="/concierge/native/start.js"></script>
</head>
<body><noscript><p class="start-fallback"><a href="/concierge/app/index.html">Open Family Concierge</a></p></noscript></body>
</html>
`;
// Guard: the root page must stay CSP-strict (this is what the stores and our own CSP rules expect).
const inlineProblems = [
  [/<style[\s>]/i, 'an inline <style> element'],
  [/\sstyle\s*=/i, 'a style= attribute'],
  [/'unsafe-inline'|'unsafe-eval'/, "'unsafe-inline' or 'unsafe-eval' in the CSP"],
  [/<script(?![^>]*\ssrc=)[^>]*>/i, 'an inline <script>'],
  [/\son[a-z]+\s*=/i, 'an inline event handler']
].filter(([re]) => re.test(rootHtml)).map(([, what]) => what);
if (inlineProblems.length) throw new Error('prepare-www: root index.html is not CSP-strict: ' + inlineProblems.join(', '));
fs.writeFileSync(path.join(OUT, 'index.html'), rootHtml);

// 6. Sanity: every root-relative /concierge/ URL in the bundled HTML must exist in www/.
const missing = [];
for (const f of [...walk(APP).filter((p) => p.endsWith('.html')), path.join(OUT, 'index.html')]) {
  const s = fs.readFileSync(f, 'utf8');
  for (const m of s.matchAll(/(?:src|href)="(\/concierge\/[^"?#]+)/g)) {
    if (!fs.existsSync(path.join(OUT, m[1]))) missing.push(`${rel(f)} -> ${m[1]}`);
  }
}
if (missing.length) {
  console.error('prepare-www: missing files referenced by the app:\n  ' + missing.join('\n  '));
  process.exit(1);
}
// 7. Store privacy answers follow the build. With connect-src limited to 'self', the bundled console cannot send
//    anything off the device, which is what "Data Not Collected" (App Store) and "No data collected" (Play) rely on.
const csp = (/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/i.exec(fs.readFileSync(indexPath, 'utf8')) || [])[1] || '';
const connect = ((/(?:^|;)\s*connect-src([^;]*)/.exec(csp) || [])[1] || ((/(?:^|;)\s*default-src([^;]*)/.exec(csp) || [])[1]) || '*').trim().split(/\s+/).filter(Boolean);
const remote = connect.filter((src) => !/^'(self|none)'$/.test(src));
if (remote.length && !FLAGS.liveSignIn) {
  console.error(`prepare-www: the bundled console can send data to ${remote.join(' ')} (CSP connect-src), but package.json evenline.liveSignIn is false.
  Set it to true, run npm run sync (patch-native then declares the collected data in PrivacyInfo.xcprivacy), and use the
  "live sign-in" App Privacy and Data safety answers in store/app-store.md and store/google-play.md.`);
  process.exit(1);
}
if (!remote.length && FLAGS.liveSignIn) {
  console.warn('  prepare-www: WARNING evenline.liveSignIn is true but the console cannot reach any server (connect-src \'self\'); the privacy answers would declare data this build never sends.');
}
console.log(`  privacy: console ${remote.length ? 'connects to ' + remote.join(' ') : 'sends nothing off the device'} (evenline.liveSignIn=${!!FLAGS.liveSignIn})`);
console.log(`  ${rewrites} marketing link(s) rewritten; all local references resolve`);
