import fs from 'node:fs'; import vm from 'node:vm';
import { createTranslator } from '../site/lib/translator.js';
const dl = process.argv[2] ?? '/tmp/dl';
const src = fs.readFileSync(new URL('../site/vendor/bergamot-translator.js', import.meta.url), 'utf8');
globalThis.self = globalThis; globalThis.importScripts = () => {}; globalThis.location = { href: '' };
const proc = globalThis.process; const load = vm.runInThisContext(`(function(process){${src};return loadBergamot})`)(undefined);
const read = f => new Uint8Array(fs.readFileSync(f));
const t = await createTranslator(load, read(new URL('../tools/vendor/bergamot.wasm', import.meta.url)).buffer, async id => ({ model: read(`${dl}/mt/model.${id}.intgemm.alphas.bin`), lex: read(`${dl}/mt/lex.50.50.${id}.s2t.bin`), vocab: read(`${dl}/mt/vocab.${id}.spm`) }));
const S = {
  vi: ['Xin chào, bạn có khỏe không?', 'Tôi muốn đặt bàn cho bốn người lúc bảy giờ tối.', 'Nhà vệ sinh ở đâu?', 'Tôi bị đau bụng từ hôm qua và cần gặp bác sĩ', 'cái này giá bao nhiêu tiền', 'Cảm ơn', 'Tôi bị dị ứng với đậu phộng.', 'Dòng một.\n\n123\nDòng hai 😀'],
  en: ['Hello, how are you?', 'Where is the nearest train station?', 'I have an appointment at the immigration office tomorrow at nine.', 'Thank you', 'Can you help me, please? I lost my passport.'],
  de: ['Guten Tag, wie geht es Ihnen?', 'Wo ist der nächste Bahnhof?', 'Ich habe morgen um neun einen Termin beim Ausländeramt.', 'Danke', 'Ich hätte gern einen Kaffee und die Rechnung, bitte.'],
};
for (const from in S) for (const to in S) if (from !== to) for (const s of S[from]) {
  const a = performance.now(); const r = await t(s, from, to);
  if (!r.trim()) { console.log('LỖI: bản dịch trống', s); proc.exitCode = 1; }
  console.log(`${from}>${to} ${Math.round(performance.now() - a)}ms`, JSON.stringify(s), '=>', JSON.stringify(r));
}
console.log('RSS', Math.round(proc.memoryUsage().rss / 1e6));
