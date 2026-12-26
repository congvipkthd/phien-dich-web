// Tệp này do tools/build-sw.mjs tạo ra. Sửa ở tools/sw.template.js.
//
// Bước install cố ý không làm gì: Safari kẹt mãi nếu app bị đóng giữa lúc install đang chạy.
// Trang gửi tin "prepare" để lưu các tệp của app; việc này lặp lại được nếu bị ngắt.
const VERSION = 'f953e37f';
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
 "vendor/ort-wasm-simd-threaded.mjs",
 "vendor/ort.wasm.min.mjs"
];
const PREFIX = 'phien-dich-app-', CACHE = PREFIX + VERSION, DONE = '/xong';

const isReady = async name => !!(await (await caches.open(name)).match(DONE));
const shells = async () => (await caches.keys()).filter(n => n.startsWith(PREFIX));

/** Bộ tệp để phục vụ: bản này nếu đã lưu đủ, nếu chưa thì bản cũ. */
async function pick() {
  const names = await shells();
  if (names.includes(CACHE) && await isReady(CACHE)) return CACHE;
  for (const name of names.reverse()) if (name !== CACHE && await isReady(name)) return name;
  return null;
}
async function cleanUp() {
  if (!(await shells()).includes(CACHE) || !(await isReady(CACHE))) return;
  for (const name of await shells()) if (name !== CACHE) await caches.delete(name);
}
async function prepare() {
  const cache = await caches.open(CACHE);
  if (await cache.match(DONE)) return;
  await cache.addAll(FILES.map(url => new Request(url, { cache: 'reload' })));
  await cache.put(DONE, new Response('1'));
}

self.addEventListener('activate', event => event.waitUntil(cleanUp().then(() => self.clients.claim())));

self.addEventListener('message', event => {
  const [port] = event.ports;
  if (event.data === 'update') event.waitUntil(self.skipWaiting());
  if (event.data === 'prepare') {
    event.waitUntil(prepare()
      .then(() => (self.registration.active?.scriptURL && !self.registration.waiting ? cleanUp() : undefined))
      .then(() => port.postMessage(VERSION), error => port.postMessage({ error: String(error) })));
  }
});

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url), scope = new URL(self.registration.scope);
  if (event.request.method !== 'GET' || !url.href.startsWith(scope.href)) return;
  // Mô hình do app tự tải và kiểm tra (lib/store.js), không đi qua đây.
  if (url.pathname.endsWith('.bin')) return;
  event.respondWith((async () => {
    const name = await pick();
    const hit = name && await (await caches.open(name)).match(event.request.mode === 'navigate' ? scope.href : url.href, { ignoreSearch: true });
    return hit || fetch(event.request);
  })());
});
