const CACHE = 'faa-offline-v1';
const SCOPE = '/offline/';
const SHELL = [
  '/offline/',
  '/offline/index.html',
  '/offline/app.js',
  '/offline/manifest.webmanifest',
  '/offline/icon-192.png',
  '/offline/icon-512.png',
  '/offline/questions.json',
];
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting())
  );
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter(k => k.startsWith('faa-offline-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith(SCOPE)) return;
  if (url.pathname.startsWith('/offline/api/')) return;
  if (req.mode === 'navigate') {
    event.respondWith(
      caches.match('/offline/index.html').then((cached) => cached || fetch(req).catch(() => cached))
    );
    return;
  }
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(req);
      if (cached) return cached;
      try {
        const res = await fetch(req);
        if (res && res.ok) cache.put(req, res.clone());
        return res;
      } catch {
        return cached || Response.error();
      }
    })
  );
});
