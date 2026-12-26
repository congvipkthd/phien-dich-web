// Xử lý âm thanh thuần JS: đổi tần số mẫu, tính đặc trưng mel, chia đoạn dài.
// Không phụ thuộc trình duyệt nên chạy được cả trong Node để kiểm thử.

export const RATE = 16000;
const WIN = 400, HOP = 160, NFFT = 512, BINS = 80;

/** Đổi tần số mẫu về 16 kHz bằng bộ lọc sinc có cửa sổ (chống chồng phổ). */
export function resample(input, fromRate) {
  if (fromRate === RATE) return input;
  const ratio = RATE / fromRate;
  const cutoff = Math.min(1, ratio) * 0.95;
  const half = Math.ceil(16 / cutoff);
  const steps = 512;
  const table = new Float32Array(half * steps + 2);
  for (let i = 0; i < table.length; i++) {
    const x = i / steps;
    if (x >= half) break;
    const s = x === 0 ? 1 : Math.sin(Math.PI * x * cutoff) / (Math.PI * x * cutoff);
    table[i] = cutoff * s * (0.5 + 0.5 * Math.cos((Math.PI * x) / half));
  }
  const out = new Float32Array(Math.floor(input.length * ratio));
  for (let n = 0; n < out.length; n++) {
    const center = n / ratio;
    const from = Math.max(0, Math.ceil(center - half));
    const to = Math.min(input.length - 1, Math.floor(center + half));
    let sum = 0;
    for (let k = from; k <= to; k++) {
      const pos = Math.abs(center - k) * steps;
      const i = pos | 0;
      sum += input[k] * (table[i] + (table[i + 1] - table[i]) * (pos - i));
    }
    out[n] = sum;
  }
  return out;
}

const cos = new Float64Array(NFFT / 2), sin = new Float64Array(NFFT / 2);
for (let i = 0; i < NFFT / 2; i++) {
  cos[i] = Math.cos((2 * Math.PI * i) / NFFT);
  sin[i] = -Math.sin((2 * Math.PI * i) / NFFT);
}
const reversed = new Uint16Array(NFFT);
for (let i = 0; i < NFFT; i++) {
  let r = 0;
  for (let b = 0; b < 9; b++) if (i & (1 << b)) r |= 1 << (8 - b);
  reversed[i] = r;
}

function fft(re, im) {
  for (let i = 0; i < NFFT; i++) {
    const j = reversed[i];
    if (j > i) { const t = re[i]; re[i] = re[j]; re[j] = t; }
  }
  for (let size = 2; size <= NFFT; size <<= 1) {
    const half = size >> 1, step = NFFT / size;
    for (let i = 0; i < NFFT; i += size) {
      for (let j = 0, k = 0; j < half; j++, k += step) {
        const a = i + j, b = a + half;
        const tr = re[b] * cos[k] - im[b] * sin[k];
        const ti = re[b] * sin[k] + im[b] * cos[k];
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
      }
    }
  }
}

function bank(weightOf) {
  const filters = [];
  for (let m = 0; m < BINS; m++) {
    let start = -1; const w = [];
    for (let k = 0; k <= NFFT / 2; k++) {
      const v = weightOf(m, (k * RATE) / NFFT);
      if (v > 0) { if (start < 0) start = k; w.push(v); }
      else if (start >= 0) break;
    }
    filters.push({ start: Math.max(0, start), w });
  }
  return filters;
}

// Bộ lọc mel kiểu Kaldi (mô hình tiếng Việt).
const kaldiMel = f => 1127 * Math.log(1 + f / 700);
const kaldiLow = kaldiMel(20);
const kaldiStep = (kaldiMel(RATE / 2 - 400) - kaldiLow) / (BINS + 1);
const KALDI = bank((m, f) => {
  const x = (kaldiMel(f) - kaldiLow) / kaldiStep - m;
  return x <= 0 || x >= 2 ? 0 : x <= 1 ? x : 2 - x;
});

// Bộ lọc mel kiểu Slaney (mô hình NeMo tiếng Anh và tiếng Đức).
const slaneyHz = m => m < 15 ? (m * 200) / 3 : 1000 * Math.exp(((m - 15) * Math.log(6.4)) / 27);
const slaneyMax = 15 + (27 * Math.log(RATE / 2 / 1000)) / Math.log(6.4);
const edges = Array.from({ length: BINS + 2 }, (_, i) => slaneyHz((slaneyMax * i) / (BINS + 1)));
const SLANEY = bank((m, f) => {
  const [l, c, r] = [edges[m], edges[m + 1], edges[m + 2]];
  return Math.max(0, Math.min((f - l) / (c - l), (r - f) / (r - c))) * (2 / (r - l));
});

const POVEY = Float64Array.from({ length: WIN }, (_, i) =>
  (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WIN - 1))) ** 0.85);
const HANN = Float64Array.from({ length: WIN }, (_, i) =>
  0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WIN - 1)));

function applyBank(filters, re, im, floor, add, put) {
  for (let m = 0; m < BINS; m++) {
    const { start, w } = filters[m];
    let e = 0;
    for (let k = 0; k < w.length; k++) {
      const i = start + k;
      e += w[k] * (re[i] * re[i] + im[i] * im[i]);
    }
    put(m, Math.log(Math.max(floor, e) + add));
  }
}

/** Đặc trưng cho Zipformer. Trả về [khung × 80]. */
export function kaldiFbank(x) {
  const n = x.length;
  const frames = Math.floor((n + HOP / 2) / HOP);
  const data = new Float32Array(frames * BINS);
  const re = new Float64Array(NFFT), im = new Float64Array(NFFT);
  for (let t = 0; t < frames; t++) {
    re.fill(0); im.fill(0);
    const start = t * HOP + HOP / 2 - WIN / 2;
    let mean = 0;
    for (let i = 0; i < WIN; i++) {
      let k = start + i;
      while (k < 0 || k >= n) k = k < 0 ? -k - 1 : 2 * n - 1 - k;
      re[i] = x[k]; mean += x[k];
    }
    mean /= WIN;
    for (let i = 0; i < WIN; i++) re[i] -= mean;
    for (let i = WIN - 1; i > 0; i--) re[i] -= 0.97 * re[i - 1];
    re[0] -= 0.97 * re[0];
    for (let i = 0; i < WIN; i++) re[i] *= POVEY[i];
    fft(re, im);
    applyBank(KALDI, re, im, 1.1920929e-7, 0, (m, v) => { data[t * BINS + m] = v; });
  }
  return { data, frames };
}

/** Đặc trưng cho NeMo FastConformer. Trả về [80 × khung], chuẩn hoá theo từng dải. */
export function nemoFbank(x) {
  const n = x.length;
  const frames = Math.floor(n / HOP) + 1;
  const data = new Float32Array(frames * BINS);
  const re = new Float64Array(NFFT), im = new Float64Array(NFFT);
  for (let t = 0; t < frames; t++) {
    re.fill(0); im.fill(0);
    const start = t * HOP - WIN / 2;
    for (let i = 0; i < WIN; i++) {
      const k = start + i;
      if (k < 0 || k >= n) continue;
      re[i] = (x[k] - (k > 0 ? 0.97 * x[k - 1] : 0)) * HANN[i];
    }
    fft(re, im);
    applyBank(SLANEY, re, im, 0, 2 ** -24, (m, v) => { data[m * frames + t] = v; });
  }
  for (let m = 0; m < BINS; m++) {
    const row = data.subarray(m * frames, (m + 1) * frames);
    let mean = 0, sq = 0;
    for (const v of row) mean += v;
    mean /= frames;
    for (const v of row) sq += (v - mean) ** 2;
    const std = Math.sqrt(sq / Math.max(1, frames - 1)) + 1e-5;
    for (let t = 0; t < frames; t++) row[t] = (row[t] - mean) / std;
  }
  return { data, frames };
}

/** Chia âm thanh dài thành các đoạn tối đa 20 giây, cắt ở chỗ yên nhất. */
export function splitAudio(x, max = 20 * RATE, min = 10 * RATE) {
  const parts = [];
  let from = 0;
  while (x.length - from > max) {
    const w = RATE * 0.2;
    let best = from + max, low = Infinity;
    for (let i = from + min; i + w <= from + max; i += w / 4) {
      let e = 0;
      for (let k = i; k < i + w; k++) e += x[k] * x[k];
      if (e < low) { low = e; best = i + w / 2; }
    }
    parts.push(x.subarray(from, best));
    from = best;
  }
  parts.push(x.subarray(from));
  return parts;
}

/** Mức to lớn nhất tính theo khung 100 ms, để nhận ra bản ghi im lặng. */
export function loudness(x) {
  let top = 0;
  for (let i = 0; i < x.length; i += 1600) {
    const end = Math.min(x.length, i + 1600);
    let e = 0;
    for (let k = i; k < end; k++) e += x[k] * x[k];
    top = Math.max(top, Math.sqrt(e / (end - i)));
  }
  return top;
}
