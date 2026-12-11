/* AbraKadabra app service worker: always fetch fresh from the network (data and page change often).
   It exists so Chrome can install AbraKadabra as an app; nothing is cached. */
self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener("fetch", function (e) { e.respondWith(fetch(e.request)); });
