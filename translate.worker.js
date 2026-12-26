import { createTranslator } from './lib/translator.js';
import { readFile } from './lib/store.js';

let ready;
async function start() {
  const get = async f => {
    const res = await fetch(new URL('vendor/' + f, import.meta.url));
    if (!res.ok) throw new Error(`Không đọc được ${f}`);
    return res;
  };
  const code = await (await get('bergamot-translator.js')).text();
  const wasm = (await readFile('translate', 'engine.wasm')).buffer;
  // Tệp gốc của Mozilla là script thường, không phải module.
  const load = new Function(`${code}\nreturn loadBergamot;`)();
  return createTranslator(load, wasm, async id => ({
    model: await readFile('translate', id + '.model'),
    lex: await readFile('translate', id + '.lex'),
    vocab: await readFile('translate', id + '.vocab'),
  }));
}

let chain = Promise.resolve();
self.onmessage = ({ data }) => {
  chain = chain.then(async () => {
    try {
      ready ??= start();
      const text = await (await ready)(data.text, data.from, data.to);
      self.postMessage({ id: data.id, result: text });
    } catch (error) {
      self.postMessage({ id: data.id, error: String(error?.message ?? error), missing: error?.missing });
    }
  });
};
