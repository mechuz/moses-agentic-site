#!/usr/bin/env node
/* Captures store screenshots of the bundled console (www/) at the sizes App Store Connect and Google Play
 * ask for. Run after `npm run sync:web`, and again whenever the PWA changes before a submission:
 *
 *   NODE_PATH=<dir with playwright> node scripts/store-screenshots.cjs
 *
 * Output: store/screenshots/<device>/<n>-<route>-<theme>.png (git-ignored: regenerate rather than commit).
 *   iphone-6.9   1320 x 2868   App Store, required (iPhone 6.9" display)
 *   ipad-13      2064 x 2752   App Store, required because the app runs on iPad
 *   android      1080 x 1920   Google Play phone screenshots (9:16)
 *   android-tab  1600 x 2560   Google Play 10" tablet (optional)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const WWW = path.join(ROOT, 'www');
const OUT = path.join(ROOT, 'store', 'screenshots');
const DEVICES = [
  { name: 'iphone-6.9', width: 440, height: 956, scale: 3, mobile: true },
  { name: 'ipad-13', width: 1032, height: 1376, scale: 2, mobile: true },
  { name: 'android', width: 360, height: 640, scale: 3, mobile: true },
  { name: 'android-tab', width: 800, height: 1280, scale: 2, mobile: true }
];
const SHOTS = [
  { route: 'today', theme: 'dark' },
  { route: 'line', theme: 'light' },
  { route: 'cases', theme: 'light' },
  { route: 'admissions', theme: 'light' },
  { route: 'family', theme: 'light' },
  { route: 'line', theme: 'dark' }
];
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };

async function main() {
  if (!fs.existsSync(path.join(WWW, 'concierge', 'app', 'index.html'))) { console.error('www/ is missing: run npm run sync:web first'); process.exit(2); }
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const f = path.join(WWW, path.normalize(p));
    if (!f.startsWith(WWW) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();

  for (const dev of DEVICES) {
    const dir = path.join(OUT, dev.name);
    fs.mkdirSync(dir, { recursive: true });
    let n = 0;
    for (const s of SHOTS) {
      const ctx = await browser.newContext({ viewport: { width: dev.width, height: dev.height }, deviceScaleFactor: dev.scale, isMobile: dev.mobile, hasTouch: true, colorScheme: s.theme });
      await ctx.addInitScript((t) => { try { localStorage.setItem('evenline-theme', t); } catch (e) { /* ignore */ } }, s.theme);
      const page = await ctx.newPage();
      await page.goto(`${base}/concierge/app/#/${s.route}`);
      await page.waitForFunction(() => document.querySelector('#famroot:not([hidden]) > *') || document.querySelector('#view > :not(noscript)'));
      await page.waitForTimeout(700);
      await page.evaluate(() => { document.querySelectorAll('.toast').forEach((t) => t.remove()); const st = document.createElement('style'); st.textContent = '.toast{display:none!important}*{caret-color:transparent!important}'; document.head.appendChild(st); });
      const file = path.join(dir, `${++n}-${s.route}-${s.theme}.png`);
      await page.screenshot({ path: file });
      console.log('  ' + path.relative(ROOT, file) + `  ${dev.width * dev.scale}x${dev.height * dev.scale}`);
      await ctx.close();
    }
  }
  await browser.close();
  server.close();
}

main().catch((e) => { console.error(e); process.exit(1); });
