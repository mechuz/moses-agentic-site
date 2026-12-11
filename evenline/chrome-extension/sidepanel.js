/* Family Concierge side panel: live Line queue, referral capture, quick call logging. */
import { icon, mark, esc } from './lib/icons.js';
import { getSettings, saveSettings, getLocal, takePendingCapture, takePanelFocus } from './lib/store.js';
import { parseReferral } from './lib/parse.js';
import { grabFromTab, activeTab, originFromError } from './lib/grab.js';
import { ROUTES, consoleLink, CHANNELS, PRIORITIES, packFor, departmentsFor, intentLabel, CASE_SLA_MIN } from './lib/config.js';

const $ = (id) => document.getElementById(id);
const state = {
  settings: null, snap: null, facilities: [], tab: 'line', capture: null, prio: 3, dept: null, deptTouched: false, seenIds: null,
  leadClientId: null, caseClientId: null, focus: null, highlight: null, shortcut: '',
};
const uuid = () => crypto.randomUUID();

/* ------------------------------------------------------------------ boot */

for (const el of document.querySelectorAll('[data-icon]')) {
  const size = el.classList.contains('tab-ic') ? 22 : el.classList.contains('hero-ic') ? 22 : el.closest('.link-btn') ? 14 : el.classList.contains('found') ? 12 : 18;
  el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon, size));
}
$('brand').insertAdjacentHTML('afterbegin', mark(26));
// Opened in a tab (the fallback when a notification cannot open the side panel): keep the panel's column width.
if (new URLSearchParams(location.search).get('view') === 'tab') document.documentElement.classList.add('in-tab');

function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === 'light' || theme === 'dark') root.setAttribute('data-theme', theme); else root.removeAttribute('data-theme');
  try { localStorage.setItem('ev-theme', theme); } catch (e) { /* ignore */ }
}

async function send(msg) {
  try { return await chrome.runtime.sendMessage(msg); } catch (e) { return { ok: false, error: e.message }; }
}

function toast(text, kind = 'ok') {
  const t = $('toast');
  t.innerHTML = icon(kind === 'ok' ? 'checkCircle' : 'alert', 18) + '<span>' + esc(text) + '</span>';
  t.querySelector('.ic').style.color = kind === 'ok' ? 'var(--ok)' : 'var(--bad)';
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), kind === 'ok' ? 2800 : 4200);
}

const isLive = () => !!state.settings && state.settings.mode === 'live';

/* Where "Open" goes for this building (see consoleLink in lib/config.js): null when there is no honest destination. */
function linkFor(route) {
  const s = state.settings || {};
  const f = state.snap && state.snap.facilityId === s.facilityId ? state.snap.facility : null;
  return consoleLink({ mode: s.mode, appUrl: s.appUrl, facilityId: s.facilityId, consoleUrl: f && f.consoleUrl }, route);
}

function openApp(route) {
  const url = linkFor(route);
  if (!url) { toast('This building has no console address on file. Add it in Settings › Advanced.', 'bad'); return; }
  chrome.tabs.create({ url });
}

/* ------------------------------------------------------------------ time */

function fmtLeft(ms) {
  const s = Math.max(0, Math.round(Math.abs(ms) / 1000));
  if (s >= 3600) { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h + 'h ' + String(m).padStart(2, '0') + 'm'; }
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}
function ago(ts) {
  if (!ts) return '';
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 10) return 'just now';
  if (s < 60) return s + 's ago';
  if (s < 3600) return Math.floor(s / 60) + ' min ago';
  return Math.floor(s / 3600) + ' h ago';
}
const hhmm = (ts) => new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
function slaState(c, now) {
  const total = Math.max(1, c.slaDueAt - c.startedAt);
  const left = c.slaDueAt - now;
  const frac = Math.min(1, Math.max(0, (now - c.startedAt) / total));
  return { left, frac, cls: left <= 0 ? 'over' : left < Math.max(60000, total * 0.25) ? 'soon' : '' };
}
function niceDate(isoDate) {
  if (!isoDate) return '';
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);

/* ------------------------------------------------------------------ tabs */

function switchTab(name) {
  state.tab = name;
  for (const t of document.querySelectorAll('.tab')) t.setAttribute('aria-selected', String(t.dataset.tab === name));
  for (const v of ['line', 'capture', 'call']) $('v-' + v).hidden = v !== name;
  $('main').scrollTop = 0;
  try { sessionStorage.setItem('ev-tab', name); } catch (e) { /* ignore */ }
}
for (const t of document.querySelectorAll('.tab')) t.addEventListener('click', () => switchTab(t.dataset.tab));

/* ------------------------------------------------------------------ header + facility */

$('openApp').addEventListener('click', () => openApp(ROUTES.line()));
$('openOptions').addEventListener('click', () => chrome.runtime.openOptionsPage());
$('openLine').addEventListener('click', () => openApp(ROUTES.line()));
$('kpiWaiting').addEventListener('click', () => openApp(ROUTES.line()));
$('kpiCases').addEventListener('click', () => openApp(ROUTES.cases()));
$('kpiInq').addEventListener('click', () => openApp(ROUTES.admissions()));

function currentFacility() {
  const id = state.settings && state.settings.facilityId;
  return (state.snap && state.snap.facility && state.snap.facility.id === id && state.snap.facility) || state.facilities.find((f) => f.id === id) || null;
}

/* Departments to route to: the building's own list in live mode (keeping the care pack's colors), the pack's in demo. */
function departments() {
  const f = currentFacility();
  return f && f.departments && f.departments.length ? f.departments : departmentsFor(f && f.care);
}
const deptName = (d) => (departments().find((x) => x.id === d || x.name === d) || { name: d || 'the on-duty team' }).name;

function renderFacility() {
  const f = currentFacility();
  const sel = $('facSelect');
  const list = state.facilities.length ? state.facilities : (f ? [f] : []);
  sel.innerHTML = list.map((x) => '<option value="' + esc(x.id) + '">' + esc(x.name) + ' · ' + esc(packFor(x.care).short) + '</option>').join('');
  if (f) sel.value = f.id;
  $('facName').textContent = f ? f.name : (isLive() ? 'Choose a building' : 'Loading…');
  $('facChip').textContent = f ? packFor(f.care).short : '';
  $('modePill').hidden = isLive();
}

$('facSelect').addEventListener('change', async (e) => {
  state.settings = await saveSettings({ facilityId: e.target.value });
  state.snap = null;
  state.seenIds = null;
  renderFacility();
  renderLine();
  renderDepartments();
  send({ type: 'settingsChanged' });
});

async function loadFacilities() {
  const r = await send({ type: 'facilities' });
  if (r && r.ok) state.facilities = r.facilities || [];
  renderFacility();
}

/* ------------------------------------------------------------------ LINE */

function channelChip(ch) {
  const c = CHANNELS[ch] || CHANNELS.voice;
  return '<span class="ch ch-' + c.tone + '" title="' + esc(c.label) + '">' + icon(c.icon, 17) + '</span>';
}

function sentimentPill(s) {
  if (s === 'upset' || s === 'distressed') return '<span class="pill pill-bad"><i class="dot"></i>' + (s === 'upset' ? 'Upset' : 'Distressed') + '</span>';
  if (s === 'concerned') return '<span class="pill pill-ember"><i class="dot"></i>Concerned</span>';
  if (s === 'positive') return '<span class="pill pill-ok"><i class="dot"></i>Positive</span>';
  return '';
}

const isHighlighted = (kind, id) => !!state.highlight && state.highlight.until > Date.now() && state.highlight.kind === kind && String(state.highlight.id) === String(id);

/* Severity badge for an internal priority 1..5: "5 Emergency" (number and word, never colour alone). */
function sevPill(p) {
  const r = PRIORITIES.find((x) => x.p === p); if (!r) return '';
  return '<span class="pill sev sev-' + r.sev + (r.sev === 5 ? ' pill-solid-bad' : '') + '" data-sev="' + r.sev + '" aria-label="Severity ' + r.sev + ' of 5, ' + esc(r.name) + '" title="Severity ' + r.sev + ' of 5 · ' + esc(r.name) + ' · due within ' + esc(r.sla) + '">' + esc(r.label) + '</span>';
}

function queueItem(c, now, isNew) {
  const sla = slaState(c, now);
  const ch = CHANNELS[c.channel] || CHANNELS.voice;
  const intent = intentLabel(c.intent);
  const lang = c.language && c.language !== 'English' ? '<span class="pill pill-info">' + icon('globe', 12) + esc(c.language) + '</span>' : '';
  return '<li class="q-item' + (isNew ? ' enter' : '') + (isHighlighted('conv', c.id) ? ' is-focus' : '') + '" data-id="' + esc(c.id) + '">' +
    '<button class="q-card' + (c.priority === 1 ? ' is-p1' : '') + '" type="button" data-start="' + c.startedAt + '" data-due="' + c.slaDueAt + '" aria-label="' + esc(c.name + ', ' + ch.label + '. ' + (c.priority === 1 ? 'Severity 5 of 5, Emergency. ' : '') + c.summary) + '">' +
      '<div class="q-top">' + channelChip(c.channel) +
        '<div class="q-who"><div class="q-name"><span class="n">' + esc(c.name) + '</span>' + (c.priority === 1 ? sevPill(1) : '') + '</div>' +
        '<div class="q-rel">' + esc([c.who, ch.label].filter(Boolean).join(' · ')) + '</div></div>' +
        '<div class="q-sla ' + sla.cls + '"><span class="t num">' + (sla.left <= 0 ? '+' : '') + fmtLeft(sla.left) + '</span><small>' + (sla.left <= 0 ? 'over SLA' : 'to SLA') + '</small></div>' +
      '</div>' +
      '<p class="q-summary"><span class="ai" title="AI summary">' + icon('sparkle', 14) + '</span>' + esc(c.summary) + '</p>' +
      '<div class="q-tags">' + (c.priority > 1 ? sevPill(c.priority) : '') + (intent ? '<span class="pill">' + esc(intent) + '</span>' : '') + sentimentPill(c.sentiment) + lang +
        (c.handoff ? '<span class="why">' + esc(c.handoff) + '</span>' : '') + '</div>' +
      '<span class="q-chev">' + icon('chevronRight', 16) + '</span>' +
      '<div class="q-line' + (sla.left <= 0 ? ' over' : '') + '"><i data-w="' + (sla.frac * 100).toFixed(1) + '"></i></div>' +
    '</button></li>';
}

function banner(kind, ic, title, text, act, label) {
  return '<div class="banner banner-' + kind + '" role="alert"><span class="banner-ic">' + icon(ic, 17) + '</span><div class="banner-body"><b>' + esc(title) + '</b>' +
    '<span>' + esc(text) + '</span></div>' + (act ? '<button class="btn' + (kind === 'warn' ? ' btn-secondary' : '') + '" type="button" data-act="' + act + '">' + esc(label) + '</button>' : '') + '</div>';
}

function renderAlerts() {
  const s = state.snap;
  const out = [];
  if (s && s.error) {
    const e = s.error;
    if (e.code === 'signed_out') {
      out.push(banner('bad', 'alert', 'Signed out of Family Concierge', 'The Line and emergency (severity 5) alerts are paused until you sign in again.', 'signin', 'Sign in'));
    } else if (e.code === 'config' || e.code === 'forbidden' || e.code === 'not_found') {
      out.push(banner('warn', 'alert', 'Finish setup', e.message, 'options', 'Settings'));
    } else {
      out.push(banner('warn', 'alert', 'Not updating' + (s.lastOkAt ? ' since ' + hhmm(s.lastOkAt) : ''), e.message + (s.fetchedAt ? ' Showing the last update.' : ''), 'retry', 'Retry'));
    }
  }
  for (const c of (s && s.p1Cases) || []) {
    const dept = deptName(c.department);
    const left = c.slaDueAt ? c.slaDueAt - Date.now() : null;
    const canOpen = !!linkFor(ROUTES.case(c.id));
    out.push('<div class="banner banner-bad' + (isHighlighted('p1', c.id) ? ' is-focus' : '') + '" role="alert" data-case-id="' + esc(c.id) + '"><span class="banner-ic">' + icon('flame', 17) + '</span>' +
      '<div class="banner-body"><b>5 Emergency' + (c.number ? ' · #' + esc(c.number) : '') + ' · ' + esc(c.title) + '</b>' +
      '<span class="num" data-p1due="' + (c.slaDueAt || '') + '" data-dept="' + esc(dept) + '">' + esc(dept) + (left !== null ? ' · ' + (left > 0 ? fmtLeft(left) + ' to SLA' : fmtLeft(left) + ' over SLA') : '') + '</span></div>' +
      (canOpen ? '<button class="btn" type="button" data-act="case" data-id="' + esc(c.id) + '">Open</button>' : '') + '</div>');
  }
  $('alerts').innerHTML = out.join('');
}

$('alerts').addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  if (b.dataset.act === 'case') openApp(ROUTES.case(b.dataset.id));
  else if (b.dataset.act === 'options' || b.dataset.act === 'signin') chrome.runtime.openOptionsPage();
  else if (b.dataset.act === 'retry') { b.disabled = true; send({ type: 'poll' }); }
});

function emptyState(title, text, act, label) {
  return '<li class="empty">' + mark(64) + '<h3>' + esc(title) + '</h3><p>' + esc(text) + '</p>' +
    (act ? '<button class="btn btn-secondary" type="button" data-act="' + act + '">' + esc(label) + '</button>' : '') + '</li>';
}

function renderLine() {
  const s = state.snap;
  renderAlerts();
  if (!s || (!s.facility && !s.error)) {
    $('kWaiting').textContent = $('kCases').textContent = $('kInq').textContent = '–';
    $('queue').innerHTML = '<li class="skeleton"></li><li class="skeleton"></li><li class="skeleton"></li>';
    $('tabBadge').hidden = true;
    renderStatus();
    return;
  }
  if (s.error && !s.fetchedAt) {
    // Nothing current to show: never an "all quiet" that may not be true.
    $('kWaiting').textContent = $('kCases').textContent = $('kInq').textContent = '–';
    $('kpiWaiting').classList.remove('has-waiting');
    $('queue').classList.remove('stale');
    const e = s.error;
    $('queue').innerHTML = e.code === 'signed_out'
      ? emptyState("You're signed out", 'Sign in again to see who is waiting and to get emergency alerts in this browser.', 'signin', 'Sign in')
      : e.code === 'config' || e.code === 'forbidden' || e.code === 'not_found'
        ? emptyState('Finish setting up', e.message, 'options', 'Open settings')
        : emptyState("Can't reach Family Concierge", e.message, 'retry', 'Try again');
    $('tabBadge').hidden = true;
    renderStatus();
    return;
  }
  const now = Date.now();
  const n = s.queue.length;
  $('kWaiting').textContent = n;
  $('kCases').textContent = s.openCases;
  $('kInq').textContent = s.inquiriesToday;
  $('kpiWaiting').classList.toggle('has-waiting', n > 0);
  $('queue').classList.toggle('stale', !!s.error);

  const prev = state.seenIds;
  state.seenIds = new Set(s.queue.map((c) => String(c.id)));
  if (!n) {
    $('queue').innerHTML = isLive() && state.settings.role === 'staff'
      ? emptyState('Nothing waiting for you', 'Your Family Concierge role shows conversations assigned to you or tied to your department’s cases. Directors and on-call staff see every hand-off.')
      : emptyState('All quiet on the line', 'No one is waiting for a person. The AI concierge is answering every call and message.');
  } else {
    $('queue').innerHTML = s.queue.map((c) => queueItem(c, now, prev && !prev.has(String(c.id)))).join('');
  // Widths and colours are set through the DOM, never as inline style attributes in markup.
  $('queue').querySelectorAll('[data-w]').forEach((el) => { el.style.width = el.dataset.w + '%'; });
  }
  const badge = $('tabBadge');
  badge.hidden = !n;
  badge.textContent = n > 99 ? '99+' : n;
  badge.classList.toggle('hot', (s.p1Cases || []).length > 0 || s.queue.some((c) => c.priority === 1 || c.slaDueAt < now));
  renderStatus();
  revealFocus();
}

function renderStatus() {
  const s = state.snap;
  const dot = $('liveDot');
  if (!s) { $('updated').textContent = 'Connecting…'; dot.className = 'live-dot idle'; return; }
  if (s.error) {
    $('updated').textContent = s.error.code === 'signed_out' ? 'Signed out' : 'Not updating' + (s.lastOkAt ? ' · since ' + hhmm(s.lastOkAt) : '');
    dot.className = 'live-dot bad';
    return;
  }
  $('updated').textContent = (isLive() ? 'Live' : 'Demo') + ' · ' + ago(s.fetchedAt);
  dot.className = 'live-dot' + (isLive() ? ' ok' : '');
}

$('queue').addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (b) {
    if (b.dataset.act === 'retry') { b.disabled = true; send({ type: 'poll' }); } else chrome.runtime.openOptionsPage();
    return;
  }
  const li = e.target.closest('.q-item');
  if (li) openApp(ROUTES.conversation(li.dataset.id));
});

/* One timer drives every SLA clock without re-rendering the list. */
setInterval(() => {
  const now = Date.now();
  for (const card of document.querySelectorAll('.q-card[data-due]')) {
    const c = { startedAt: +card.dataset.start, slaDueAt: +card.dataset.due };
    const sla = slaState(c, now);
    const box = card.querySelector('.q-sla');
    box.className = 'q-sla ' + sla.cls;
    box.querySelector('.t').textContent = (sla.left <= 0 ? '+' : '') + fmtLeft(sla.left);
    box.querySelector('small').textContent = sla.left <= 0 ? 'over SLA' : 'to SLA';
    const line = card.querySelector('.q-line');
    line.classList.toggle('over', sla.left <= 0);
    line.firstChild.style.width = (sla.frac * 100).toFixed(1) + '%';
  }
  for (const el of document.querySelectorAll('[data-p1due]')) {
    const due = +el.dataset.p1due; if (!due) continue;
    const left = due - now;
    el.textContent = el.dataset.dept + ' · ' + fmtLeft(left) + (left > 0 ? ' to SLA' : ' over SLA');
  }
  renderStatus();
}, 1000);

/* ------------------------------------------------------------------ focus from a notification click */

async function applyFocus(f) {
  if (!f) return;
  switchTab('line');
  state.focus = f;
  if (f.facilityId && state.settings && f.facilityId !== state.settings.facilityId) {
    state.settings = await saveSettings({ facilityId: f.facilityId });
    state.snap = null; state.seenIds = null;
    renderFacility(); renderLine(); renderDepartments();
    send({ type: 'settingsChanged' });   // the building's snapshot arrives through storage.onChanged
    return;
  }
  renderLine();
}

/* Scrolls to the case or conversation a notification was about and rings it for a few seconds. */
function revealFocus() {
  const f = state.focus;
  if (!f || !state.snap || state.snap.facilityId !== f.facilityId || !state.snap.fetchedAt) return;
  state.focus = null;
  const kind = f.kind === 'p1' ? 'p1' : 'conv';
  const el = kind === 'p1'
    ? document.querySelector('[data-case-id="' + CSS.escape(String(f.id)) + '"]')
    : document.querySelector('.q-item[data-id="' + CSS.escape(String(f.id)) + '"]');
  if (!el) {
    if (f.id) toast(kind === 'p1' ? 'That emergency case is no longer open.' : 'Someone already picked that one up.');
    return;
  }
  state.highlight = { kind, id: f.id, until: Date.now() + 4000 };
  el.classList.add('is-focus');
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  setTimeout(() => { for (const x of document.querySelectorAll('.is-focus')) x.classList.remove('is-focus'); }, 4000);
}

/* ------------------------------------------------------------------ CAPTURE REFERRAL */

const FIELDS = { name: 'fName', age: 'fAge', phone: 'fPhone', careNeed: 'fNeed', payer: 'fPayer', dischargeDate: 'fDischarge', referrer: 'fReferrer', notes: 'fNotes' };

function capShow(which) {
  $('capStart').hidden = which !== 'start';
  $('capPaste').hidden = which !== 'paste';
  $('capForm').hidden = which !== 'form';
  $('capDone').hidden = which !== 'done';
  if (which !== 'start') $('permCard').hidden = true;
}

function hostOf(url) { try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return ''; } }

function startForm(text, meta = {}) {
  const r = parseReferral(text);
  state.capture = { text, meta, result: r };
  state.leadClientId = uuid();   // one id per form: saving again after a timeout cannot create a second lead
  for (const [k, id] of Object.entries(FIELDS)) {
    const el = $(id);
    el.value = r[k] === null || r[k] === undefined ? '' : r[k];
    el.classList.toggle('is-found', !!(r.found && r.found[k]));
  }
  for (const tag of document.querySelectorAll('[data-found]')) tag.hidden = !(r.found && r.found[tag.dataset.found]);
  const host = hostOf(meta.url);
  $('srcTitle').textContent = meta.title || (meta.via === 'selection' ? 'Selected text' : 'Pasted text');
  $('srcMeta').innerHTML = '<b>' + r.foundCount + ' of 7</b> details found' + (host ? ' · ' + esc(host) : '');
  $('srcPreview').textContent = text;
  $('srcPreview').hidden = true;
  $('srcToggle').textContent = 'Show text';
  const f = currentFacility();
  const stage = packFor(f && f.care).stages[0];
  $('stageNote').textContent = f ? 'Saves to ' + f.name + ' as a new “' + stage + '” lead.' : '';
  $('payerList').innerHTML = packFor(f && f.care).payers.map((p) => '<option value="' + esc(p) + '">').join('');
  capShow('form');
  switchTab('capture');
  fitNotes();
  setTimeout(() => (r.found.name ? $('fNeed') : $('fName')).focus({ preventScroll: true }), 60);
}

function kbd(shortcut) {
  return shortcut.replace(/⌥/g, 'Alt+').replace(/⇧/g, 'Shift+').replace(/⌘/g, 'Cmd+').replace(/⌃/g, 'Ctrl+')
    .split('+').filter(Boolean).map((k) => '<kbd>' + esc(k) + '</kbd>').join('');
}

/* "Read this page" works when Chrome has granted activeTab for the tab (the panel was opened from the toolbar on
   it, or the right-click menu or shortcut was used there). Otherwise the panel says how, or to paste. */
async function readPage() {
  const btn = $('readPage');
  btn.disabled = true;
  try {
    const tab = await activeTab();
    if (!tab || tab.id === undefined) throw new Error('No tab');
    const r = await grabFromTab(tab.id);
    if (!r.text || !r.text.trim()) { toast('That page has no readable text. Try pasting it.', 'bad'); return; }
    startForm(r.text, { title: r.title, url: r.url, via: r.selection ? 'selection' : 'page' });
  } catch (e) {
    const webPage = !!originFromError(e);
    $('permTitle').textContent = webPage ? "Family Concierge can't read this page from here" : "This page can't be read";
    $('permText').innerHTML = webPage
      ? 'Chrome lets Family Concierge read a page only right after you ask on that page. Select the referral, right-click and choose <b>Capture referral with Family Concierge</b>' +
        (state.shortcut ? ', or press ' + kbd(state.shortcut) : '') + '. Or paste the text.'
      : 'Chrome keeps its own pages and the Web Store off-limits to extensions. Copy the referral text and paste it instead.';
    $('permCard').hidden = false;
  } finally { btn.disabled = false; }
}

async function renderShortcut() {
  try {
    const c = (await chrome.commands.getAll()).find((x) => x.name === 'capture-referral');
    state.shortcut = (c && c.shortcut) || '';
  } catch (e) { state.shortcut = ''; }
  $('tipShortcut').innerHTML = state.shortcut
    ? 'Or press ' + kbd(state.shortcut) + ' on the referral.'
    : 'Or give “Capture a referral” a keyboard shortcut in Settings › Shortcuts.';
}

$('readPage').addEventListener('click', readPage);
$('permPaste').addEventListener('click', () => { capShow('paste'); $('srcText').focus(); });
$('pasteText').addEventListener('click', () => { capShow('paste'); $('srcText').focus(); });
$('pasteCancel').addEventListener('click', () => capShow('start'));
$('parseBtn').addEventListener('click', () => {
  const t = $('srcText').value;
  if (!t.trim()) { $('srcText').focus(); return; }
  startForm(t, { via: 'paste' });
});
$('srcToggle').addEventListener('click', () => {
  const p = $('srcPreview');
  p.hidden = !p.hidden;
  $('srcToggle').textContent = p.hidden ? 'Show text' : 'Hide text';
});
$('capDiscard').addEventListener('click', () => { state.capture = null; $('srcText').value = ''; capShow('start'); });
for (const id of Object.values(FIELDS)) $(id).addEventListener('input', (e) => e.target.classList.remove('is-found'));
function fitNotes() { const n = $('fNotes'); n.style.height = 'auto'; n.style.height = Math.min(220, Math.max(64, n.scrollHeight + 2)) + 'px'; n.style.overflowY = n.scrollHeight > 220 ? 'auto' : 'hidden'; }
$('fNotes').addEventListener('input', fitNotes);

$('capForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const v = {};
  for (const [k, id] of Object.entries(FIELDS)) v[k] = $(id).value.trim();
  if (!v.name) { $('fName').focus(); toast('Add a name before saving.', 'bad'); return; }
  const lead = {
    clientId: state.leadClientId || (state.leadClientId = uuid()),
    name: v.name, age: v.age ? parseInt(v.age, 10) || null : null, phone: v.phone, careNeed: v.careNeed, payer: v.payer,
    dischargeDate: v.dischargeDate, referrer: v.referrer, notes: v.notes,
    source: v.referrer ? 'Hospital referral' : 'Chrome extension', sourceUrl: (state.capture && state.capture.meta && state.capture.meta.url) || null,
  };
  const btn = $('capSave');
  btn.disabled = true; btn.textContent = 'Saving…';
  const r = await send({ type: 'createLead', lead });
  btn.disabled = false; btn.textContent = 'Save as lead';
  if (!r || !r.ok) { toast((r && r.error) || 'Could not save the lead.', 'bad'); return; }
  state.leadClientId = null;
  if (r.snapshot) { state.snap = r.snapshot; renderLine(); }
  const f = currentFacility();
  const stage = (r.row && r.row.stage) || packFor(f && f.care).stages[0];
  const leadId = r.row && r.row.id;
  const canOpen = !!linkFor(ROUTES.admissions());
  const rows = [['Care need', lead.careNeed], ['Payer', lead.payer], ['Discharge', niceDate(lead.dischargeDate)], ['Referred by', lead.referrer]].filter((x) => x[1]);
  $('capDone').innerHTML = '<div class="done-ic">' + icon('check', 28) + '</div><h3>Lead saved</h3>' +
    '<p>' + esc(lead.name) + ' is in <b>' + esc(stage) + '</b> at ' + esc(f ? f.name : 'your building') + '. Admissions can see it now.</p>' +
    (rows.length ? '<dl>' + rows.map((x) => '<dt>' + esc(x[0]) + '</dt><dd>' + esc(x[1]) + '</dd>').join('') + '</dl>' : '') +
    '<div class="row-actions"><button class="btn btn-secondary" type="button" id="capAnother">Capture another</button>' +
    (canOpen ? '<button class="btn btn-primary" type="button" id="openLead">Open lead ' + icon('external', 15) + '</button>' : '') + '</div>';
  capShow('done');
  $('capAnother').addEventListener('click', () => { state.capture = null; $('srcText').value = ''; capShow('start'); });
  if (canOpen) $('openLead').addEventListener('click', () => openApp(leadId ? ROUTES.lead(leadId) : ROUTES.admissions()));
  toast('Lead saved');
});

/* ------------------------------------------------------------------ LOG A CALL */

const DEPT_HINTS = [
  [/fall|pain|breath|med(ication)?s?\b|nurse|confus|fever|wound|bp\b|blood pressure|injur|clinical|doctor|symptom/i, ['nursing', 'wellness', 'hc', 'cm', 'clinical']],
  [/bill|invoice|charge|payment|autopay|statement|insurance/i, ['office', 'billing']],
  [/tray|meal|food|breakfast|lunch|dinner|diet|menu/i, ['dietary', 'dining']],
  [/thermostat|leak|broken|tv\b|light bulb|toilet|door|heat|ac\b|air condition|repair/i, ['maint']],
  [/laundry|clean|trash|housekeep|cardigan|clothes/i, ['house']],
  [/tour|admission|referral|bed\b|availability|pricing|move[- ]in|inquiry/i, ['adm', 'sales', 'intake', 'enroll']],
  [/therapy|\bPT\b|\bOT\b|rehab/i, ['rehab', 'nursing', 'wellness']],
  [/activit|class|outing|event|painting/i, ['act', 'enrich', 'program', 'il']],
  [/care conference|social worker|funeral|discharge plan/i, ['social', 'sw']],
  [/ride|transport|van|appointment/i, ['trans', 'social', 'enrich', 'program', 'sched']],
  [/schedul|caregiver|late|visit time|shift|call[- ]off/i, ['sched', 'nursing', 'wellness']],
  [/record|chart|copy of/i, ['records']],
];

function renderDepartments() {
  const list = departments();
  if (!list.some((d) => d.id === state.dept)) { state.dept = null; state.deptTouched = false; }
  $('deptGrid').innerHTML = list.map((d) =>
    '<button class="dept" type="button" role="radio" aria-checked="' + (d.id === state.dept) + '" data-id="' + esc(d.id) + '" data-c="' + esc(d.color) + '"><i></i>' + esc(d.name) + '</button>').join('');
  $('deptGrid').querySelectorAll('[data-c]').forEach((el) => el.style.setProperty('--c', el.dataset.c));
}

function setDept(id, touched) {
  state.dept = id;
  if (touched) state.deptTouched = true;
  for (const b of document.querySelectorAll('.dept')) b.setAttribute('aria-checked', String(b.dataset.id === id));
}

$('deptGrid').addEventListener('click', (e) => {
  const b = e.target.closest('.dept');
  if (b) setDept(b.dataset.id, true);
});

function suggestDept() {
  if (state.deptTouched) return;
  const text = $('cReason').value;
  const list = departments();
  for (const [re, ids] of DEPT_HINTS) {
    if (!re.test(text)) continue;
    const hit = ids.find((id) => list.some((d) => d.id === id));
    if (hit) { setDept(hit, false); return; }
  }
}
$('cReason').addEventListener('input', suggestDept);

function renderPriority() {
  $('prioSeg').innerHTML = PRIORITIES.map((p) =>
    '<button type="button" role="radio" class="' + (p.p === 1 ? 'p1' : '') + '" aria-checked="' + (p.p === state.prio) + '" data-p="' + p.p + '" aria-label="Severity ' + p.sev + ' of 5, ' + esc(p.name) + '" title="Severity ' + p.sev + ' of 5 · ' + esc(p.name) + ' · due within ' + esc(p.sla) + '"><b>' + p.sev + '</b><small>' + esc(p.name) + '</small></button>').join('');
  const p = PRIORITIES.find((x) => x.p === state.prio);
  $('slaHint').textContent = 'Due within ' + p.sla;
  $('p1Warn').hidden = state.prio !== 1;
  $('callSave').textContent = state.prio === 1 ? 'Create severity 5 case and alert the team' : 'Create case';
}
$('prioSeg').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-p]');
  if (!b) return;
  state.prio = +b.dataset.p;
  renderPriority();
});

/* What happened to the department alert, in words that never claim more than the backend confirmed. */
function alertOutcome(alert, p1, dept) {
  const a = alert || { status: 'failed' };
  const notPaged = (why) => ({ kind: 'bad', icon: 'alert', title: 'Not paged — call the charge nurse now.', text: why });
  const team = 'the ' + dept + ' team';
  switch (a.status) {
    case 'demo':
      return { kind: 'info', icon: 'sparkle', title: 'Sample data: no one was alerted.', text: 'In a live account Family Concierge alerts ' + team + ' by text and push' + (p1 ? ' and puts the case at the top of their queue.' : '.') };
    case 'sent':
      return p1
        ? { kind: 'ok', icon: 'bell', title: 'Family Concierge alerted ' + team + '.', text: 'By text and push' + (a.sent ? ' (' + a.sent + (a.sent === 1 ? ' message' : ' messages') + ')' : '') + '. It does not phone anyone: if someone is in danger, call the charge nurse now.' }
        : { kind: 'ok', icon: 'bell', title: 'Family Concierge alerted ' + team + '.', text: 'The SLA clock is running.' };
    case 'already':
      return { kind: 'ok', icon: 'bell', title: cap(team) + ' was already alerted.', text: 'The SLA clock is running.' };
    case 'none':
      return p1 ? notPaged('No one in ' + dept + ' has text or push alerts set up.')
        : { kind: 'warn', icon: 'alert', title: 'No alert went out.', text: 'No one in ' + dept + ' has alerts set up yet, so it waits in their queue.' };
    case 'not_allowed':
      return p1 ? notPaged('Your account can’t send alerts for ' + dept + ' cases.')
        : { kind: 'warn', icon: 'alert', title: 'Saved to the ' + dept + ' queue.', text: 'Your role can’t alert them directly; they will see it in Family Concierge.' };
    default:
      return p1 ? notPaged('Family Concierge couldn’t send the alert.')
        : { kind: 'warn', icon: 'alert', title: 'Saved, but the alert didn’t go out.', text: cap(team) + ' will see it in their queue.' };
  }
}

$('callForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const reason = $('cReason').value.trim();
  if (!reason) { $('cReason').focus(); toast('Add the reason for the call.', 'bad'); return; }
  const d = departments().find((x) => x.id === state.dept);
  if (!d) { toast('Pick a department to route it to.', 'bad'); const first = $('deptGrid').querySelector('.dept'); if (first) first.focus(); return; }
  const c = {
    clientId: state.caseClientId || (state.caseClientId = uuid()),
    caller: $('cCaller').value.trim(), phone: $('cPhone').value.trim(), reason, department: d.id, departmentName: d.name, priority: state.prio,
  };
  const btn = $('callSave');
  btn.disabled = true; btn.textContent = 'Creating…';
  const r = await send({ type: 'createCase', case: c });
  btn.disabled = false; renderPriority();
  if (!r || !r.ok) { toast((r && r.error) || 'Could not create the case.', 'bad'); return; }
  state.caseClientId = null;
  if (r.snapshot) { state.snap = r.snapshot; renderLine(); }
  const row = r.row || {};
  const p1 = c.priority === 1;
  const p = PRIORITIES.find((x) => x.p === c.priority);
  const due = new Date(row.slaDueAt || Date.now() + CASE_SLA_MIN[c.priority] * 60000);
  const out = alertOutcome(row.alert, p1, d.name);
  const canOpen = row.visible !== false && !!linkFor(ROUTES.cases());
  $('callDone').innerHTML = '<div class="done-ic">' + icon('check', 28) + '</div><h3>Case' + (row.number ? ' #' + esc(row.number) : '') + ' created</h3>' +
    '<p>Routed to <b>' + esc(d.name) + '</b> at ' + esc((currentFacility() || {}).name || 'your building') + '.</p>' +
    '<div class="outcome outcome-' + out.kind + '" role="' + (out.kind === 'bad' ? 'alert' : 'status') + '">' + icon(out.icon, 18) +
      '<div><b>' + esc(out.title) + '</b><span>' + esc(out.text) + '</span></div></div>' +
    '<dl><dt>Severity</dt><dd>' + esc(p.label) + '</dd><dt>Due</dt><dd class="num">' + esc(due.toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })) + '</dd>' +
    (c.caller ? '<dt>Caller</dt><dd>' + esc(c.caller) + '</dd>' : '') + '</dl>' +
    '<div class="row-actions"><button class="btn btn-secondary" type="button" id="callAnother">Log another</button>' +
    (canOpen ? '<button class="btn btn-primary" type="button" id="openCase">Open case ' + icon('external', 15) + '</button>' : '') + '</div>';
  $('callForm').hidden = true;
  $('callDone').hidden = false;
  $('callAnother').addEventListener('click', resetCall);
  if (canOpen) $('openCase').addEventListener('click', () => openApp(row.id ? ROUTES.case(row.id) : ROUTES.cases()));
  if (out.kind === 'bad') toast('Case saved, but no one was paged.', 'bad'); else toast('Case created');
});

/* A saved case or lead belongs to the account and building it was made in: switching building clears those
   receipts, and signing in or out also clears half-filled forms, so nothing from one account stays on screen. */
function clearReceipts(everything) {
  if (everything || !$('callDone').hidden) resetCall();
  if (everything || !$('capDone').hidden) { state.capture = null; $('srcText').value = ''; $('capForm').reset(); capShow('start'); }
}

function resetCall() {
  $('callForm').reset();
  state.prio = 3; state.dept = null; state.deptTouched = false; state.caseClientId = null;
  renderDepartments(); renderPriority();
  $('callDone').hidden = true;
  $('callForm').hidden = false;
}

/* ------------------------------------------------------------------ capture hand-off from the service worker */

async function checkPending() {
  const p = await takePendingCapture();
  if (!p || Date.now() - p.at > 5 * 60000) return;
  if (p.kind === 'call') {
    resetCall();
    switchTab('call');
    $('cReason').value = (p.text || '').trim();
    suggestDept();
    $('cCaller').focus();
    return;
  }
  switchTab('capture');
  if (p.text && p.text.trim()) startForm(p.text, p);
  else { capShow('start'); toast("Couldn't read that page. Paste the text instead.", 'bad'); }
}

/* ------------------------------------------------------------------ data subscriptions */

chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area === 'session') {
    if (changes.pendingCapture && changes.pendingCapture.newValue) checkPending();
    if (changes.panelFocus && changes.panelFocus.newValue) applyFocus(await takePanelFocus());
    return;
  }
  if (area !== 'local') return;
  if (changes.snapshot) {
    const s = changes.snapshot.newValue;
    if (s && state.settings && s.facilityId === state.settings.facilityId) {
      const before = JSON.stringify((state.snap && state.snap.facility && state.snap.facility.departments) || null);
      state.snap = s; renderLine(); renderFacility();
      if (JSON.stringify((s.facility && s.facility.departments) || null) !== before) renderDepartments();
    }
  }
  if (changes.settings) {
    const prev = state.settings || {};
    state.settings = await getSettings();
    applyTheme(state.settings.theme);
    if (prev.mode !== state.settings.mode || prev.facilityId !== state.settings.facilityId) {
      clearReceipts(!!prev.mode && prev.mode !== state.settings.mode);
      const snap = await getLocal('snapshot', null);
      state.snap = snap && snap.facilityId === state.settings.facilityId && snap.mode === state.settings.mode ? snap : null;
      state.seenIds = null;
      await loadFacilities();
      renderLine(); renderDepartments();
    }
  }
});

async function init() {
  state.settings = await getSettings();
  applyTheme(state.settings.theme);
  const snap = await getLocal('snapshot', null);
  if (snap && snap.facilityId === state.settings.facilityId && snap.mode === state.settings.mode) state.snap = snap;
  let saved = 'line';
  try { saved = sessionStorage.getItem('ev-tab') || 'line'; } catch (e) { /* ignore */ }
  switchTab(saved);
  renderLine();
  renderPriority();
  renderShortcut();
  await loadFacilities();
  renderDepartments();
  renderLine();
  await checkPending();
  await applyFocus(await takePanelFocus());
  const r = await send({ type: 'poll' });
  if (r && r.ok && r.snapshot && r.snapshot.facilityId === state.settings.facilityId) { state.snap = r.snapshot; renderLine(); renderFacility(); renderDepartments(); }
  document.documentElement.classList.add('ready');
}

init();
