/* BizziLaw: keeps the app's own files on the device so it opens fast, like an installed app.
   It never stores the firm's records; those always come fresh from the database. */
const V = 'bizzilaw-v6', FILES = ['./', 'index.html', 'app.css?v=6', 'config.js?v=6', 'sample.js?v=6', 'data.js?v=6', 'app.js?v=6', 'icon.svg', 'icon-192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(V).then(x => x.put(e.request, c)); return r; }).catch(() => caches.match(e.request)));
});
