const CACHE_NAME = 'nexbill-retail-os-v11';
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './assets/nexbill-logo.jpg',
  './assets/hero-retail-bg.jpg',
  './assets/retail-counter-showcase.jpg',
  './assets/login-vault-bg.jpg',
  './assets/workspace-ambient-bg.jpg',
  './assets/inventory-aisle-bg.jpg',
  './assets/payments-executive-bg.jpg',
  './assets/nexbill-app-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).catch(() => {}),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))),
    ),
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const host = self.location.hostname || '';
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.endsWith('.local') ||
    host.startsWith('192.168.') ||
    host.startsWith('10.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  ) {
    return;
  }
  if (event.request.method !== 'GET') return;
  const reqUrl = new URL(event.request.url);
  if (reqUrl.origin !== self.location.origin) return;

  const isNavigate = event.request.mode === 'navigate';
  event.respondWith(
    fetch(event.request, isNavigate ? { cache: 'no-store' } : undefined)
      .then((res) => {
        if (res && res.status === 200) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return res;
      })
      .catch(() => caches.match(event.request).then((cached) => cached || caches.match('./index.html'))),
  );
});
