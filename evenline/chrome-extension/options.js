/* Family Concierge options: sign-in, building, notifications, appearance, demo controls. */
import { icon, esc } from './lib/icons.js';
import { getSettings, saveSettings } from './lib/store.js';
import { packFor, DEFAULT_APP_URL, DEFAULT_API, originPattern } from './lib/config.js';
import { normalizeEmail, SIGNED_OUT_MESSAGE } from './lib/auth.js';

const $ = (id) => document.getElementById(id);
let settings;
let auth = { signedIn: false };
let pendingEmail = '';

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
const hostOf = (u) => { try { return new URL(u).host; } catch (e) { return ''; } };
function say(id, text, kind) { const el = $(id); el.className = 'result' + (kind ? ' ' + kind : ''); el.textContent = text || ''; }

const ROLE = { owner: 'Owner', admin: 'Administrator', director: 'Director', staff: 'Staff', oncall: 'On call' };

/* ------------------------------------------------------------------ account */

async function refreshAuth() {
  const r = await send({ type: 'auth.status' });
  auth = (r && r.ok && r.auth) || { signedIn: false };
}

function renderAccount() {
  const live = settings.mode === 'live';
  const signedIn = live && auth.signedIn;
  const expired = live && !auth.signedIn;
  const host = hostOf(settings.apiBase);
  $('statusIc').className = 'status-ic' + (signedIn ? ' ok' : expired ? ' bad' : '');
  $('statusIc').innerHTML = icon(signedIn ? 'checkCircle' : expired ? 'alert' : 'sparkle', 20);
  $('statusTitle').textContent = signedIn ? 'Signed in as ' + (auth.email || settings.email) : expired ? 'Signed out' : 'Exploring with sample data';
  $('statusText').textContent = signedIn
    ? [ROLE[settings.role], 'Your Line from ' + (DEFAULT_API.url && settings.apiBase === DEFAULT_API.url ? 'Family Concierge' : host) + ', refreshed in the background.'].filter(Boolean).join(' · ')
    : expired ? SIGNED_OUT_MESSAGE
      : 'Everything works with fictional residents and families. Sign in with your Family Concierge work email to see your real Line.';
  $('signOut').hidden = !signedIn;
  $('keepRow').hidden = !signedIn;
  $('keep').checked = !!auth.persist;
  const showCode = !signedIn && !!pendingEmail;
  $('emailForm').hidden = signedIn || showCode;
  $('codeForm').hidden = !showCode;
  $('useDemo').hidden = !expired;
  $('modeLine').textContent = signedIn ? 'Signed in · ' + (auth.email || settings.email) : expired ? 'Signed out' : 'Demo mode · fictional sample data';
  $('demoSection').hidden = live;
  if (!$('email').value) $('email').value = settings.email || '';
  $('apiBase').value = settings.apiBase || DEFAULT_API.url || '';
  $('anonKey').value = settings.anonKey || DEFAULT_API.publishableKey || '';
  // Family Concierge's own server is built in: the server fields stay folded away unless it is missing or was changed.
  if (!DEFAULT_API.url || (settings.apiBase && settings.apiBase !== DEFAULT_API.url)) $('serverBox').open = true;
}

function readServer() {
  const apiBase = $('apiBase').value.trim().replace(/\/+$/, '');
  const anonKey = $('anonKey').value.trim();
  let u;
  try { u = new URL(apiBase); } catch (e) { return { error: 'Enter the https:// address of the Family Concierge server.', field: 'apiBase' }; }
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(u.hostname))) {
    return { error: 'The Family Concierge server address must start with https://.', field: 'apiBase' };
  }
  if (!anonKey) return { error: 'Add the publishable key for this server.', field: 'anonKey' };
  return { apiBase, anonKey };
}

$('emailForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = normalizeEmail($('email').value);
  if (!email) { say('emailResult', 'Enter your work email address.', 'bad'); $('email').focus(); return; }
  const server = readServer();
  if (server.error) { $('serverBox').open = true; say('emailResult', server.error, 'bad'); $(server.field).focus(); return; }
  // Ask for the server's site access first, while the click still counts as a user gesture.
  const granted = await chrome.permissions.request({ origins: [originPattern(server.apiBase)] }).catch(() => false);
  if (!granted) { say('emailResult', 'Chrome needs your OK to reach ' + hostOf(server.apiBase) + '. Family Concierge uses it only to talk to your account.', 'bad'); return; }
  $('sendCode').disabled = true;
  say('emailResult', 'Sending…');
  const r = await send({ type: 'auth.sendCode', email, apiBase: server.apiBase, anonKey: server.anonKey });
  $('sendCode').disabled = false;
  if (!r || !r.ok) { say('emailResult', (r && r.error) || 'Could not send a code.', 'bad'); return; }
  say('emailResult', '');
  settings = await getSettings();
  pendingEmail = email;
  $('codeEmail').textContent = email;
  $('code').value = '';
  $('persist').checked = !!settings.keepSignedIn;
  say('codeResult', 'Check your inbox. Each code works once.');
  renderAccount();
  $('code').focus();
});

$('backToEmail').addEventListener('click', () => { pendingEmail = ''; say('codeResult', ''); renderAccount(); $('email').focus(); });

$('codeForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const code = $('code').value.replace(/\s+/g, '');
  if (!/^\d{6,10}$/.test(code)) { say('codeResult', 'Enter the code from the email (6 digits).', 'bad'); $('code').focus(); return; }
  if ($('verify').disabled) return;
  $('verify').disabled = true;
  say('codeResult', 'Signing in…');
  const r = await send({ type: 'auth.verify', email: pendingEmail, code, persist: $('persist').checked });
  $('verify').disabled = false;
  if (!r || !r.ok) {
    say('codeResult', (r && r.error) || 'Sign-in failed.', 'bad');
    if (r && r.code === 'not_staff') { pendingEmail = ''; renderAccount(); say('emailResult', r.error, 'bad'); }
    return;
  }
  pendingEmail = '';
  say('codeResult', '');
  settings = await getSettings();
  await refreshAuth();
  renderAccount();
  renderFacilities(r.facilities || []);
  const n = (r.facilities || []).length;
  toast('Signed in · ' + n + ' building' + (n === 1 ? '' : 's'));
});

$('code').addEventListener('input', (e) => {
  // Paste-friendly: digits only, and a pasted or autofilled code signs in straight away.
  const v = e.target.value.replace(/\D+/g, '').slice(0, 10);
  if (v !== e.target.value) e.target.value = v;
  const whole = e.inputType === 'insertFromPaste' || e.inputType === 'insertReplacementText' || !e.inputType;
  if (whole && v.length >= 6 && !$('verify').disabled) $('codeForm').requestSubmit();
});

async function signOutToDemo(message) {
  $('signOut').disabled = true;
  const r = await send({ type: 'auth.signOut' });
  $('signOut').disabled = false;
  settings = await getSettings();
  await refreshAuth();
  pendingEmail = '';
  renderAccount();
  loadFacilities();
  if (r && r.ok) toast(message);
}
$('signOut').addEventListener('click', () => signOutToDemo('Signed out. Back to sample data.'));
$('useDemo').addEventListener('click', () => signOutToDemo('Showing sample data.'));

$('keep').addEventListener('change', async (e) => {
  const r = await send({ type: 'auth.keep', persist: e.target.checked });
  if (r && r.ok) toast(e.target.checked ? 'You’ll stay signed in on this computer.' : 'You’ll sign in again after Chrome restarts.');
  settings = await getSettings();
  await refreshAuth();
});

/* ------------------------------------------------------------------ building */

function renderFacilities(list) {
  const waiting = settings.mode === 'live' && !auth.signedIn;
  $('facilityList').innerHTML = list.length ? list.map((f) =>
    '<button class="row fac" type="button" role="radio" aria-checked="' + (f.id === settings.facilityId) + '" data-id="' + esc(f.id) + '">' +
      '<span class="radio"></span><div class="row-body"><b>' + esc(f.name) + '</b><span>' + esc([packFor(f.care).label, f.city].filter(Boolean).join(' · ')) + '</span></div>' +
      '<span class="care">' + esc(packFor(f.care).short) + '</span></button>').join('')
    : '<div class="row"><div class="row-body"><b>' + (waiting ? 'Sign in to see your buildings' : 'No buildings yet') + '</b><span>' +
      (waiting ? 'Your buildings appear here after you sign in.' : 'Ask your Family Concierge administrator to add you to a building.') + '</span></div></div>';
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
  const v = e.target.value.trim() || DEFAULT_APP_URL;
  try { const u = new URL(v); if (u.protocol !== 'https:') throw new Error(); } catch (err) { toast('Use an https:// address.', 'bad'); e.target.value = settings.appUrl; return; }
  settings = await saveSettings({ appUrl: v });
  e.target.value = v;
  toast('Saved');
});

/* ------------------------------------------------------------------ demo */

$('simulate').addEventListener('click', async () => {
  const r = await send({ type: 'simulateP1' });
  if (r && r.ok) toast('Emergency case sent. Watch for the alert.');
  else toast((r && r.error) || 'Could not simulate.', 'bad');
});

$('resetDemo').addEventListener('click', async () => {
  const r = await send({ type: 'resetDemo' });
  if (r && r.ok) toast('Sample data reset');
});

/* ------------------------------------------------------------------ shortcuts */

async function renderShortcuts() {
  const cmds = await chrome.commands.getAll();
  const label = { _execute_action: 'Open the Family Concierge panel', 'capture-referral': 'Capture a referral' };
  $('shortcutRows').innerHTML = cmds.map((c) => {
    const keys = c.shortcut ? c.shortcut.replace(/⌥/g, 'Alt+').replace(/⇧/g, 'Shift+').replace(/⌘/g, 'Cmd+').replace(/⌃/g, 'Ctrl+').split('+').filter(Boolean) : [];
    return '<div class="sc"><span>' + esc(label[c.name] || c.description || c.name) + '</span><span>' + (keys.length ? keys.map((k) => '<kbd>' + esc(k) + '</kbd>').join('') : 'Not set') + '</span></div>';
  }).join('');
}
$('openShortcuts').addEventListener('click', () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }));

/* ------------------------------------------------------------------ init */

chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area === 'local' && changes.settings) {
    const prev = settings || {};
    settings = await getSettings();
    applyTheme(settings.theme);
    renderToggles();
    if (prev.mode !== settings.mode) { await refreshAuth(); renderAccount(); loadFacilities(); }
  }
  // The service worker ended the session (refresh token rejected): show it here straight away.
  if (area === 'session' && changes.evAuth) { await refreshAuth(); renderAccount(); }
});

(async function init() {
  settings = await getSettings();
  applyTheme(settings.theme);
  $('version').textContent = 'Version ' + chrome.runtime.getManifest().version;
  await refreshAuth();
  renderAccount();
  renderToggles();
  await loadFacilities();
  renderShortcuts();
})();
