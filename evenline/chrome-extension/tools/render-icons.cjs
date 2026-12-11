// Renders the extension's PNG icons from the Family Concierge icon artwork.
// Usage: node evenline/chrome-extension/tools/render-icons.cjs   (needs Playwright + Chromium)
// 16/32 use a heavier "small" variant so the line and the light stay crisp in the toolbar.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.resolve(ROOT, '../../public/concierge/assets/icon.svg');

const SMALL = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="#F59E2B"/><stop offset="1" stop-color="#FFC46B"/></linearGradient></defs>' +
  '<rect width="64" height="64" rx="14" fill="#0A0E1A"/><rect x="9" y="37" width="40" height="9" rx="4.5" fill="url(#g)"/><circle cx="44" cy="21" r="8.5" fill="#FFC46B"/></svg>';

async function main() {
  const full = fs.readFileSync(SRC, 'utf8');
  const browser = await chromium.launch();
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  const jobs = [
    { size: 16, svg: SMALL, pad: 0 },
    { size: 32, svg: SMALL, pad: 0 },
    { size: 48, svg: full, pad: 2 },
    { size: 128, svg: full, pad: 8 },
  ];
  for (const j of jobs) {
    const inner = j.size - j.pad * 2;
    const uri = 'data:image/svg+xml;base64,' + Buffer.from(j.svg).toString('base64');
    await page.setViewportSize({ width: j.size, height: j.size });
    await page.setContent('<html><body style="margin:0;background:transparent"><img src="' + uri + '" width="' + inner + '" height="' + inner + '" style="display:block;margin:' + j.pad + 'px"></body></html>');
    await page.waitForFunction(() => document.images[0] && document.images[0].complete);
    const out = path.join(ROOT, 'icons', 'icon-' + j.size + '.png');
    await page.screenshot({ path: out, omitBackground: true, clip: { x: 0, y: 0, width: j.size, height: j.size } });
    console.log('wrote', path.relative(process.cwd(), out));
  }
  await browser.close();
}

main().catch((e) => { console.error(e); process.exit(1); });
