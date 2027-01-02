const CACHE_NAME = 'anyone-play-v4';
const SHELL_ASSETS = ['/', '/styles.css?v=4', '/manifest.json', '/icon.svg', '/js/studio3d.js?v=4', '/js/app.js?v=4', '/js/games.js'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  if (event.request.url.includes('/api/') || event.request.url.includes('/socket.io/')) return;
  event.respondWith(
    fetch(event.request).catch(() => caches.match(event.request))
  );
});
