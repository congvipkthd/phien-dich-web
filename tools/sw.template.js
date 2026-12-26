// Tệp này do tools/build-sw.mjs tạo ra. Sửa ở tools/sw.template.js.
const VERSION = '__VERSION__';
const FILES = __FILES__;
const PREFIX = 'phien-dich-app-', CACHE = PREFIX + VERSION;

self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  await cache.addAll(FILES.map(url => new Request(url, { cache: 'reload' })));
})()));

self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith(PREFIX) && name !== CACHE) await caches.delete(name);
  await self.clients.claim();
})()));

self.addEventListener('message', event => { if (event.data === 'update') self.skipWaiting(); });

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url), scope = new URL(self.registration.scope);
  if (event.request.method !== 'GET' || !url.href.startsWith(scope.href)) return;
  // Mô hình do app tự tải và kiểm tra (lib/store.js), không đi qua đây.
  if (url.pathname.endsWith('.bin')) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(event.request.mode === 'navigate' ? scope.href : url.href, { ignoreSearch: true });
    return hit ?? fetch(event.request);
  })());
});
