import * as ort from './vendor/ort.wasm.min.mjs';
import { createVietnamese, createEuropean, transcribe } from './lib/recognizer.js';
import { readFile, filesIn } from './lib/store.js';

ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = new URL('vendor/', import.meta.url).href;

let ready;
async function start(pack) {
  const files = {};
  for (const name of filesIn(pack)) files[name] = await readFile(pack, name);
  ort.env.wasm.wasmBinary = files['speech.wasm'].buffer;
  return (pack === 'voice-vi' ? createVietnamese : createEuropean)(ort, files, { executionProviders: ['wasm'] });
}

let chain = Promise.resolve();
self.onmessage = ({ data }) => {
  chain = chain.then(async () => {
    try {
      ready ??= start(data.pack);
      const run = await ready;
      const result = data.audio ? await transcribe(run, data.audio, data.rate, data.lang) : null;
      self.postMessage({ id: data.id, result });
    } catch (error) {
      self.postMessage({ id: data.id, error: String(error?.message ?? error), missing: error?.missing });
    }
  });
};
