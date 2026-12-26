// Đo độ chính xác nhận giọng nói trên bộ FLEURS. node tests/asr.mjs <vi|en|de> <số câu> <thư mục dl>
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
import { createVietnamese, createEuropean, transcribe } from '../site/lib/recognizer.js';
const [lang, count = '30', dl = '/tmp/dl', ortDir = '/tmp/web/node_modules/onnxruntime-web'] = process.argv.slice(2);
const ort = createRequire(import.meta.url)(ortDir + '/dist/ort.node.min.js');
ort.env.wasm.numThreads = 1;
const read = f => new Uint8Array(fs.readFileSync(f));
const S = 'sherpa-onnx-nemo-fast-conformer-ctc-en-de-es-fr-14288-int8';
const t0 = performance.now();
const run = lang === 'vi'
  ? await createVietnamese(ort, { 'vi-tokens.txt': read(dl + '/vi70/tokens.txt'), 'vi-encoder.onnx': read(dl + '/vi70/encoder-epoch-12-avg-8.int8.onnx'), 'vi-decoder.onnx': read(dl + '/vi70/decoder-epoch-12-avg-8.onnx'), 'vi-joiner.onnx': read(dl + '/vi70/joiner-epoch-12-avg-8.int8.onnx') })
  : await createEuropean(ort, { 'ende-tokens.txt': read(`${dl}/${S}/${S}/tokens.txt`), 'ende-model.onnx': read(process.env.ENDE ?? `${dl}/${S}/${S}/model.int8.onnx`) });
console.log(lang, 'load', Math.round(performance.now() - t0), 'ms');
function wav(f) {
  const b = fs.readFileSync(f); let p = 12, rate, fmt, bits;
  while (p < b.length) {
    const id = b.toString('latin1', p, p + 4), n = b.readUInt32LE(p + 4);
    if (id === 'fmt ') { fmt = b.readUInt16LE(p + 8); rate = b.readUInt32LE(p + 12); bits = b.readUInt16LE(p + 22); }
    if (id === 'data') {
      const d = b.subarray(p + 8, Math.min(b.length, p + 8 + n)), w = bits / 8;
      return { rate, x: Float32Array.from({ length: Math.floor(d.length / w) }, (_, i) => fmt === 3 ? d.readFloatLE(i * w) : d.readInt16LE(i * 2) / 32768) };
    }
    p += 8 + n + (n & 1);
  }
}
const norm = s => s.toLowerCase().normalize('NFC').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
function dist(a, b) {
  let r = b.map((_, i) => i + 1); r.unshift(0);
  a.forEach((x, i) => { const q = [i + 1]; b.forEach((y, j) => q.push(Math.min(q[j] + 1, r[j + 1] + 1, r[j] + (x !== y)))); r = q; });
  return r[b.length];
}
const dir = `${dl}/fleurs/${{ vi: 'vi_vn', en: 'en_us', de: 'de_de' }[lang]}`;
const refs = new Map(fs.readFileSync(dir + '/test.tsv', 'utf8').split('\n').map(l => l.split('\t')).map(c => [c[1], c[3]]));
const files = fs.readdirSync(dir + '/test').filter(f => refs.has(f)).sort().slice(0, +count + 1).slice(0, +count);
let err = 0, words = 0, secs = 0, ms = 0;
for (const [i, f] of files.entries()) {
  const { x, rate } = wav(path.join(dir, 'test', f));
  const t = performance.now(); const hyp = await transcribe(run, x, rate, lang); ms += performance.now() - t;
  const a = norm(refs.get(f)), b = norm(hyp);
  err += dist(a, b); words += a.length; secs += x.length / rate;
  if (i < 4) console.log('REF', refs.get(f), '\nHYP', hyp);
}
console.log(lang, 'WER', (100 * err / words).toFixed(1) + '%', files.length, 'files', secs.toFixed(0), 's audio, RTF', (ms / 1000 / secs).toFixed(3), 'RSS', Math.round(process.memoryUsage().rss / 1e6), 'MB');
// Im lặng và tiếng ồn nền không được sinh ra chữ; tần số mẫu của micro iPhone phải cho cùng kết quả.
const noise = a => Float32Array.from({ length: 48000 * 4 }, () => (Math.random() - 0.5) * a);
for (const a of [0, 0.0005, 0.003, 0.02]) console.log(lang, 'ồn', a, JSON.stringify(await transcribe(run, noise(a), 48000, lang)));
console.log(lang, 'rất ngắn', JSON.stringify(await transcribe(run, new Float32Array(100), 48000, lang)));
const { x, rate } = wav(path.join(dir, 'test', files[0]));
for (const r of [48000, 44100]) {
  const up = Float32Array.from({ length: Math.floor(x.length * r / rate) - 3 }, (_, i) => { const p = i * rate / r, k = p | 0; return x[k] + (x[Math.min(k + 1, x.length - 1)] - x[k]) * (p - k); });
  console.log(lang, r, await transcribe(run, up, r, lang));
}
const long = new Float32Array(16000 * 60); let at = 0;
for (const f of files) { const w = wav(path.join(dir, 'test', f)).x; if (at + w.length > long.length) break; long.set(w, at); at += w.length; }
const t1 = performance.now(); console.log(lang, 'dài', Math.round(at / 16000), 's:', await transcribe(run, long.subarray(0, at), 16000, lang), Math.round(performance.now() - t1), 'ms');
