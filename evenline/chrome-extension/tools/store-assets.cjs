// Builds Chrome Web Store artwork from the verified panel screenshots in store/screens/.
// Run tools/verify.cjs first.  Usage: node evenline/chrome-extension/tools/store-assets.cjs
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const STORE = path.resolve(__dirname, '..', 'store');
const SCREENS = path.join(STORE, 'screens');
const ICON = fs.readFileSync(path.resolve(__dirname, '../../../public/concierge/assets/icon.svg'), 'utf8');
const img = (f) => 'data:image/png;base64,' + fs.readFileSync(path.join(SCREENS, f)).toString('base64');
const svg = (s) => 'data:image/svg+xml;base64,' + Buffer.from(s).toString('base64');

const MARK = '<svg viewBox="0 0 40 28" width="40" height="28"><defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="#F59E2B"/><stop offset="1" stop-color="#FFC46B"/></linearGradient><radialGradient id="h" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#FFC46B" stop-opacity=".6"/><stop offset="1" stop-color="#FFC46B" stop-opacity="0"/></radialGradient></defs><circle cx="29" cy="8" r="8" fill="url(#h)"/><rect x="1" y="20" width="34" height="4.5" rx="2.25" fill="url(#g)"/><circle cx="29" cy="8" r="4.5" fill="#FFC46B"/></svg>';

const BASE_CSS = `
*{box-sizing:border-box;margin:0}
body{width:1280px;height:800px;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;-webkit-font-smoothing:antialiased;
  background:radial-gradient(900px 520px at 8% 108%,rgba(245,158,43,.22),transparent 60%),radial-gradient(700px 500px at 100% -10%,rgba(61,123,250,.10),transparent 60%),#0A0E1A;color:#F5F5F7;position:relative}
.copy{position:absolute;left:76px;top:0;bottom:0;width:440px;display:flex;flex-direction:column;justify-content:center;gap:22px}
.eyebrow{display:flex;align-items:center;gap:12px;font-size:15px;font-weight:600;letter-spacing:.02em;color:#FFC46B}
h1{font-size:46px;line-height:1.08;font-weight:700;letter-spacing:-.035em}
p.sub{font-size:18px;line-height:1.5;color:#A3A9B7;max-width:420px}
ul{list-style:none;padding:0;display:grid;gap:11px;margin-top:6px}
li{display:flex;gap:12px;align-items:center;font-size:15.5px;color:#D5D8E0}
li i{width:22px;height:3px;border-radius:2px;background:linear-gradient(90deg,#F59E2B,#FFC46B);flex:none}
.line{position:absolute;left:0;bottom:64px;height:3px;width:620px;border-radius:0 3px 3px 0;background:linear-gradient(90deg,rgba(245,158,43,0),#F59E2B 40%,#FFC46B);box-shadow:0 0 24px rgba(255,196,107,.55)}
.win{position:absolute;right:48px;top:52px;width:660px;height:704px;border-radius:16px;overflow:hidden;box-shadow:0 40px 120px rgba(0,0,0,.55),0 0 0 1px rgba(255,255,255,.08);display:flex;flex-direction:column}
.bar{height:44px;display:flex;align-items:center;gap:8px;padding:0 14px;flex:none}
.bar b{width:12px;height:12px;border-radius:50%;display:block}
.url{margin-left:14px;flex:1;height:28px;border-radius:14px;display:flex;align-items:center;padding:0 14px;font-size:13px}
.body{flex:1;display:flex;min-height:0}
.page{flex:1;padding:22px 20px;overflow:hidden;font-size:12px;line-height:1.55}
.panel{width:330px;flex:none;border-left:1px solid;overflow:hidden}
.panel img{width:330px;height:660px;display:block}
.light .bar{background:#E9E9EE}.light .url{background:#fff;color:#5A5F6B}.light .page{background:#fff;color:#2B2F38}.light .panel{border-color:rgba(17,19,24,.1)}
.dark .bar{background:#1C2131}.dark .url{background:#0F1424;color:#8A8F9A}.dark .page{background:#141A2B;color:#C9CCD4}.dark .panel{border-color:rgba(255,255,255,.08)}
.bar .r{background:#FF5F57}.bar .y{background:#FEBC2E}.bar .g{background:#28C840}
.sk{height:9px;border-radius:5px;background:currentColor;opacity:.09;margin:9px 0}
.ph h4{font-size:14px;margin-bottom:4px}.ph small{opacity:.6}
.sel{background:rgba(245,158,43,.24);border-radius:3px;box-decoration-break:clone;-webkit-box-decoration-break:clone;padding:0 2px}
.kv{display:grid;grid-template-columns:auto 1fr;gap:3px 10px;margin-top:12px;font-size:11.5px}
.kv dt{opacity:.55}.kv dd{margin:0}
.note{position:absolute;right:390px;top:84px;width:330px;padding:14px;border-radius:14px;background:rgba(30,36,52,.92);backdrop-filter:blur(20px);box-shadow:0 18px 50px rgba(0,0,0,.45),0 0 0 1px rgba(255,255,255,.08);display:flex;gap:12px;color:#F5F5F7}
.note img{width:40px;height:40px;border-radius:10px}
.note b{font-size:13.5px;display:block}.note span{font-size:12.5px;color:#B5BAC6;display:block;margin-top:2px;line-height:1.4}.note em{font-style:normal;font-size:11.5px;color:#8A8F9A;display:block;margin-top:6px}
.note .act{margin-top:10px;display:inline-block;font-size:12px;font-weight:600;padding:5px 12px;border-radius:8px;background:rgba(255,255,255,.1)}
`;

const inbox = `<div class="ph"><h4>Inbox</h4><small>admissions@cedarglen.example</small></div>
${['Riverside Regional · Referral: W. Pruitt', 'St. Brendan CM · Bed availability?', 'Family tour request · Saturday', 'Harbor Point Hospital · Discharge packet', 'Medicaid pending · R. Calloway', 'Tour confirmation'].map((t, i) => `<div style="display:flex;gap:10px;align-items:center;padding:11px 0;border-bottom:1px solid rgba(127,127,127,.15)"><span style="width:26px;height:26px;border-radius:50%;background:rgba(127,127,127,.16);flex:none"></span><div style="flex:1;min-width:0"><div style="font-weight:${i < 2 ? 650 : 500};white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${t}</div><div class="sk" style="width:${80 - i * 7}%;margin:6px 0 0"></div></div></div>`).join('')}`;

const referral = `<div class="ph"><h4>St. Brendan Medical Center</h4><small>Case Management · Discharge referral #48213</small></div>
<p style="margin-top:14px"><span class="sel">Patient: HOLLOWAY, RUTH A. &nbsp;DOB: 03/14/1942<br>Anticipated discharge: 12/09/2026<br>Primary payer: Medicare Part A<br>Diagnosis: L hip fracture s/p ORIF; HTN; T2DM<br>Services requested: Short-term rehab, PT/OT, wound care<br>Patient/family contact: Daughter, Linda Holloway (901) 555-0148<br>Case manager: Monica Greer, RN</span></p>
<div class="sk" style="width:90%;margin-top:18px"></div><div class="sk" style="width:76%"></div><div class="sk" style="width:84%"></div><div class="sk" style="width:58%"></div>`;

const ehr = `<div class="ph"><h4>Front desk</h4><small>Today · Cedar Glen Health &amp; Rehab</small></div>
<dl class="kv"><dt>On duty</dt><dd>Charge nurse · 2 West</dd><dt>Visitors</dt><dd>14 signed in</dd><dt>Tours</dt><dd>2:00 pm · 4:30 pm</dd></dl>
${[92, 70, 84, 60, 88, 74, 66, 80].map((w) => `<div class="sk" style="width:${w}%"></div>`).join('')}`;

function shotPage({ theme, title, sub, bullets, image, url, page, note }) {
  return `<html><head><style>${BASE_CSS}</style></head><body>
  <div class="copy">
    <div class="eyebrow">${MARK}<span>Family Concierge for Chrome</span></div>
    <h1>${title}</h1>
    <p class="sub">${sub}</p>
    <ul>${bullets.map((b) => `<li><i></i>${b}</li>`).join('')}</ul>
  </div>
  <div class="line"></div>
  <div class="win ${theme}">
    <div class="bar"><b class="r"></b><b class="y"></b><b class="g"></b><div class="url">${url}</div></div>
    <div class="body"><div class="page">${page}</div><div class="panel"><img src="${image}"></div></div>
  </div>
  ${note ? `<div class="note"><img src="${svg(ICON)}"><div><b>Severity 5 Emergency · case #2047 · Cedar Glen Health &amp; Rehab</b><span>New emergency case for Nursing. Open Family Concierge to respond.</span><em>Family Concierge · due within 15 min</em><span class="act">Show case</span></div></div>` : ''}
  </body></html>`;
}

const SHOTS = [
  { out: 'screenshot-1-line.png', theme: 'light', image: 'panel-line-light.png', url: 'mail.example.com/inbox', page: inbox,
    title: 'The Line, beside every tab.', sub: 'Every call, text and chat waiting for a person, with the AI summary and a live SLA clock.',
    bullets: ['Waiting, open cases and inquiries at a glance', 'Open any conversation in Family Concierge', 'Badge count on your toolbar'] },
  { out: 'screenshot-2-capture.png', theme: 'light', image: 'panel-capture-light.png', url: 'portal.stbrendan.example/case-management/referrals/48213', page: referral,
    title: 'Capture a referral in one click.', sub: 'Select a discharge referral or email. Family Concierge fills in the lead for you to review and save.',
    bullets: ['Name, age, phone, care need, payer, discharge date', 'Parsed in your browser, saved only when you say', 'Right-click or Alt + Shift + L'] },
  { out: 'screenshot-3-logcall.png', theme: 'light', image: 'panel-logcall-light.png', url: 'ehr.example.com/frontdesk', page: ehr,
    title: 'Log a call. Route it. Start the clock.', sub: 'Caller, reason, department and severity become a routed case, with its due time already running.',
    bullets: ['Department suggested from what the caller said', 'Severity 5 Emergency shows 911 steps, then alerts the team', 'Tells you plainly if no one could be alerted'] },
  { out: 'screenshot-4-p1.png', theme: 'dark', image: 'panel-line-p1-dark.png', url: 'mail.example.com/inbox', page: inbox, note: true,
    title: 'Emergency alerts on your desktop.', sub: 'Falls, a missing resident or a change in condition raise an alert within a minute while Chrome is open, even with the panel closed.',
    bullets: ['Alerts stay on screen until you open or dismiss them', 'PHI-safe wording by default', 'A red “!” on the toolbar whenever it can’t update'] },
  { out: 'screenshot-5-dark.png', theme: 'dark', image: 'panel-capture-dark.png', url: 'portal.stbrendan.example/case-management/referrals/48213', page: referral,
    title: 'Built for the night shift.', sub: 'Light and dark appearance that follows your system, designed for long shifts at the front desk.',
    bullets: ['Demo mode with fictional data, no account needed', 'Sign in with your work email when ready', 'No ads, no tracking, no third-party code'] },
];

async function main() {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  for (const s of SHOTS) {
    await page.setContent(shotPage(Object.assign({}, s, { image: img(s.image) })));
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(STORE, s.out) });
    console.log('wrote store/' + s.out);
  }
  // Small promo tile 440×280
  await page.setViewportSize({ width: 440, height: 280 });
  await page.setContent(`<html><body style="margin:0;width:440px;height:280px;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;-webkit-font-smoothing:antialiased;
    background:radial-gradient(360px 220px at 20% 120%,rgba(245,158,43,.28),transparent 65%),#0A0E1A;color:#F5F5F7;display:flex;flex-direction:column;justify-content:center;padding:0 40px;box-sizing:border-box;gap:14px">
    <div style="display:flex;align-items:center;gap:14px">${MARK.replace('width="40" height="28"', 'width="58" height="41"')}<span style="font-size:38px;font-weight:700;letter-spacing:-.03em">Family Concierge</span></div>
    <div style="font-size:19px;line-height:1.35;color:#C9CCD4;font-weight:500">Your senior-care line,<br>beside every tab.</div>
    <div style="position:absolute;left:0;bottom:38px;width:300px;height:3px;border-radius:0 3px 3px 0;background:linear-gradient(90deg,rgba(245,158,43,0),#F59E2B 40%,#FFC46B);box-shadow:0 0 18px rgba(255,196,107,.6)"></div>
  </body></html>`);
  await page.screenshot({ path: path.join(STORE, 'promo-small-440x280.png') });
  console.log('wrote store/promo-small-440x280.png');
  // Marquee 1400×560
  await page.setViewportSize({ width: 1400, height: 560 });
  await page.setContent(`<html><body style="margin:0;width:1400px;height:560px;overflow:hidden;position:relative;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;-webkit-font-smoothing:antialiased;
    background:radial-gradient(800px 420px at 10% 120%,rgba(245,158,43,.25),transparent 60%),#0A0E1A;color:#F5F5F7">
    <div style="position:absolute;left:96px;top:0;bottom:0;display:flex;flex-direction:column;justify-content:center;gap:20px;width:640px">
      <div style="display:flex;align-items:center;gap:14px;color:#FFC46B;font-weight:600;font-size:17px">${MARK}<span>Family Concierge for Chrome</span></div>
      <div style="font-size:60px;line-height:1.04;font-weight:700;letter-spacing:-.035em">The line that<br>never sleeps.</div>
      <div style="font-size:21px;line-height:1.45;color:#A3A9B7;max-width:560px">Live queue, SLA timers, referral capture and quick case logging for senior-care teams.</div>
    </div>
    <div style="position:absolute;left:0;bottom:70px;width:860px;height:3px;border-radius:0 3px 3px 0;background:linear-gradient(90deg,rgba(245,158,43,0),#F59E2B 40%,#FFC46B);box-shadow:0 0 24px rgba(255,196,107,.6)"></div>
    <img src="${img('panel-line-dark.png')}" style="position:absolute;right:300px;top:64px;width:280px;border-radius:18px;box-shadow:0 30px 90px rgba(0,0,0,.6),0 0 0 1px rgba(255,255,255,.08)">
    <img src="${img('panel-capture-light.png')}" style="position:absolute;right:60px;top:36px;width:280px;border-radius:18px;box-shadow:0 30px 90px rgba(0,0,0,.6),0 0 0 1px rgba(255,255,255,.1)">
  </body></html>`);
  await page.screenshot({ path: path.join(STORE, 'promo-marquee-1400x560.png') });
  console.log('wrote store/promo-marquee-1400x560.png');
  await browser.close();
}

main().catch((e) => { console.error(e); process.exit(1); });
