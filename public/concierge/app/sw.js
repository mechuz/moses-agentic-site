/* Family Concierge service worker: offline shell.
   HTML: network first. Same-origin static assets: stale-while-revalidate, so a deploy reaches users on the next load
   even if a ?v= or CACHE bump is forgotten. Bump CACHE to drop old entries immediately.
   On activate it deletes only this app's own older caches: 'concierge-*' other than CACHE, and every 'evenline-*'
   cache left by the app's old home at /evenline/app/ (other apps on this origin keep theirs). */
const CACHE = 'concierge-v13';
const OWN = /^(concierge|evenline)-/;
const SHELL = ['/concierge/app/', '/concierge/app/app.css?v=13', '/concierge/app/app.js?v=13', '/concierge/app/data.js?v=13', '/concierge/app/concierge.js?v=13',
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
