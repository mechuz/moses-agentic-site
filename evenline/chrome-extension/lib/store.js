/* Thin wrappers around chrome.storage. Everything stays on this device (chrome.storage.local);
   the pending referral capture handed from the context menu to the panel uses chrome.storage.session. */
import { DEFAULT_SETTINGS } from './config.js';

function merge(base, over) {
  const out = Array.isArray(base) ? base.slice() : Object.assign({}, base);
  for (const k of Object.keys(over || {})) {
    const v = over[k];
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && base && typeof base[k] === 'object' ? merge(base[k], v) : v;
  }
  return out;
}

export async function getSettings() {
  const { settings } = await chrome.storage.local.get('settings');
  return merge(DEFAULT_SETTINGS, settings || {});
}

export async function saveSettings(patch) {
  const cur = await getSettings();
  const next = merge(cur, patch);
  await chrome.storage.local.set({ settings: next });
  return next;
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
