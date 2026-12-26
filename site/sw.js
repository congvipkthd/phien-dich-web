// Tệp này do tools/build-sw.mjs tạo ra. Sửa ở tools/sw.template.js.
const VERSION = '4f1b4436';
const FILES = [
 "./",
 "app.js",
 "icons/icon-180.png",
 "icons/icon-192.png",
 "icons/icon-512.png",
 "lib/audio.js",
 "lib/engine.js",
 "lib/history.js",
 "lib/recognizer.js",
 "lib/recorder.js",
 "lib/store.js",
 "lib/translator.js",
 "manifest.webmanifest",
 "models/manifest.js",
 "speech.worker.js",
 "style.css",
 "translate.worker.js",
 "vendor/bergamot-translator.js",
 "vendor/bergamot.wasm",
 "vendor/ort-wasm-simd-threaded.mjs",
 "vendor/ort-wasm-simd-threaded.wasm",
 "vendor/ort.wasm.min.mjs"
];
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
