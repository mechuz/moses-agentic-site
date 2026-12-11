/* Retired service worker. The app moved from /evenline/app/ to /concierge/app/. Browsers that still have the old
   worker fetch this file on their next update check; it replaces the old worker at once, deletes every
   'evenline-*' cache, sends any open window of the old app to the same screen at the new address and unregisters
   itself. It has no fetch handler, so nothing is ever answered from a cache: every request goes to the network. */
self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('evenline-')).map((k) => caches.delete(k)));
    try { await self.clients.claim(); } catch (err) { /* already unregistering */ }
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    await Promise.all(wins.map((c) => {
      const u = new URL(c.url);
      if (!u.pathname.startsWith('/evenline/app')) return null;
      return c.navigate('/concierge/app/' + u.hash).catch(() => null);
    }));
    await self.registration.unregister();
  })());
});
