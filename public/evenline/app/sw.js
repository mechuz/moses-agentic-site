/* Evenline service worker: offline shell. Network-first for HTML, cache-first for static assets. */
const CACHE = 'evenline-v1';
const SHELL = ['/evenline/app/', '/evenline/app/app.css?v=1', '/evenline/app/app.js?v=1', '/evenline/app/data.js?v=1', '/evenline/app/concierge.js?v=1',
  '/evenline/assets/tokens.css?v=1', '/evenline/assets/icon-192.png', '/evenline/assets/icon.svg'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const req = e.request; if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (req.mode === 'navigate') { e.respondWith(fetch(req).catch(() => caches.match('/evenline/app/'))); return; }
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); return res; })));
});
