// Tải, kiểm tra và đọc dữ liệu ngôn ngữ. Dữ liệu nằm trong Cache Storage của app.
import manifest from '../models/manifest.js';

const CACHE = 'phien-dich-models';
const base = new URL('../', import.meta.url);
const key = part => new URL(part.url, base).href;
const partsOf = pack => Object.values(manifest[pack]).flatMap(f => f.parts);

export const packs = Object.keys(manifest);
export const sizeOf = pack => partsOf(pack).reduce((n, p) => n + p.size, 0);

async function savedKeys() {
  if (!(await caches.has(CACHE))) return new Set();
  const cache = await caches.open(CACHE);
  return new Set((await cache.keys()).map(r => r.url));
}

/** Số byte đã tải của từng gói. */
export async function progress() {
  const saved = await savedKeys();
  return Object.fromEntries(packs.map(pack => [pack,
    partsOf(pack).reduce((n, p) => n + (saved.has(key(p)) ? p.size : 0), 0)]));
}

const hex = buf => Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');

async function fetchPart(part, onBytes, signal) {
  // Mất dữ liệu quá 30 giây thì coi như đứt mạng để thử lại.
  const stop = new AbortController();
  const abort = () => stop.abort();
  signal.addEventListener('abort', abort);
  let timer = setTimeout(abort, 30000);
  let got = 0;
  try {
    const res = await fetch(key(part), { signal: stop.signal, cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = new Uint8Array(part.size);
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (got + value.length > part.size) throw new Error('Tệp tải về sai kích thước');
      data.set(value, got);
      got += value.length;
      onBytes(value.length);
      clearTimeout(timer);
      timer = setTimeout(abort, 30000);
    }
    if (got !== part.size || hex(await crypto.subtle.digest('SHA-256', data)) !== part.sha256) {
      throw new Error('Tệp tải về bị hỏng');
    }
    return data;
  } catch (error) {
    onBytes(-got);
    throw error;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}

/** Tải các gói còn thiếu. Dừng giữa chừng thì lần sau tải tiếp từ phần đã xong. */
export async function download(wanted, onProgress, signal) {
  const cache = await caches.open(CACHE);
  const saved = await savedKeys();
  const done = await progress();
  onProgress(done);
  // Một phần có thể thuộc nhiều gói (máy nhận giọng nói) nhưng chỉ tải một lần.
  const queue = [];
  for (const part of new Map(wanted.flatMap(partsOf).map(p => [key(p), p])).values()) {
    if (!saved.has(key(part))) queue.push({ part, owners: packs.filter(k => partsOf(k).some(p => p.url === part.url)) });
  }
  let failure;
  async function work() {
    while (queue.length && !failure && !signal.aborted) {
      const { part, owners } = queue.shift();
      for (let attempt = 0; ; attempt++) {
        try {
          const data = await fetchPart(part, n => { for (const k of owners) done[k] += n; onProgress(done); }, signal);
          try {
            await cache.put(key(part), new Response(data, { headers: { 'content-type': 'application/octet-stream' } }));
          } catch (error) {
            error.storage = true;
            throw error;
          }
          break;
        } catch (error) {
          if (signal.aborted) return;
          if (attempt >= 3 || error.storage) { failure ??= error; return; }
          await new Promise(r => setTimeout(r, 1000 * 2 ** attempt));
        }
      }
    }
  }
  await Promise.all([work(), work(), work()]);
  if (failure) throw failure;
}

export const removeAll = () => caches.delete(CACHE);

/** Bỏ các phần thuộc mô hình cũ, sau khi app cập nhật. */
export async function prune() {
  const wanted = new Set(packs.flatMap(p => partsOf(p).map(key)));
  const cache = await caches.open(CACHE);
  for (const request of await cache.keys()) if (!wanted.has(request.url)) await cache.delete(request);
}

/** Đọc một tệp mô hình đã tải thành Uint8Array. */
export async function readFile(pack, name) {
  const file = manifest[pack][name];
  const cache = await caches.open(CACHE);
  const out = new Uint8Array(file.size);
  let at = 0;
  for (const part of file.parts) {
    const hit = await cache.match(key(part));
    if (!hit) throw Object.assign(new Error('Thiếu dữ liệu ngôn ngữ'), { missing: pack });
    const reader = hit.body.pipeThrough(new DecompressionStream('gzip')).getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      out.set(value, at);
      at += value.length;
    }
  }
  if (at !== file.size) throw Object.assign(new Error('Dữ liệu ngôn ngữ bị hỏng'), { missing: pack });
  return out;
}
export const filesIn = pack => Object.keys(manifest[pack]);
