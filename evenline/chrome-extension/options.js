/* Evenline options: account connection, building, notifications, appearance, demo controls. */
import { icon, esc } from './lib/icons.js';
import { getSettings, saveSettings } from './lib/store.js';
import { packFor, DEFAULT_APP_URL } from './lib/config.js';
import { DEMO_FACILITIES } from './lib/demo.js';

const $ = (id) => document.getElementById(id);
let settings;

function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === 'light' || theme === 'dark') root.setAttribute('data-theme', theme); else root.removeAttribute('data-theme');
  try { localStorage.setItem('ev-theme', theme); } catch (e) { /* ignore */ }
}

function toast(text, kind = 'ok') {
  const t = $('toast');
  t.innerHTML = icon(kind === 'ok' ? 'checkCircle' : 'alert', 18) + '<span>' + esc(text) + '</span>';
  t.querySelector('.ic').style.color = kind === 'ok' ? 'var(--ok)' : 'var(--bad)';
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), 2600);
}

async function send(msg) {
  try { return await chrome.runtime.sendMessage(msg); } catch (e) { return { ok: false, error: e.message }; }
}

function getPath(obj, path) { return path.split('.').reduce((o, k) => (o ? o[k] : undefined), obj); }
function patchFor(path, value) { const keys = path.split('.'); const out = {}; let o = out; keys.forEach((k, i) => { o[k] = i === keys.length - 1 ? value : {}; o = o[k]; }); return out; }

/* ------------------------------------------------------------------ account */

function renderAccount() {
  const live = settings.mode === 'live';
  const host = (() => { try { return new URL(settings.apiBase).host; } catch (e) { return ''; } })();
  $('statusIc').className = 'status-ic' + (live ? ' ok' : '');
  $('statusIc').innerHTML = icon(live ? 'checkCircle' : 'sparkle', 20);
  $('statusTitle').textContent = live ? 'Connected' : 'Exploring with sample data';
  $('statusText').textContent = live ? 'Your Line from ' + host + '. Refreshes in the background.' : 'Everything works with fictional residents and families. Connect your Evenline account to see your real Line.';
  $('disconnect').hidden = !live;
  $('connectForm').hidden = live;
  $('modeLine').textContent = live ? 'Connected to ' + host : 'Demo mode · fictional sample data';
  $('demoSection').hidden = live;
  $('apiBase').value = settings.apiBase || '';
  $('anonKey').value = settings.anonKey || '';
  $('accessToken').value = settings.accessToken || '';
}

$('toggleToken').addEventListener('click', () => {
  const i = $('accessToken');
  i.type = i.type === 'password' ? 'text' : 'password';
  $('toggleToken').textContent = i.type === 'password' ? 'Show' : 'Hide';
});

$('connectForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const res = $('connectResult');
  res.className = 'result';
  const apiBase = $('apiBase').value.trim().replace(/\/+$/, '');
  const anonKey = $('anonKey').value.trim();
  const accessToken = $('accessToken').value.trim();
  let origin;
  try {
    const u = new URL(apiBase);
    if (u.protocol !== 'https:' && !/^(localhost|127\.0\.0\.1)$/.test(u.hostname)) throw new Error('https');
    origin = u.protocol + '//' + u.hostname + '/*';
  } catch (err) {
    res.className = 'result bad'; res.textContent = 'Enter the https:// address of your Evenline API.'; $('apiBase').focus(); return;
  }
  if (!anonKey || !accessToken) { res.className = 'result bad'; res.textContent = 'Add both the publishable key and your access token.'; return; }
  // Must run inside the click: Chrome only shows the permission prompt for a user gesture.
  const granted = await chrome.permissions.request({ origins: [origin] }).catch(() => false);
  if (!granted) { res.className = 'result bad'; res.textContent = 'Chrome needs permission to reach ' + new URL(apiBase).host + '.'; return; }
  $('connectBtn').disabled = true;
  res.textContent = 'Checking…';
  const candidate = Object.assign({}, settings, { apiBase, anonKey, accessToken, mode: 'live' });
  const r = await send({ type: 'testConnection', settings: candidate });
  $('connectBtn').disabled = false;
  if (!r || !r.ok) { res.className = 'result bad'; res.textContent = (r && r.error) || 'Could not connect.'; return; }
  const list = r.facilities || [];
  const facilityId = list.some((f) => f.id === settings.facilityId) ? settings.facilityId : (list[0] && list[0].id) || '';
  settings = await saveSettings({ apiBase, anonKey, accessToken, mode: 'live', facilityId });
  res.className = 'result ok'; res.textContent = '';
  await send({ type: 'settingsChanged' });
  renderAccount();
  renderFacilities(list);
  toast('Connected · ' + list.length + ' building' + (list.length === 1 ? '' : 's'));
});

$('disconnect').addEventListener('click', async () => {
  settings = await saveSettings({ mode: 'demo', accessToken: '', facilityId: DEMO_FACILITIES[0].id });
  await send({ type: 'settingsChanged' });
  renderAccount();
  loadFacilities();
  toast('Disconnected. Back to sample data.');
});

/* ------------------------------------------------------------------ building */

function renderFacilities(list) {
  $('facilityList').innerHTML = list.length ? list.map((f) =>
    '<button class="row fac" type="button" role="radio" aria-checked="' + (f.id === settings.facilityId) + '" data-id="' + esc(f.id) + '">' +
      '<span class="radio"></span><div class="row-body"><b>' + esc(f.name) + '</b><span>' + esc([packFor(f.care).label, f.city].filter(Boolean).join(' · ')) + '</span></div>' +
      '<span class="care">' + esc(packFor(f.care).short) + '</span></button>').join('')
    : '<div class="row"><div class="row-body"><b>No buildings yet</b><span>Ask your Evenline administrator to add you to a building.</span></div></div>';
}

$('facilityList').addEventListener('click', async (e) => {
  const b = e.target.closest('.fac');
  if (!b) return;
  settings = await saveSettings({ facilityId: b.dataset.id });
  for (const x of document.querySelectorAll('.fac')) x.setAttribute('aria-checked', String(x === b));
  send({ type: 'settingsChanged' });
});

async function loadFacilities() {
  const r = await send({ type: 'facilities' });
  renderFacilities((r && r.ok && r.facilities) || []);
}

/* ------------------------------------------------------------------ toggles, polling, theme */

function renderToggles() {
  for (const input of document.querySelectorAll('input[data-k]')) input.checked = !!getPath(settings, input.dataset.k);
  $('pollMinutes').value = String(settings.pollMinutes);
  for (const b of document.querySelectorAll('#themeSeg button')) b.setAttribute('aria-checked', String(b.dataset.theme === settings.theme));
  $('appUrl').value = settings.appUrl || DEFAULT_APP_URL;
}

document.addEventListener('change', async (e) => {
  const k = e.target.dataset && e.target.dataset.k;
  if (!k) return;
  settings = await saveSettings(patchFor(k, e.target.checked));
  send({ type: 'settingsChanged' });
});

$('pollMinutes').addEventListener('change', async (e) => {
  settings = await saveSettings({ pollMinutes: Number(e.target.value) });
  send({ type: 'settingsChanged' });
  toast('Checking ' + e.target.selectedOptions[0].textContent.toLowerCase());
});

$('themeSeg').addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-theme]');
  if (!b) return;
  settings = await saveSettings({ theme: b.dataset.theme });
  applyTheme(settings.theme);
  renderToggles();
});

$('appUrl').addEventListener('change', async (e) => {
  const v = e.target.value.trim();
  try { const u = new URL(v); if (u.protocol !== 'https:') throw new Error(); } catch (err) { toast('Use an https:// address.', 'bad'); e.target.value = settings.appUrl; return; }
  settings = await saveSettings({ appUrl: v });
  toast('Saved');
});

/* ------------------------------------------------------------------ demo */

$('simulate').addEventListener('click', async () => {
  const r = await send({ type: 'simulateP1' });
  if (r && r.ok) toast('P1 sent. Watch for the alert.');
  else toast((r && r.error) || 'Could not simulate.', 'bad');
});

$('resetDemo').addEventListener('click', async () => {
  const r = await send({ type: 'resetDemo' });
  if (r && r.ok) toast('Sample data reset');
});

/* ------------------------------------------------------------------ shortcuts */

async function renderShortcuts() {
  const cmds = await chrome.commands.getAll();
  const label = { _execute_action: 'Open the Evenline panel', 'capture-referral': 'Capture a referral' };
  $('shortcutRows').innerHTML = cmds.map((c) => {
    const keys = c.shortcut ? c.shortcut.replace(/⌥/g, 'Alt+').replace(/⇧/g, 'Shift+').replace(/⌘/g, 'Cmd+').replace(/⌃/g, 'Ctrl+').split('+').filter(Boolean) : [];
    return '<div class="sc"><span>' + esc(label[c.name] || c.description || c.name) + '</span><span>' + (keys.length ? keys.map((k) => '<kbd>' + esc(k) + '</kbd>').join('') : 'Not set') + '</span></div>';
  }).join('');
}
$('openShortcuts').addEventListener('click', () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }));

/* ------------------------------------------------------------------ init */

chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area === 'local' && changes.settings) { settings = await getSettings(); applyTheme(settings.theme); renderToggles(); }
});

(async function init() {
  settings = await getSettings();
  applyTheme(settings.theme);
  $('version').textContent = 'Version ' + chrome.runtime.getManifest().version;
  renderAccount();
  renderToggles();
  await loadFacilities();
  renderShortcuts();
})();
