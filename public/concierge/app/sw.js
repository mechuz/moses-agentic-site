/* Family Concierge service worker: offline shell.
   HTML: network first. Same-origin static assets: stale-while-revalidate, so a deploy reaches users on the next load
   even if a ?v= or CACHE bump is forgotten. Bump CACHE to drop old entries immediately.
   On activate it deletes only this app's own older caches: 'concierge-*' other than CACHE, and every 'evenline-*'
   cache left by the app's old home at /evenline/app/ (other apps on this origin keep theirs).
   Desktop alerts (app.js, opt-in) are shown through this worker; a click focuses the open console and takes it to the
   record (a message the page turns into a hash change), or opens a new window there when none is open. */
const CACHE = 'concierge-v14';
const OWN = /^(concierge|evenline)-/;
const SHELL = ['/concierge/app/', '/concierge/app/app.css?v=14', '/concierge/app/app.js?v=14', '/concierge/app/data.js?v=14', '/concierge/app/concierge.js?v=14',
  '/concierge/assets/tokens.css?v=3', '/concierge/assets/icon-192.png', '/concierge/assets/icon.svg'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && OWN.test(k)).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const req = e.request; if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (req.mode === 'navigate') { e.respondWith(fetch(req).catch(() => caches.match('/concierge/app/'))); return; }
  e.respondWith(caches.open(CACHE).then((cache) => cache.match(req).then((hit) => {
    const net = fetch(req).then((res) => { if (res && res.ok) cache.put(req, res.clone()); return res; }).catch(() => hit);
    if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
    return net;
  })));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const APP = '/concierge/app/';
  let url = new URL(APP + '#/today', location.origin);
  try { const u = new URL((e.notification.data && e.notification.data.url) || '', location.origin); if (u.origin === location.origin && u.pathname.startsWith(APP)) url = u; } catch (err) { /* keep Today */ }
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const mine = list.filter((c) => new URL(c.url).pathname.startsWith(APP));
    const win = mine.find((c) => c.focused) || mine.find((c) => c.visibilityState === 'visible') || mine[0];
    if (!win) return self.clients.openWindow(url.href);
    win.postMessage({ type: 'fc-open', url: url.href });
    return win.focus().catch(() => self.clients.openWindow(url.href));
  }));
});
