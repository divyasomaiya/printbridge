/**
 * PrintBridge by DTC — Safe Service Worker
 * Caches ONLY the minimal static shell.
 * NEVER caches /api/*, authenticated responses, uploaded documents, or credentials.
 */
const CACHE_NAME = 'printbridge-shell-v1';
const STATIC_SHELL = ['/', '/index.html', '/manifest.json', '/icon.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  // Strictly bypass cache for non-GET, API calls, admin portal, or anything with auth headers
  if (
    event.request.method !== 'GET' ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/admin') ||
    event.request.headers.has('Authorization') ||
    event.request.headers.has('X-Agent-Key')
  ) {
    return;
  }

  // Only serve cached shell assets on network failure
  if (STATIC_SHELL.includes(url.pathname)) {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(event.request, copy));
          }
          return res;
        })
        .catch(() => caches.match(event.request))
    );
  }
});
