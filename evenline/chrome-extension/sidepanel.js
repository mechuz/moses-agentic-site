/* Evenline side panel: live Line queue, referral capture, quick call logging. */
import { icon, mark, esc } from './lib/icons.js';
import { getSettings, saveSettings, getLocal, takePendingCapture } from './lib/store.js';
import { parseReferral } from './lib/parse.js';
import { grabFromTab, activeTab, originFromError } from './lib/grab.js';
import { ROUTES, appLink, CHANNELS, INTENTS, PRIORITIES, packFor, CASE_SLA_MIN } from './lib/config.js';

const $ = (id) => document.getElementById(id);
const state = { settings: null, snap: null, facilities: [], tab: 'line', capture: null, prio: 3, dept: null, deptTouched: false, seenIds: null, permOrigin: null };

/* ------------------------------------------------------------------ boot */

for (const el of document.querySelectorAll('[data-icon]')) {
  const size = el.classList.contains('tab-ic') ? 22 : el.classList.contains('hero-ic') ? 22 : el.closest('.link-btn') ? 14 : el.classList.contains('found') ? 12 : 18;
  el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon, size));
}
$('brand').insertAdjacentHTML('afterbegin', mark(26));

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
  toast.timer = setTimeout(() => t.classList.remove('show'), 2800);
}

function openApp(route) {
  chrome.tabs.create({ url: appLink(state.settings && state.settings.appUrl, route) });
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

function renderFacility() {
  const f = currentFacility();
  const sel = $('facSelect');
  sel.innerHTML = state.facilities.map((x) => '<option value="' + esc(x.id) + '">' + esc(x.name) + ' · ' + esc(packFor(x.care).short) + '</option>').join('');
  if (f) sel.value = f.id;
  $('facName').textContent = f ? f.name : 'Choose a building';
  $('facChip').textContent = f ? packFor(f.care).short : '';
  const live = state.settings && state.settings.mode === 'live';
  $('modePill').hidden = live;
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

function queueItem(c, now, isNew) {
  const sla = slaState(c, now);
  const ch = CHANNELS[c.channel] || CHANNELS.voice;
  const intent = INTENTS[c.intent] || (c.intent ? c.intent.charAt(0).toUpperCase() + c.intent.slice(1) : '');
  const lang = c.language && c.language !== 'English' ? '<span class="pill pill-info">' + icon('globe', 12) + esc(c.language) + '</span>' : '';
  return '<li class="q-item' + (isNew ? ' enter' : '') + '" data-id="' + esc(c.id) + '">' +
    '<button class="q-card' + (c.priority === 1 ? ' is-p1' : '') + '" type="button" data-start="' + c.startedAt + '" data-due="' + c.slaDueAt + '" aria-label="' + esc(c.name + ', ' + ch.label + '. ' + c.summary) + '">' +
      '<div class="q-top">' + channelChip(c.channel) +
        '<div class="q-who"><div class="q-name"><span class="n">' + esc(c.name) + '</span>' + (c.priority === 1 ? '<span class="pill pill-solid-bad">P1</span>' : '') + '</div>' +
        '<div class="q-rel">' + esc([c.who, ch.label].filter(Boolean).join(' · ')) + '</div></div>' +
        '<div class="q-sla ' + sla.cls + '"><span class="t num">' + (sla.left <= 0 ? '+' : '') + fmtLeft(sla.left) + '</span><small>' + (sla.left <= 0 ? 'over SLA' : 'to SLA') + '</small></div>' +
      '</div>' +
      '<p class="q-summary"><span class="ai" title="AI summary">' + icon('sparkle', 14) + '</span>' + esc(c.summary) + '</p>' +
      '<div class="q-tags">' + (intent ? '<span class="pill">' + esc(intent) + '</span>' : '') + sentimentPill(c.sentiment) + lang +
        (c.handoff ? '<span class="why">' + esc(c.handoff) + '</span>' : '') + '</div>' +
      '<span class="q-chev">' + icon('chevronRight', 16) + '</span>' +
      '<div class="q-line' + (sla.left <= 0 ? ' over' : '') + '"><i style="width:' + (sla.frac * 100).toFixed(1) + '%"></i></div>' +
    '</button></li>';
}

function renderAlerts() {
  const s = state.snap;
  const out = [];
  if (s && s.error) {
    const msg = s.error.code === 'auth' ? 'Session expired. Reconnect in Settings.' : s.error.code === 'config' ? s.error.message : 'Showing ' + (s.fetchedAt ? 'the update from ' + ago(s.fetchedAt) : 'no data yet') + '. Retrying.';
    out.push('<div class="banner banner-warn" role="alert"><span class="banner-ic">' + icon('alert', 17) + '</span><div class="banner-body"><b>' +
      esc(s.error.code === 'auth' ? 'Signed out' : s.error.code === 'config' ? 'Finish setup' : "Can't reach Evenline") + '</b><span>' + esc(msg) + '</span></div>' +
      '<button class="btn btn-secondary" type="button" data-act="' + (s.error.code === 'auth' || s.error.code === 'config' ? 'options' : 'retry') + '">' + (s.error.code === 'auth' || s.error.code === 'config' ? 'Settings' : 'Retry') + '</button></div>');
  }
  const pack = packFor(s && s.facility && s.facility.care);
  for (const c of (s && s.p1Cases) || []) {
    const dept = (pack.departments.find((d) => d.id === c.department) || { name: c.department || 'On duty' }).name;
    const left = c.slaDueAt ? c.slaDueAt - Date.now() : null;
    out.push('<div class="banner banner-bad" role="alert"><span class="banner-ic">' + icon('flame', 17) + '</span><div class="banner-body"><b>P1 · ' + esc(c.title) + '</b>' +
      '<span class="num" data-p1due="' + (c.slaDueAt || '') + '" data-dept="' + esc(dept) + '">' + esc(dept) + (left !== null ? ' · ' + (left > 0 ? fmtLeft(left) + ' to SLA' : fmtLeft(left) + ' over SLA') : '') + '</span></div>' +
      '<button class="btn" type="button" data-act="case" data-id="' + esc(c.id) + '">Open</button></div>');
  }
  $('alerts').innerHTML = out.join('');
}

$('alerts').addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  if (b.dataset.act === 'case') openApp(ROUTES.case(b.dataset.id));
  else if (b.dataset.act === 'options') chrome.runtime.openOptionsPage();
  else if (b.dataset.act === 'retry') { b.disabled = true; send({ type: 'poll' }); }
});

function renderLine() {
  const s = state.snap;
  renderAlerts();
  if (!s || !s.facility) {
    $('kWaiting').textContent = $('kCases').textContent = $('kInq').textContent = '–';
    $('queue').innerHTML = '<li class="skeleton"></li><li class="skeleton"></li><li class="skeleton"></li>';
    $('tabBadge').hidden = true;
    return;
  }
  const now = Date.now();
  const n = s.queue.length;
  $('kWaiting').textContent = n;
  $('kCases').textContent = s.openCases;
  $('kInq').textContent = s.inquiriesToday;
  $('kpiWaiting').classList.toggle('has-waiting', n > 0);

  const prev = state.seenIds;
  state.seenIds = new Set(s.queue.map((c) => String(c.id)));
  if (!n) {
    $('queue').innerHTML = '<li class="empty">' + mark(64) + '<h3>All quiet on the line</h3><p>No one is waiting for a person. The AI concierge is answering every call and message.</p></li>';
  } else {
    $('queue').innerHTML = s.queue.map((c) => queueItem(c, now, prev && !prev.has(String(c.id)))).join('');
  }
  const badge = $('tabBadge');
  badge.hidden = !n;
  badge.textContent = n > 99 ? '99+' : n;
  badge.classList.toggle('hot', (s.p1Cases || []).length > 0 || s.queue.some((c) => c.priority === 1 || c.slaDueAt < now));
  renderStatus();
}

function renderStatus() {
  const s = state.snap;
  const dot = $('liveDot');
  const live = state.settings && state.settings.mode === 'live';
  if (!s) { $('updated').textContent = 'Connecting…'; dot.className = 'live-dot idle'; return; }
  if (s.error) { $('updated').textContent = 'Offline'; dot.className = 'live-dot idle'; return; }
  $('updated').textContent = (live ? 'Live' : 'Demo') + ' · ' + ago(s.fetchedAt);
  dot.className = 'live-dot' + (live ? ' ok' : '');
}

$('queue').addEventListener('click', (e) => {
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
    const origin = originFromError(e);
    state.permOrigin = origin;
    $('permTitle').textContent = origin ? 'Allow Evenline to read ' + hostOf(origin.replace('/*', '/')) + '?' : "This page can't be read";
    $('permText').textContent = origin
      ? 'Chrome asks once per site. Evenline only reads a page when you ask it to. You can also right-click the referral and choose “Capture referral with Evenline”.'
      : 'Chrome keeps built-in pages and the Web Store off-limits to extensions. Copy the referral text and paste it instead.';
    $('permAllow').hidden = !origin;
    $('permCard').hidden = false;
  } finally { btn.disabled = false; }
}

$('readPage').addEventListener('click', readPage);
$('permAllow').addEventListener('click', async () => {
  if (!state.permOrigin) return;
  const granted = await chrome.permissions.request({ origins: [state.permOrigin] }).catch(() => false);
  if (granted) { $('permCard').hidden = true; readPage(); } else toast('No problem. Paste the text instead.', 'bad');
});
$('permPaste').addEventListener('click', () => { capShow('paste'); $('srcText').focus(); });
$('pasteText').addEventListener('click', async () => {
  capShow('paste');
  $('srcText').focus();
});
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
    name: v.name, age: v.age ? parseInt(v.age, 10) || null : null, phone: v.phone, careNeed: v.careNeed, payer: v.payer,
    dischargeDate: v.dischargeDate, referrer: v.referrer, notes: v.notes,
    source: v.referrer ? 'Hospital referral' : 'Chrome extension', sourceUrl: state.capture && state.capture.meta && state.capture.meta.url || null,
  };
  const btn = $('capSave');
  btn.disabled = true; btn.textContent = 'Saving…';
  const r = await send({ type: 'createLead', lead });
  btn.disabled = false; btn.textContent = 'Save as lead';
  if (!r || !r.ok) { toast((r && r.error) || 'Could not save the lead.', 'bad'); return; }
  if (r.snapshot) { state.snap = r.snapshot; renderLine(); }
  const f = currentFacility();
  const stage = (r.row && r.row.stage) || packFor(f && f.care).stages[0];
  const leadId = r.row && r.row.id;
  const rows = [['Care need', lead.careNeed], ['Payer', lead.payer], ['Discharge', niceDate(lead.dischargeDate)], ['Referred by', lead.referrer]].filter((x) => x[1]);
  $('capDone').innerHTML = '<div class="done-ic">' + icon('check', 28) + '</div><h3>Lead saved</h3>' +
    '<p>' + esc(lead.name) + ' is in <b>' + esc(stage) + '</b> at ' + esc(f ? f.name : 'your building') + '. Admissions can see it now.</p>' +
    (rows.length ? '<dl>' + rows.map((x) => '<dt>' + esc(x[0]) + '</dt><dd>' + esc(x[1]) + '</dd>').join('') + '</dl>' : '') +
    '<div class="row-actions"><button class="btn btn-secondary" type="button" id="capAnother">Capture another</button>' +
    '<button class="btn btn-primary" type="button" id="openLead">Open lead ' + icon('external', 15) + '</button></div>';
  capShow('done');
  $('capAnother').addEventListener('click', () => { state.capture = null; $('srcText').value = ''; capShow('start'); });
  $('openLead').addEventListener('click', () => openApp(leadId ? ROUTES.lead(leadId) : ROUTES.admissions()));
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
  const f = currentFacility();
  const pack = packFor(f && f.care);
  if (!pack.departments.some((d) => d.id === state.dept)) { state.dept = null; state.deptTouched = false; }
  $('deptGrid').innerHTML = pack.departments.map((d) =>
    '<button class="dept" type="button" role="radio" aria-checked="' + (d.id === state.dept) + '" data-id="' + esc(d.id) + '" style="--c:' + esc(d.color) + '"><i></i>' + esc(d.name) + '</button>').join('');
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
  const pack = packFor((currentFacility() || {}).care);
  for (const [re, ids] of DEPT_HINTS) {
    if (!re.test(text)) continue;
    const hit = ids.find((id) => pack.departments.some((d) => d.id === id));
    if (hit) { setDept(hit, false); return; }
  }
}
$('cReason').addEventListener('input', suggestDept);

function renderPriority() {
  $('prioSeg').innerHTML = PRIORITIES.map((p) =>
    '<button type="button" role="radio" class="' + (p.p === 1 ? 'p1' : '') + '" aria-checked="' + (p.p === state.prio) + '" data-p="' + p.p + '"><b>' + p.label + '</b><small>' + esc(p.name) + '</small></button>').join('');
  const p = PRIORITIES.find((x) => x.p === state.prio);
  $('slaHint').textContent = 'SLA ' + p.sla;
  $('p1Warn').hidden = state.prio !== 1;
  $('callSave').textContent = state.prio === 1 ? 'Create P1 case and page on-call' : 'Create case';
}
$('prioSeg').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-p]');
  if (!b) return;
  state.prio = +b.dataset.p;
  renderPriority();
});

$('callForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const reason = $('cReason').value.trim();
  if (!reason) { $('cReason').focus(); toast('Add the reason for the call.', 'bad'); return; }
  if (!state.dept) { toast('Pick a department to route it to.', 'bad'); $('deptGrid').querySelector('.dept') && $('deptGrid').querySelector('.dept').focus(); return; }
  const c = { caller: $('cCaller').value.trim(), phone: $('cPhone').value.trim(), reason, department: state.dept, priority: state.prio };
  const btn = $('callSave');
  btn.disabled = true; btn.textContent = 'Creating…';
  const r = await send({ type: 'createCase', case: c });
  btn.disabled = false; renderPriority();
  if (!r || !r.ok) { toast((r && r.error) || 'Could not create the case.', 'bad'); return; }
  if (r.snapshot) { state.snap = r.snapshot; renderLine(); }
  const pack = packFor((currentFacility() || {}).care);
  const dept = (pack.departments.find((d) => d.id === c.department) || { name: c.department }).name;
  const id = r.row && r.row.id;
  const p = PRIORITIES.find((x) => x.p === c.priority);
  const due = new Date(Date.now() + CASE_SLA_MIN[c.priority] * 60000);
  $('callDone').innerHTML = '<div class="done-ic">' + icon('check', 28) + '</div><h3>Case' + (id ? ' #' + esc(id) : '') + ' created</h3>' +
    '<p>Routed to <b>' + esc(dept) + '</b>' + (c.priority === 1 ? '. The charge nurse and administrator have been paged.' : '. The owner is notified and the SLA clock is running.') + '</p>' +
    '<dl><dt>Priority</dt><dd>' + esc(p.label + ' · ' + p.name) + '</dd><dt>Due</dt><dd class="num">' + esc(due.toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })) + '</dd>' +
    (c.caller ? '<dt>Caller</dt><dd>' + esc(c.caller) + '</dd>' : '') + '</dl>' +
    '<div class="row-actions"><button class="btn btn-secondary" type="button" id="callAnother">Log another</button>' +
    '<button class="btn btn-primary" type="button" id="openCase">Open case ' + icon('external', 15) + '</button></div>';
  $('callForm').hidden = true;
  $('callDone').hidden = false;
  $('callAnother').addEventListener('click', resetCall);
  $('openCase').addEventListener('click', () => openApp(id ? ROUTES.case(id) : ROUTES.cases()));
  toast('Case created');
});

function resetCall() {
  $('callForm').reset();
  state.prio = 3; state.dept = null; state.deptTouched = false;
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
  if (area === 'session' && changes.pendingCapture && changes.pendingCapture.newValue) { checkPending(); return; }
  if (area !== 'local') return;
  if (changes.snapshot) {
    const s = changes.snapshot.newValue;
    if (s && state.settings && s.facilityId === state.settings.facilityId) { state.snap = s; renderLine(); renderFacility(); }
  }
  if (changes.settings) {
    const prev = state.settings || {};
    state.settings = await getSettings();
    applyTheme(state.settings.theme);
    if (prev.mode !== state.settings.mode || prev.facilityId !== state.settings.facilityId) {
      state.snap = null; state.seenIds = null;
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
  await loadFacilities();
  renderDepartments();
  renderLine();
  await checkPending();
  const r = await send({ type: 'poll' });
  if (r && r.ok && r.snapshot && r.snapshot.facilityId === state.settings.facilityId) { state.snap = r.snapshot; renderLine(); renderFacility(); }
  document.documentElement.classList.add('ready');
}

init();
