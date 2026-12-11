#!/usr/bin/env node
/* Renders the native icon, splash and store graphics from the Family Concierge brand geometry with Playwright.
 *
 *   resources/icon.png              1024  App icon master: full-bleed, opaque (iOS masks the corners itself)
 *   resources/splash.png            2732  Night background, mark centred (also used for dark mode)
 *   resources/splash-dark.png       2732
 *   resources/icon-foreground.png   1024  Android adaptive icon foreground (transparent; visible-area scale)
 *   resources/icon-background.png   1024  Android adaptive icon background
 *   resources/android/notification/ic_stat_evenline-<dpi>.png  white-on-transparent status bar icon
 *   store/graphics/                 Play icon 512, Play feature graphic 1024x500
 *
 * Needs Playwright with Chromium (not a project dependency): NODE_PATH=<dir with playwright> node scripts/render-resources.cjs
 *
 * `node scripts/render-resources.cjs --stage` skips rendering and only copies the masters into assets/ under the
 * names @capacitor/assets expects (icon-only, icon-foreground, icon-background, splash, splash-dark). npm run
 * assets does that before generating, so assets/ is a build folder and stays out of git.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const RES = path.join(ROOT, 'resources');
const ASSETS = path.join(ROOT, 'assets');
const GRAPHICS = path.join(ROOT, 'store', 'graphics');

const NIGHT = '#0A0E1A';
const DEFS = `<defs>
  <linearGradient id="bar" x1="0" x2="1"><stop offset="0" stop-color="#F59E2B"/><stop offset="1" stop-color="#FFC46B"/></linearGradient>
  <radialGradient id="glow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#FFC46B" stop-opacity=".55"/><stop offset="1" stop-color="#FFC46B" stop-opacity="0"/></radialGradient>
  <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#131A2E"/><stop offset=".55" stop-color="${NIGHT}"/><stop offset="1" stop-color="#080B15"/></linearGradient>
</defs>`;
// The icon glyph, in the 64-unit grid of public/concierge/assets/icon.svg.
const GLYPH = '<circle cx="44" cy="24" r="13" fill="url(#glow)"/><rect x="12" y="38" width="40" height="5" rx="2.5" fill="url(#bar)"/><circle cx="44" cy="24" r="5" fill="#FFC46B"/>';
const GLYPH_WHITE = '<rect x="12" y="38" width="40" height="5" rx="2.5" fill="#fff"/><circle cx="44" cy="24" r="6" fill="#fff"/>';

const svg = (w, h, body, vb) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${vb || `0 0 ${w} ${h}`}">${DEFS}${body}</svg>`;

// Full-bleed icon: no rounded corners, no transparency. A soft top-down lift keeps it from looking flat.
const iconSvg = (s) => svg(s, s, `<rect width="64" height="64" fill="url(#sky)"/>${GLYPH}`, '0 0 64 64');
const iconBgSvg = (s) => svg(s, s, '<rect width="108" height="108" fill="url(#sky)"/>', '0 0 108 108');
// Adaptive foreground. @capacitor/assets insets both layers by 16.7% (adaptive-icon XML), so the PNG is the
// 72 dp visible area, not the 108 dp canvas: same proportions as the iOS icon. The glyph stays inside the
// 66 dp safe circle (92% of this image).
const iconFgSvg = (s) => svg(s, s, GLYPH, '0 0 64 64');
// Notification icon: 24 dp, white silhouette with a 2 dp margin.
const notifSvg = (s) => svg(s, s, `<g transform="translate(-4 -3.25) scale(.5)">${GLYPH_WHITE}</g>`, '0 0 24 24');

// Splash: the mark from mark.svg (40x28 grid) centred, about 15% of the square. On a phone only the middle
// ~46% of the 2732 square is visible (aspect fill), so this lands at roughly a third of the screen width.
function splashSvg(s) {
  const markW = Math.round(s * 0.15);
  const k = markW / 40;
  const x = (s - markW) / 2 + 2 * k;   // centre the bar+sun, not the 40-unit box
  const y = (s - 28 * k) / 2;
  return svg(s, s, `<rect width="${s}" height="${s}" fill="${NIGHT}"/>
    <g transform="translate(${x} ${y}) scale(${k})">
      <circle cx="29" cy="8" r="11" fill="url(#glow)"/>
      <rect x="1" y="20" width="34" height="4.5" rx="2.25" fill="url(#bar)"/>
      <circle cx="29" cy="8" r="4.5" fill="#FFC46B"/>
    </g>`);
}

// Google Play feature graphic (1024x500). Play may overlay a play button in the centre on some surfaces, so
// the wordmark sits left and nothing important is dead centre.
function featureHtml() {
  return `<!doctype html><html><head><style>
    html,body{margin:0;width:1024px;height:500px;overflow:hidden}
    body{background:radial-gradient(120% 140% at 100% 0%,rgba(245,158,43,.20),transparent 55%),linear-gradient(180deg,#131A2E,${NIGHT});
      font-family:Inter,-apple-system,"SF Pro Display","Segoe UI",sans-serif;color:#fff;display:flex;align-items:center}
    .wrap{padding:0 84px;display:flex;flex-direction:column;gap:22px}
    .brand{display:flex;align-items:center;gap:22px}
    .brand svg{width:96px;height:96px;border-radius:22px;box-shadow:0 18px 50px rgba(0,0,0,.45)}
    h1{margin:0;font-size:64px;letter-spacing:-.035em;font-weight:700}
    p{margin:0;font-size:31px;line-height:1.25;color:rgba(255,255,255,.72);letter-spacing:-.01em;max-width:620px}
    p b{color:#FFC46B;font-weight:600}
    .bar{position:absolute;right:-40px;bottom:64px;width:420px;height:22px;border-radius:11px;background:linear-gradient(90deg,#F59E2B,#FFC46B);opacity:.9}
    .sun{position:absolute;right:96px;top:48px;width:64px;height:64px;border-radius:50%;background:#FFC46B;box-shadow:0 0 0 40px rgba(255,196,107,.10),0 0 120px 40px rgba(255,196,107,.28)}
  </style></head><body>
    <div class="sun"></div><div class="bar"></div>
    <div class="wrap">
      <div class="brand">${iconSvg(96).replace('<svg ', '<svg style="border-radius:22px" ')}<h1>Family Concierge</h1></div>
      <p><b>The line that never sleeps.</b><br>Every call, text and referral for your senior care community, answered 24/7.</p>
    </div></body></html>`;
}

function stage() {
  // icon.png is deliberately not copied as-is: @capacitor/assets would treat it as a logo and composite it
  // onto a background. Under the name icon-only.png it is used as the finished icon.
  fs.mkdirSync(ASSETS, { recursive: true });
  const copies = { 'icon-only.png': 'icon.png', 'icon-foreground.png': 'icon-foreground.png', 'icon-background.png': 'icon-background.png', 'splash.png': 'splash.png', 'splash-dark.png': 'splash-dark.png' };
  for (const [to, from] of Object.entries(copies)) fs.copyFileSync(path.join(RES, from), path.join(ASSETS, to));
  console.log('  assets/ <- ' + Object.keys(copies).join(', '));
}

async function main() {
  if (process.argv.includes('--stage')) return stage();
  const { chromium } = require('playwright');
  for (const d of [RES, GRAPHICS, path.join(RES, 'android', 'notification')]) fs.mkdirSync(d, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ deviceScaleFactor: 1 });

  async function shoot(file, w, h, markup, { transparent = false, html = false } = {}) {
    const doc = html ? markup : `<!doctype html><html><head><style>html,body{margin:0;background:transparent}svg{display:block}</style></head><body>${markup}</body></html>`;
    await page.setViewportSize({ width: w, height: h });
    await page.setContent(doc, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts && document.fonts.ready);
    await page.screenshot({ path: file, omitBackground: transparent, clip: { x: 0, y: 0, width: w, height: h } });
    console.log('  ' + path.relative(ROOT, file) + `  ${w}x${h}`);
  }

  await shoot(path.join(RES, 'icon.png'), 1024, 1024, iconSvg(1024));
  await shoot(path.join(RES, 'splash.png'), 2732, 2732, splashSvg(2732));
  await shoot(path.join(RES, 'splash-dark.png'), 2732, 2732, splashSvg(2732));
  await shoot(path.join(RES, 'icon-foreground.png'), 1024, 1024, iconFgSvg(1024), { transparent: true });
  await shoot(path.join(RES, 'icon-background.png'), 1024, 1024, iconBgSvg(1024));
  for (const [dpi, s] of [['mdpi', 24], ['hdpi', 36], ['xhdpi', 48], ['xxhdpi', 72], ['xxxhdpi', 96]]) {
    await shoot(path.join(RES, 'android', 'notification', `ic_stat_evenline-${dpi}.png`), s, s, notifSvg(s), { transparent: true });
  }
  await shoot(path.join(GRAPHICS, 'play-icon-512.png'), 512, 512, iconSvg(512));
  await shoot(path.join(GRAPHICS, 'play-feature-1024x500.png'), 1024, 500, featureHtml(), { html: true });
  await browser.close();
}

main().catch((e) => { console.error(e); process.exit(1); });
