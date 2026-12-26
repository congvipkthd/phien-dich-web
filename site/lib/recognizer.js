import { kaldiFbank, nemoFbank, splitAudio, resample, loudness, RATE } from './audio.js';

export const SILENCE = 0.0002;
const parseTokens = text => {
  const list = [];
  for (const line of text.split('\n')) {
    const cut = line.lastIndexOf(' ');
    if (cut > 0) list[+line.slice(cut + 1)] = line.slice(0, cut);
  }
  return list;
};
const join = (ids, tokens) => ids.map(i => tokens[i]).join('').replaceAll('▁', ' ').replace(/\s+/g, ' ').trim();
const decodeText = bytes => new TextDecoder().decode(bytes);

/** Tiếng Việt: Zipformer transducer, giải mã tham lam. */
export async function createVietnamese(ort, files, options) {
  const tokens = parseTokens(decodeText(files['vi-tokens.txt']));
  const encoder = await ort.InferenceSession.create(files['vi-encoder.onnx'], options);
  const decoder = await ort.InferenceSession.create(files['vi-decoder.onnx'], options);
  const joiner = await ort.InferenceSession.create(files['vi-joiner.onnx'], options);
  const predict = async (a, b) => (await decoder.run({
    y: new ort.Tensor('int64', BigInt64Array.of(BigInt(a), BigInt(b)), [1, 2]),
  })).decoder_out;
  return async samples => {
    const { data, frames } = kaldiFbank(samples);
    const out = await encoder.run({
      x: new ort.Tensor('float32', data, [1, frames, 80]),
      x_lens: new ort.Tensor('int64', BigInt64Array.of(BigInt(frames)), [1]),
    });
    const [, T, D] = out.encoder_out.dims;
    const enc = out.encoder_out.data;
    const ids = [];
    let context = await predict(-1, 0);
    for (let t = 0; t < T; t++) {
      const { logit } = await joiner.run({
        encoder_out: new ort.Tensor('float32', enc.slice(t * D, (t + 1) * D), [1, D]),
        decoder_out: context,
      });
      const p = logit.data;
      let best = 0;
      for (let i = 1; i < p.length; i++) if (p[i] > p[best]) best = i;
      if (best !== 0 && best !== 2) {
        ids.push(best);
        context = await predict(ids.length > 1 ? ids[ids.length - 2] : 0, best);
      }
    }
    return join(ids, tokens).toLocaleLowerCase('vi').normalize('NFC');
  };
}

/** Tiếng Anh và tiếng Đức: FastConformer CTC. Mỗi ngôn ngữ có 256 ký hiệu riêng. */
export async function createEuropean(ort, files, options) {
  const tokens = parseTokens(decodeText(files['ende-tokens.txt']));
  const session = await ort.InferenceSession.create(files['ende-model.onnx'], options);
  return async (samples, lang) => {
    const { data, frames } = nemoFbank(samples);
    const { logprobs } = await session.run({
      audio_signal: new ort.Tensor('float32', data, [1, 80, frames]),
      length: new ort.Tensor('int64', BigInt64Array.of(BigInt(frames)), [1]),
    });
    const [, T, V] = logprobs.dims;
    const p = logprobs.data, blank = V - 1;
    const from = lang === 'de' ? 256 : 0;
    const ids = [];
    let last = blank;
    for (let t = 0; t < T; t++) {
      let best = blank;
      for (let i = from; i < from + 256; i++) if (p[t * V + i] > p[t * V + best]) best = i;
      if (best !== last && best !== blank && best !== from) ids.push(best);
      last = best;
    }
    return join(ids, tokens);
  };
}

/** Nhận giọng nói cho một bản ghi bất kỳ độ dài, bất kỳ tần số mẫu. */
export async function transcribe(run, audio, rate, lang) {
  const samples = resample(audio, rate);
  if (samples.length < RATE * 0.3 || loudness(samples) < SILENCE) return '';
  const texts = [];
  for (const part of splitAudio(samples)) {
    if (part.length < RATE * 0.1) continue;
    const text = await run(part, lang);
    if (text) texts.push(text);
  }
  const text = texts.join(' ').trim();
  // Tiếng ồn đều đều đôi khi bị nghe thành một tiếng "ừ" đơn lẻ.
  if (!/[\p{L}\p{N}]/u.test(text) || /^(ừ|ờ|à|ừm|ờm)$/i.test(text)) return '';
  return text[0].toLocaleUpperCase(lang) + text.slice(1);
}
