"use strict";

const CONTROL_CACHE = "sequenced-fungi-offline-control-v1";
const CURRENT = new URL("__offline__/current", self.registration.scope).href;

self.addEventListener("install", event => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin ||
      !url.href.startsWith(self.registration.scope) ||
      request.headers.has("X-Offline-Update")) return;

  event.respondWith((async () => {
    let response;
    try {
      response = await fetch(request);
      if (response.ok || (response.status !== 404 && response.status < 500)) return response;
    } catch (error) {
      if (!("caches" in self)) throw error;
    }

    if ((await caches.keys()).includes(CONTROL_CACHE)) {
      const control = await caches.open(CONTROL_CACHE);
      const current = await control.match(CURRENT);
      if (current) {
        const { cacheName } = await current.json();
        if ((await caches.keys()).includes(cacheName)) {
          const cache = await caches.open(cacheName);
          let cached = await cache.match(request, { ignoreSearch: true });
          if (!cached && request.mode === "navigate" && url.pathname === new URL(self.registration.scope).pathname) {
            cached = await cache.match(new URL("index.html", self.registration.scope));
          }
          if (cached) return cached;
        }
      }
    }
    return response || new Response("This page or data has not been saved for offline use.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" }
    });
  })());
});
