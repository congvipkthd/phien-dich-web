// Bọc máy dịch Bergamot (cùng máy dịch offline trong Firefox).
const ALIGN = { model: 256, lex: 64, vocab: 64 };
const CONFIG = Object.entries({
  'beam-size': '1', normalize: '1.0', 'word-penalty': '0', 'max-length-break': '128',
  'mini-batch-words': '1024', workspace: '128', 'max-length-factor': '2.0', 'skip-cost': 'true',
  'cpu-threads': '0', quiet: 'true', 'quiet-translation': 'true',
  'gemm-precision': 'int8shiftAlphaAll', alignment: 'soft',
}).map(([k, v]) => `            ${k}: ${v}`).join('\n');

/** Đức và Việt không có mô hình trực tiếp nên đi qua tiếng Anh. */
export function route(from, to) {
  if (from === to) return [];
  return from === 'en' || to === 'en' ? [from + to] : [from + 'en', 'en' + to];
}

export async function createTranslator(loadBergamot, wasmBinary, loadModel) {
  const engine = await new Promise((resolve, reject) => {
    const module = loadBergamot({
      INITIAL_MEMORY: 41943040, print() {}, printErr() {}, wasmBinary,
      onAbort: () => reject(new Error('Bergamot dừng đột ngột')),
      onRuntimeInitialized: () => Promise.resolve().then(() => resolve(module)),
    });
  });
  const service = new engine.BlockingService({ cacheSize: 0 });
  const models = new Map();

  async function getModel(id) {
    if (!models.has(id)) {
      const files = await loadModel(id);
      const mem = {};
      for (const kind of ['model', 'lex', 'vocab']) {
        mem[kind] = new engine.AlignedMemory(files[kind].byteLength, ALIGN[kind]);
        mem[kind].getByteArrayView().set(files[kind]);
      }
      const vocabs = new engine.AlignedMemoryList();
      vocabs.push_back(mem.vocab);
      models.set(id, new engine.TranslationModel(id.slice(0, 2), id.slice(2), `\n${CONFIG}\n            `, mem.model, mem.lex, vocabs, null));
    }
    return models.get(id);
  }

  function run(chain, lines) {
    const messages = new engine.VectorString(), options = new engine.VectorResponseOptions();
    let out;
    try {
      for (const line of lines) {
        messages.push_back(line);
        options.push_back({ qualityScores: false, alignment: false, html: false });
      }
      out = chain.length === 1
        ? service.translate(chain[0], messages, options)
        : service.translateViaPivoting(chain[0], chain[1], messages, options);
      return lines.map((_, i) => out.get(i).getTranslatedText().trim());
    } finally {
      messages.delete(); options.delete(); out?.delete();
    }
  }

  return async (text, from, to) => {
    const chain = [];
    for (const id of route(from, to)) chain.push(await getModel(id));
    const lines = text.normalize('NFC').replace(/\r\n?/g, '\n').split('\n');
    if (!chain.length) return lines.join('\n');
    // Dòng không có chữ (trống, chỉ có số hay ký hiệu) giữ nguyên.
    const jobs = lines.map((l, i) => i).filter(i => /\p{L}/u.test(lines[i]));
    if (jobs.length) run(chain, jobs.map(i => lines[i].trim())).forEach((t, k) => { lines[jobs[k]] = t; });
    return lines.join('\n');
  };
}
