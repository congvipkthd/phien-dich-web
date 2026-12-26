// Máy chủ tĩnh giống GitHub Pages: đặt app trong thư mục con. Có thể làm chậm hoặc làm lỗi tệp mô hình.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const TYPES = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', wasm: 'application/wasm', png: 'image/png', webmanifest: 'application/manifest+json', bin: 'application/octet-stream' };
export function serve(site, port) {
  const state = { bin: 0, breakNext: 0, corruptNext: 0, delay: 0 };
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (!url.pathname.startsWith('/phien-dich-web/')) { res.writeHead(404); return res.end(); }
    let f = path.join(site, url.pathname.slice(15)); if (f.endsWith('/')) f += 'index.html';
    if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    let body = fs.readFileSync(f); const ext = f.split('.').pop();
    if (ext === 'bin') {
      state.bin++;
      if (state.delay) await new Promise(r => setTimeout(r, state.delay));
      if (state.breakNext > 0) { state.breakNext--; res.writeHead(200, { 'content-type': TYPES.bin, 'content-length': body.length }); res.write(body.subarray(0, body.length >> 1)); return setTimeout(() => res.destroy(), 50); }
      if (state.corruptNext > 0) { state.corruptNext--; body = Buffer.from(body); body[100] ^= 255; }
    }
    res.writeHead(200, { 'content-type': TYPES[ext] ?? 'application/octet-stream', 'content-length': body.length, 'cache-control': 'max-age=600' });
    res.end(body);
  });
  return new Promise(r => server.listen(port, '127.0.0.1', () => r({ state, url: `http://127.0.0.1:${port}/phien-dich-web/`, stop: () => new Promise(d => { server.closeAllConnections(); server.close(d); }) })));
}
