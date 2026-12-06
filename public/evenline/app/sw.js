/* Evenline service worker: offline shell.
   HTML: network first. Same-origin static assets: stale-while-revalidate, so a deploy reaches users on the next load
   even if a ?v= or CACHE bump is forgotten. Bump CACHE to drop old entries immediately. */
const CACHE = 'evenline-v2';
const SHELL = ['/evenline/app/', '/evenline/app/app.css?v=2', '/evenline/app/app.js?v=2', '/evenline/app/data.js?v=2', '/evenline/app/concierge.js?v=2',
  '/evenline/assets/tokens.css?v=2', '/evenline/assets/icon-192.png', '/evenline/assets/icon.svg'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const req = e.request; if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (req.mode === 'navigate') { e.respondWith(fetch(req).catch(() => caches.match('/evenline/app/'))); return; }
  e.respondWith(caches.open(CACHE).then((cache) => cache.match(req).then((hit) => {
    const net = fetch(req).then((res) => { if (res && res.ok) cache.put(req, res.clone()); return res; }).catch(() => hit);
    if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
    return net;
  })));
});
