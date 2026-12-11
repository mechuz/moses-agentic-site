/* Family Concierge for Chrome: service worker.
   Polls the Line on a chrome.alarms schedule, keeps the toolbar badge honest (the count, or "!" when it cannot
   update), raises notifications for new severity 5 (P1) cases and for a lost connection or sign-in, owns the sign-in session
   (lib/auth.js through lib/api.js) and every write (single writer for demo data). */
import { getSettings, saveSettings, getLocal, setLocal, setPendingCapture, scrubSettings } from './lib/store.js';
import * as api from './lib/api.js';
import { SIGNED_OUT_MESSAGE } from './lib/auth.js';
import { resetDemo, demoSimulateP1, demoMarkSeen, DEMO_FACILITIES } from './lib/demo.js';
import { consoleLink, ROUTES, originPattern, departmentsFor, DEFAULT_API } from './lib/config.js';
import { grabFromTab } from './lib/grab.js';

const ALARM = 'evenline-poll';
const MENU = { captureSelection: 'ev-capture-selection', capturePage: 'ev-capture-page', logCall: 'ev-log-call' };
const OFFLINE_ALERT_AFTER = 3;   // consecutive failed checks before the "not updating" notification

/* ------------------------------------------------------------------ lifecycle (listeners registered at top level) */

chrome.runtime.onInstalled.addListener(() => { setup(); });
chrome.runtime.onStartup.addListener(() => { setup(); });

async function setup() {
  await scrubSettings();            // drops the access token older builds kept in settings
  await pruneHostPermissions();     // older builds asked for per-site access: keep only the Family Concierge server
  try { await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }); } catch (e) { /* older Chrome */ }
  await new Promise((r) => chrome.contextMenus.removeAll(r));
  chrome.contextMenus.create({ id: MENU.captureSelection, title: 'Capture referral with Family Concierge', contexts: ['selection'] });
  chrome.contextMenus.create({ id: MENU.logCall, title: 'Log a call with this text', contexts: ['selection'] });
  chrome.contextMenus.create({ id: MENU.capturePage, title: 'Capture referral from this page', contexts: ['page', 'frame'] });
  await schedule();
  await poll('setup');
}

/* The only site access the extension keeps is the Family Concierge server of a signed-in account. */
async function pruneHostPermissions() {
  const s = await getSettings();
  const keep = s.mode === 'live' ? originPattern(s.apiBase) : null;
  const { origins = [] } = await chrome.permissions.getAll();
  const extra = origins.filter((o) => o !== keep);
  if (extra.length) await chrome.permissions.remove({ origins: extra }).catch(() => false);
}

async function schedule() {
  const s = await getSettings();
  const period = Math.max(0.5, Number(s.pollMinutes) || 1);
  const cur = await chrome.alarms.get(ALARM);
  if (!cur || cur.periodInMinutes !== period) {
    await chrome.alarms.clear(ALARM);
    await chrome.alarms.create(ALARM, { periodInMinutes: period, delayInMinutes: period });
  }
}

chrome.alarms.onAlarm.addListener((alarm) => { if (alarm.name === ALARM) poll('alarm'); });

/* The window the user last worked in, so a notification click can open the side panel there synchronously. */
let lastWindowId = null;
chrome.windows.onFocusChanged.addListener((id) => { if (id !== chrome.windows.WINDOW_ID_NONE) lastWindowId = id; });
chrome.windows.getLastFocused().then((w) => { if (w && lastWindowId === null) lastWindowId = w.id; }, () => {});

/* ------------------------------------------------------------------ polling */

let inflight = null;
const EMPTY = { queue: [], openCases: 0, inquiriesToday: 0, p1Cases: [] };
// Errors after which nothing from the last snapshot may stay on screen: the session ended, or this account cannot
// see the building. Other errors (offline, 5xx) keep the last data, shown as not updating.
const DROP_DATA = new Set(['signed_out', 'config', 'forbidden', 'not_found']);

function poll(reason) {
  if (inflight) return inflight;
  inflight = (async () => {
    const s = await getSettings();
    const prev = await getLocal('snapshot', null);
    const same = !!prev && prev.facilityId === s.facilityId && prev.mode === s.mode;
    let snap = null, error = null;
    try {
      snap = await api.snapshot(s);
    } catch (e) {
      error = { code: e.code || 'error', message: e.message || String(e) };
    }
    const base = { mode: s.mode, facilityId: s.facilityId, reason };
    let record;
    if (snap) {
      const now = Date.now();
      record = Object.assign({}, EMPTY, snap, base, { error: null, fetchedAt: now, lastOkAt: now });
    } else if (DROP_DATA.has(error.code)) {
      const f = same && prev.facility ? { id: prev.facility.id, name: prev.facility.name, city: prev.facility.city, care: prev.facility.care } : null;
      record = Object.assign({}, EMPTY, base, { facility: f, error, fetchedAt: 0, lastOkAt: same ? prev.lastOkAt || 0 : 0 });
    } else {
      record = Object.assign({}, EMPTY, same ? prev : {}, base, { error, fetchedAt: same ? prev.fetchedAt || 0 : 0, lastOkAt: same ? prev.lastOkAt || 0 : 0 });
    }
    await setLocal('snapshot', record);
    const health = await updateHealth(record, s);
    await updateBadge(record, s, health);
    if (snap) await notifyChanges(record, s);
    return record;
  })().finally(() => { inflight = null; });
  return inflight;
}

const hhmm = (ts) => new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/* Connection health. One sticky notification when the sign-in ends; one after OFFLINE_ALERT_AFTER failed checks
   in a row; both are cleared by the next good check. */
async function updateHealth(snap, s) {
  const prev = await getLocal('health', null);
  if (!snap.error) {
    if (prev && prev.notified) await clearHealthNotifications();
    const ok = { failures: 0, since: 0, lastOkAt: snap.fetchedAt, notified: null };
    await setLocal('health', ok);
    return ok;
  }
  const h = Object.assign({ failures: 0, since: 0, lastOkAt: 0, notified: null }, prev || {});
  h.failures += 1;
  if (!h.since) h.since = Date.now();
  if (snap.lastOkAt) h.lastOkAt = snap.lastOkAt;
  const kind = snap.error.code === 'signed_out' ? 'auth' : 'offline';
  const due = kind === 'auth' || h.failures >= OFFLINE_ALERT_AFTER;
  // An "offline" alert never replaces a "sign in again" one: signing in is the action that matters.
  if (s.mode === 'live' && due && h.notified !== kind && h.notified !== 'auth') {
    await clearHealthNotifications();
    const since = h.lastOkAt ? 'No updates since ' + hhmm(h.lastOkAt) + '. ' : '';
    await chrome.notifications.create('health|' + kind, kind === 'auth' ? {
      type: 'basic', iconUrl: 'icons/icon-128.png', priority: 2, requireInteraction: true,
      title: 'Sign in to Family Concierge again',
      message: since + SIGNED_OUT_MESSAGE,
      buttons: [{ title: 'Sign in' }],
    } : {
      type: 'basic', iconUrl: 'icons/icon-128.png', priority: 2, requireInteraction: true,
      title: "Family Concierge isn't updating",
      message: since + "New conversations and emergency (severity 5) alerts won't reach this browser until it reconnects. " + (snap.error.message || ''),
      buttons: [{ title: 'Try again' }],
    });
    h.notified = kind;
  }
  await setLocal('health', h);
  return h;
}

async function clearHealthNotifications() {
  await chrome.notifications.clear('health|auth');
  await chrome.notifications.clear('health|offline');
}

async function updateBadge(snap, s, health) {
  const fac = snap.facility ? snap.facility.name : 'Family Concierge';
  if (snap.error) {
    // Never leave an old count on the icon as if it were current.
    const since = snap.lastOkAt || (health && health.lastOkAt);
    const why = snap.error.code === 'signed_out' ? 'signed out' : snap.error.message || 'connection problem';
    await chrome.action.setBadgeText({ text: '!' });
    await chrome.action.setBadgeBackgroundColor({ color: '#E5484D' });
    try { await chrome.action.setBadgeTextColor({ color: '#FFFFFF' }); } catch (e) { /* Chrome < 110 */ }
    await chrome.action.setTitle({ title: 'Family Concierge · not updating' + (since ? ' since ' + hhmm(since) : '') + ' · ' + why });
    return;
  }
  const now = Date.now();
  const n = (snap.queue || []).length;
  const hot = (snap.p1Cases || []).length > 0 || (snap.queue || []).some((c) => c.priority === 1 || c.slaDueAt < now);
  const text = !s.notify.badge ? '' : n > 99 ? '99+' : n > 0 ? String(n) : '';
  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color: hot ? '#E5484D' : '#F59E2B' });
  try { await chrome.action.setBadgeTextColor({ color: hot ? '#FFFFFF' : '#0A0E1A' }); } catch (e) { /* Chrome < 110 */ }
  await chrome.action.setTitle({ title: n ? 'Family Concierge · ' + n + ' waiting at ' + fac : 'Family Concierge · ' + fac });
}

/* ------------------------------------------------------------------ notifications */

function deptNamer(snap) {
  const list = (snap.facility && snap.facility.departments) || departmentsFor(snap.facility && snap.facility.care);
  return (d) => (list.find((x) => x.id === d || x.name === d) || { name: d || 'the on-duty team' }).name;
}

async function notifyChanges(snap, s) {
  const fid = snap.facilityId;
  const seenAll = await getLocal('seen', {});
  const seen = seenAll[fid] || null;
  const facName = snap.facility ? snap.facility.name : 'your building';
  const deptName = deptNamer(snap);

  const p1Ids = (snap.p1Cases || []).map((c) => String(c.id));
  const convIds = (snap.queue || []).map((c) => String(c.id));
  const breached = (snap.queue || []).filter((c) => c.slaDueAt < Date.now()).map((c) => String(c.id));

  if (!seen) {
    // First look at this building: take a baseline instead of flooding the user.
    seenAll[fid] = { p1: Array.from(new Set(p1Ids.concat((snap.seenP1 || []).map(String)))), conv: convIds, sla: breached };
    await setLocal('seen', seenAll);
    return;
  }

  const demoSeen = new Set((snap.seenP1 || []).map(String));
  const freshP1 = (snap.p1Cases || []).filter((c) => !seen.p1.includes(String(c.id)) && !demoSeen.has(String(c.id)));
  if (s.notify.p1) {
    for (const c of freshP1) {
      await chrome.notifications.create('p1|' + fid + '|' + c.id, {
        type: 'basic', iconUrl: 'icons/icon-128.png', priority: 2, requireInteraction: !!s.notify.p1Sticky,
        title: 'Severity 5 Emergency' + (c.number ? ' · case #' + c.number : '') + ' · ' + facName,
        message: s.notify.details && c.title ? c.title + ' · ' + deptName(c.department) : 'New emergency case for ' + deptName(c.department) + '. Open Family Concierge to respond.',
        contextMessage: 'Family Concierge · due within 15 min',
        buttons: [{ title: 'Show case' }],
      });
    }
  }

  const freshConv = convIds.filter((id) => !seen.conv.includes(id));
  if (s.notify.newConversation && freshConv.length) {
    const first = snap.queue.find((c) => String(c.id) === freshConv[0]);
    await chrome.notifications.create('conv|' + fid + '|' + freshConv[0], {
      type: 'basic', iconUrl: 'icons/icon-128.png', priority: 1,
      title: freshConv.length === 1 ? 'New conversation waiting' : freshConv.length + ' new conversations waiting',
      message: s.notify.details && first ? first.name + ': ' + first.summary : facName + ' · open the Family Concierge panel to pick it up.',
    });
  }

  const freshBreach = breached.filter((id) => !seen.sla.includes(id));
  if (s.notify.slaBreach && freshBreach.length) {
    await chrome.notifications.create('sla|' + fid + '|' + freshBreach[0], {
      type: 'basic', iconUrl: 'icons/icon-128.png', priority: 2,
      title: 'Hand-off SLA passed',
      message: freshBreach.length + ' conversation' + (freshBreach.length > 1 ? 's are' : ' is') + ' waiting past target at ' + facName + '.',
    });
  }

  seenAll[fid] = {
    p1: Array.from(new Set(seen.p1.concat(p1Ids))).slice(-300),
    conv: convIds.concat(seen.conv.filter((id) => !convIds.includes(id))).slice(0, 300),
    sla: Array.from(new Set(seen.sla.concat(breached))).slice(-300),
  };
  await setLocal('seen', seenAll);
  if (snap.mode === 'demo' && freshP1.length) await demoMarkSeen(fid, freshP1.map((c) => c.id));
}

/* A click on an alert opens what it is about, in the building it is about: the side panel, switched to that
   building with the case or conversation scrolled into view and highlighted (its "Open" button goes on to the
   console). When Chrome does not let the panel open from here, the console opens at the record instead
   (?fac= picks the building), or the panel page in a tab when no console address is known. */
function onNotification(id) {
  const [kind, fid, ref] = String(id).split('|');
  chrome.notifications.clear(id);
  if (kind === 'health') {
    if (fid === 'auth') chrome.runtime.openOptionsPage();
    else poll('retry');
    return Promise.resolve('health');
  }
  const focus = { at: Date.now(), kind, facilityId: fid, id: ref, tab: 'line' };
  // sidePanel.open has to be called synchronously in the click. The panel takes the focus when it loads or,
  // when it is already open, from storage.onChanged.
  const stored = chrome.storage.session.set({ panelFocus: focus });
  const opening = lastWindowId !== null
    ? chrome.sidePanel.open({ windowId: lastWindowId }).then(() => true, () => false)
    : Promise.resolve(false);
  return Promise.all([opening, stored]).then(async ([opened]) => {
    if (opened) return 'panel';
    const s = await getSettings();
    const snap = await getLocal('snapshot', null);
    const route = kind === 'p1' ? ROUTES.case(ref) : kind === 'conv' ? ROUTES.conversation(ref) : ROUTES.line();
    const consoleUrl = snap && snap.facilityId === fid && snap.facility ? snap.facility.consoleUrl : '';
    const link = consoleLink({ mode: s.mode, appUrl: s.appUrl, facilityId: fid, consoleUrl }, route);
    await chrome.tabs.create({ url: link || chrome.runtime.getURL('sidepanel.html?view=tab') });
    return link ? 'console' : 'tab';
  });
}

chrome.notifications.onClicked.addListener((id) => { onNotification(id); });
chrome.notifications.onButtonClicked.addListener((id) => { onNotification(id); });

/* ------------------------------------------------------------------ capture: context menu + keyboard shortcut */

chrome.contextMenus.onClicked.addListener((info, tab) => {
  // sidePanel.open must run synchronously inside the user gesture, before any await.
  if (tab && tab.windowId !== undefined) chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
  handleMenu(info, tab);
});

async function handleMenu(info, tab) {
  const kind = info.menuItemId === MENU.logCall ? 'call' : 'referral';
  let text = info.selectionText || '';
  let title = tab ? tab.title : '';
  let url = info.frameUrl || info.pageUrl || (tab && tab.url) || '';
  // The context-menu click grants activeTab: re-read the selection with its line breaks intact.
  if (tab && tab.id !== undefined) {
    try {
      const r = await grabFromTab(tab.id, info.frameId);
      if (info.menuItemId === MENU.capturePage || r.selection) text = info.menuItemId === MENU.capturePage ? r.text : r.selection;
      title = r.title || title; url = r.url || url;
    } catch (e) { /* restricted page: fall back to the plain selection text */ }
  }
  await setPendingCapture({ kind, text, title, url, via: info.menuItemId === MENU.capturePage ? 'page' : 'selection' });
}

chrome.commands.onCommand.addListener((command, tab) => {
  if (command !== 'capture-referral') return;
  if (tab && tab.windowId !== undefined) chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
  (async () => {
    let r = null;
    try { if (tab && tab.id !== undefined) r = await grabFromTab(tab.id); } catch (e) { /* restricted page */ }
    await setPendingCapture({ kind: 'referral', text: r ? r.text : '', title: r ? r.title : '', url: r ? r.url : '', via: r && r.selection ? 'selection' : 'page', error: r ? null : 'unreadable' });
  })();
});

/* ------------------------------------------------------------------ sign-in */

function fail(code, message) { return Object.assign(new Error(message), { code }); }

/* Server settings: Family Concierge's own project unless the Options page sends others (development, self-hosting). */
function serverPatch(msg) {
  const apiBase = String((msg && msg.apiBase) || DEFAULT_API.url || '').trim().replace(/\/+$/, '');
  const anonKey = String((msg && msg.anonKey) || DEFAULT_API.publishableKey || '').trim();
  if (!apiBase || !anonKey) throw fail('config', 'Add the Family Concierge server address and publishable key.');
  return { apiBase, anonKey };
}

async function signIn(msg) {
  const s = await getSettings();
  const session = await api.auth.verifyCode(s, msg.email, msg.code, { persist: !!msg.persist });
  let who;
  try {
    who = await api.whoAmI(s, session.user.id);
  } catch (e) {
    await api.auth.signOut(s);
    throw e;
  }
  if (!who.staff) {
    await api.auth.signOut(s);
    throw fail('not_staff', who.member
      ? 'This is a family account. Family Concierge for Chrome is for community staff; families use the Family Concierge app.'
      : "This account isn't on a Family Concierge community yet. Ask your Family Concierge administrator to add you.");
  }
  const facilities = await api.listFacilities(Object.assign({}, s, { mode: 'live' }));
  const facilityId = facilities.some((f) => f.id === s.facilityId) ? s.facilityId : (facilities[0] && facilities[0].id) || '';
  await saveSettings({ mode: 'live', email: session.user.email || msg.email, keepSignedIn: !!msg.persist, facilityId, role: who.role || '' });
  await setLocal('health', null);
  await clearHealthNotifications();
  await schedule();
  const snapshot = await poll('signin');
  return { facilities, role: who.role, name: who.name, email: session.user.email, snapshot };
}

/* Deliberate sign-out: revoke the session, forget it, give back the server's site access, return to sample data. */
async function signOut() {
  const s = await getSettings();
  await api.auth.signOut(s);
  const origin = originPattern(s.apiBase);
  if (origin) await chrome.permissions.remove({ origins: [origin] }).catch(() => false);
  await saveSettings({ mode: 'demo', facilityId: DEMO_FACILITIES[0].id, role: '' });
  await setLocal('health', null);
  await clearHealthNotifications();
  return { snapshot: await poll('signout') };
}

/* ------------------------------------------------------------------ messages from the panel and options page */

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false;
  handle(msg).then((r) => sendResponse(Object.assign({ ok: true }, r)), (e) => sendResponse({ ok: false, code: e.code || 'error', error: e.message || String(e) }));
  return true;
});

async function handle(msg) {
  switch (msg && msg.type) {
    case 'poll': return { snapshot: await poll('manual') };
    case 'createLead': {
      const s = await getSettings();
      const snap = await getLocal('snapshot', null);
      const care = snap && snap.facility && snap.facilityId === s.facilityId ? snap.facility.care : null;
      const row = await api.createLead(s, msg.lead, care);
      const snapshot = await poll('lead');
      return { row, snapshot };
    }
    case 'createCase': {
      const s = await getSettings();
      const row = await api.createCase(s, msg.case);
      const snapshot = await poll('case');
      return { row, snapshot };
    }
    case 'facilities': return { facilities: await api.listFacilities(await getSettings()) };
    case 'settingsChanged': {
      await schedule();
      return { snapshot: await poll('settings') };
    }

    case 'auth.status': {
      const s = await getSettings();
      return { auth: await api.auth.status(), mode: s.mode, apiBase: s.apiBase, anonKey: s.anonKey, email: s.email, role: s.role, defaultServer: !!DEFAULT_API.url };
    }
    case 'auth.sendCode': {
      const s = await saveSettings(Object.assign(serverPatch(msg), { email: String(msg.email || '').trim() }));
      return api.auth.sendCode(s, msg.email);
    }
    case 'auth.verify': return signIn(msg);
    case 'auth.signOut': return signOut();
    case 'auth.keep': {
      await api.auth.setPersist(!!msg.persist);
      await saveSettings({ keepSignedIn: !!msg.persist });
      return {};
    }

    case 'simulateP1': {
      const s = await getSettings();
      if (s.mode !== 'demo') throw fail('mode', 'Simulation is only available with sample data.');
      const c = await demoSimulateP1(s.facilityId);
      return { case: c, snapshot: await poll('simulate') };
    }
    case 'resetDemo': {
      await resetDemo();
      await setLocal('seen', {});
      return { snapshot: await poll('reset') };
    }
    default: throw new Error('Unknown message');
  }
}

/* Exposed for the automated checks in tools/verify.cjs (not reachable from web pages). */
self.__evenline = { poll, handle, handleMenu, onNotification, setup, DEMO_FACILITIES, saveSettings, getSettings, auth: api.auth };
