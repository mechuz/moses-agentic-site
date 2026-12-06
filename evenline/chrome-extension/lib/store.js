/* Thin wrappers around chrome.storage. Everything stays on this device.
   - chrome.storage.local: settings, the latest snapshot, demo data, alert bookkeeping.
   - chrome.storage.session (memory only, cleared when Chrome quits or the extension updates): the sign-in session
     and the capture hand-off from the context menu to the panel. Only extension pages and the service worker can
     read it (the default TRUSTED_CONTEXTS access level; the extension has no content scripts). */
import { DEFAULT_SETTINGS } from './config.js';

function merge(base, over) {
  const out = Array.isArray(base) ? base.slice() : Object.assign({}, base);
  for (const k of Object.keys(over || {})) {
    const v = over[k];
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && base && typeof base[k] === 'object' ? merge(base[k], v) : v;
  }
  return out;
}

/* Keys that older builds kept in settings and that must never be read again (the token now lives in the session store). */
const RETIRED = ['accessToken'];

export async function getSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  const out = merge(DEFAULT_SETTINGS, settings || {});
  for (const k of RETIRED) delete out[k];
  return out;
}

export async function saveSettings(patch) {
  const cur = await getSettings();
  const next = merge(cur, patch);
  for (const k of RETIRED) delete next[k];
  await chrome.storage.local.set({ settings: next });
  return next;
}

/* Removes retired keys from what is stored on disk (run on install, update and startup). */
export async function scrubSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  if (settings && RETIRED.some((k) => k in settings)) {
    const clean = Object.assign({}, settings);
    for (const k of RETIRED) delete clean[k];
    await chrome.storage.local.set({ settings: clean });
  }
}

export async function getLocal(key, fallback) {
  const got = await chrome.storage.local.get(key);
  return got[key] === undefined ? fallback : got[key];
}

export async function setLocal(key, value) {
  await chrome.storage.local.set({ [key]: value });
}

/* The session area is reachable from extension pages and the service worker only (not content scripts). */
export async function setPendingCapture(capture) {
  await chrome.storage.session.set({ pendingCapture: Object.assign({ at: Date.now() }, capture) });
}

export async function takePendingCapture() {
  const { pendingCapture } = await chrome.storage.session.get('pendingCapture');
  if (pendingCapture) await chrome.storage.session.remove('pendingCapture');
  return pendingCapture || null;
}

/* What the panel should bring into view when a notification opens it ({tab, kind, facilityId, id}). */
export async function takePanelFocus() {
  const { panelFocus } = await chrome.storage.session.get('panelFocus');
  if (panelFocus) await chrome.storage.session.remove('panelFocus');
  return panelFocus && Date.now() - panelFocus.at < 2 * 60000 ? panelFocus : null;
}

/* Sign-in session store for lib/auth.js.
   Default: chrome.storage.session only, so the refresh token is never written to disk. The trade-off: the user
   signs in again after Chrome restarts or the extension updates (the toolbar icon shows "!" and one notification
   asks them to). With "Stay signed in" (session.persist) a copy is also kept in chrome.storage.local, which
   survives restarts but sits in the Chrome profile on disk: fine on a personal, encrypted computer, not on a
   shared front-desk one. */
const SESSION_KEY = 'evAuth';
const KEEP_KEY = 'evAuthKeep';

export const authStore = {
  async load() {
    const got = await chrome.storage.session.get(SESSION_KEY);
    if (got[SESSION_KEY]) return got[SESSION_KEY];
    const kept = (await chrome.storage.local.get(KEEP_KEY))[KEEP_KEY];
    if (kept) {
      await chrome.storage.session.set({ [SESSION_KEY]: kept });
      return kept;
    }
    return null;
  },
  async save(session) {
    await chrome.storage.session.set({ [SESSION_KEY]: session });
    if (session && session.persist) await chrome.storage.local.set({ [KEEP_KEY]: session });
    else await chrome.storage.local.remove(KEEP_KEY);
  },
  async clear() {
    await chrome.storage.session.remove(SESSION_KEY);
    await chrome.storage.local.remove(KEEP_KEY);
  },
};
