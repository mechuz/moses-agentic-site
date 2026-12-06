/* Evenline for Chrome: service worker.
   Polls the Line on a chrome.alarms schedule, keeps the toolbar badge current, raises
   notifications for new P1 cases, and owns every write (single writer for demo data). */
import { getSettings, saveSettings, getLocal, setLocal, setPendingCapture } from './lib/store.js';
import * as api from './lib/api.js';
import { resetDemo, demoSimulateP1, demoMarkSeen, DEMO_FACILITIES } from './lib/demo.js';
import { appLink, ROUTES, packFor } from './lib/config.js';
import { grabFromTab } from './lib/grab.js';

const ALARM = 'evenline-poll';
const MENU = { captureSelection: 'ev-capture-selection', capturePage: 'ev-capture-page', logCall: 'ev-log-call' };

/* ------------------------------------------------------------------ lifecycle (listeners registered at top level) */

chrome.runtime.onInstalled.addListener(() => { setup(); });
chrome.runtime.onStartup.addListener(() => { setup(); });

async function setup() {
  try { await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }); } catch (e) { /* older Chrome */ }
  await new Promise((r) => chrome.contextMenus.removeAll(r));
  chrome.contextMenus.create({ id: MENU.captureSelection, title: 'Capture referral with Evenline', contexts: ['selection'] });
  chrome.contextMenus.create({ id: MENU.logCall, title: 'Log a call with this text', contexts: ['selection'] });
  chrome.contextMenus.create({ id: MENU.capturePage, title: 'Capture referral from this page', contexts: ['page', 'frame'] });
  await schedule();
  await poll('setup');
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

/* ------------------------------------------------------------------ polling */

let inflight = null;

function poll(reason) {
  if (inflight) return inflight;
  inflight = (async () => {
    const s = await getSettings();
    let snap = null, error = null;
    try {
      snap = await api.snapshot(s);
    } catch (e) {
      error = { code: e.code || 'error', message: e.message || String(e) };
      const prev = await getLocal('snapshot', null);
      if (prev && prev.facilityId === s.facilityId && prev.mode === s.mode) snap = prev;
    }
    const record = Object.assign({ queue: [], openCases: 0, inquiriesToday: 0, p1Cases: [] }, snap || {}, {
      mode: s.mode, facilityId: s.facilityId, error, reason,
      fetchedAt: error ? (snap && snap.fetchedAt) || 0 : Date.now(),
    });
    await setLocal('snapshot', record);
    await updateBadge(record, s);
    if (!error && snap) await notifyChanges(record, s);
    return record;
  })().finally(() => { inflight = null; });
  return inflight;
}

async function updateBadge(snap, s) {
  const n = (snap.queue || []).length;
  const now = Date.now();
  const hot = (snap.p1Cases || []).length > 0 || (snap.queue || []).some((c) => c.priority === 1 || c.slaDueAt < now);
  const text = !s.notify.badge ? '' : snap.error && !snap.fetchedAt ? '!' : n > 99 ? '99+' : n > 0 ? String(n) : '';
  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color: hot ? '#E5484D' : '#F59E2B' });
  try { await chrome.action.setBadgeTextColor({ color: hot ? '#FFFFFF' : '#0A0E1A' }); } catch (e) { /* Chrome < 110 */ }
  const fac = snap.facility ? snap.facility.name : 'Evenline';
  await chrome.action.setTitle({ title: n ? 'Evenline · ' + n + ' waiting at ' + fac : 'Evenline · ' + fac });
}

/* ------------------------------------------------------------------ notifications */

async function notifyChanges(snap, s) {
  const fid = snap.facilityId;
  const seenAll = await getLocal('seen', {});
  const seen = seenAll[fid] || null;
  const facName = snap.facility ? snap.facility.name : 'your building';
  const pack = packFor(snap.facility && snap.facility.care);
  const deptName = (id) => (pack.departments.find((d) => d.id === id) || { name: id || 'the on-duty team' }).name;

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
        title: 'P1 case · ' + facName,
        message: s.notify.details && c.title ? c.title + ' · ' + deptName(c.department) : 'New emergency case routed to ' + deptName(c.department) + '. Open Evenline to respond.',
        contextMessage: 'Evenline · 15 min SLA',
        buttons: [{ title: 'Open case' }],
      });
    }
  }

  const freshConv = convIds.filter((id) => !seen.conv.includes(id));
  if (s.notify.newConversation && freshConv.length) {
    const first = snap.queue.find((c) => c.id === freshConv[0] || String(c.id) === freshConv[0]);
    await chrome.notifications.create('conv|' + fid + '|' + freshConv[0], {
      type: 'basic', iconUrl: 'icons/icon-128.png', priority: 1,
      title: freshConv.length === 1 ? 'New conversation waiting' : freshConv.length + ' new conversations waiting',
      message: s.notify.details && first ? first.name + ': ' + first.summary : facName + ' · open the Evenline panel to pick it up.',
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

function routeForNotification(id) {
  const [kind, , ref] = String(id).split('|');
  if (kind === 'p1') return ROUTES.case(ref);
  if (kind === 'conv') return ROUTES.conversation(ref);
  return ROUTES.line();
}

async function openApp(route) {
  const s = await getSettings();
  await chrome.tabs.create({ url: appLink(s.appUrl, route || ROUTES.line()) });
}

chrome.notifications.onClicked.addListener((id) => { openApp(routeForNotification(id)); chrome.notifications.clear(id); });
chrome.notifications.onButtonClicked.addListener((id) => { openApp(routeForNotification(id)); chrome.notifications.clear(id); });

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
      const row = await api.createLead(s, msg.lead);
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
    case 'testConnection': return api.testConnection(msg.settings);
    case 'settingsChanged': {
      await schedule();
      return { snapshot: await poll('settings') };
    }
    case 'simulateP1': {
      const s = await getSettings();
      if (s.mode !== 'demo') throw Object.assign(new Error('Simulation is only available in demo mode.'), { code: 'mode' });
      const c = await demoSimulateP1(s.facilityId);
      return { case: c, snapshot: await poll('simulate') };
    }
    case 'resetDemo': {
      await resetDemo();
      await setLocal('seen', {});
      return { snapshot: await poll('reset') };
    }
    case 'openApp': await openApp(msg.route); return {};
    default: throw new Error('Unknown message');
  }
}

/* Exposed for the automated checks in tools/verify.mjs (not reachable from web pages). */
self.__evenline = { poll, handle, handleMenu, DEMO_FACILITIES, saveSettings };
