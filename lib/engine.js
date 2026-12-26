// Gọi các worker từ giao diện. Worker hỏng thì bỏ đi và mở lại ở lần gọi sau.
class Remote {
  constructor(url) { this.url = url; this.calls = new Map(); this.next = 1; }
  call(message, transfer = []) {
    if (!this.worker) {
      this.worker = new Worker(this.url, { type: 'module' });
      this.worker.onmessage = ({ data }) => {
        const call = this.calls.get(data.id);
        this.calls.delete(data.id);
        if (!data.error) return call?.resolve(data.result);
        call?.reject(Object.assign(new Error(data.error), { missing: data.missing }));
        this.close();
      };
      this.worker.onerror = e => { e.preventDefault?.(); this.close(new Error(e.message || 'Bộ xử lý bị dừng')); };
    }
    return new Promise((resolve, reject) => {
      const id = this.next++;
      this.calls.set(id, { resolve, reject });
      this.worker.postMessage({ ...message, id }, transfer);
    });
  }
  close(error = new Error('Bộ xử lý đã khởi động lại')) {
    this.worker?.terminate();
    this.worker = null;
    for (const call of this.calls.values()) call.reject(error);
    this.calls.clear();
  }
}

const translator = new Remote(new URL('../translate.worker.js', import.meta.url));
const speech = new Remote(new URL('../speech.worker.js', import.meta.url));
let loaded;

export const translate = (text, from, to) => translator.call({ text, from, to });

const packOf = lang => (lang === 'vi' ? 'voice-vi' : 'voice-ende');
// Chỉ giữ một mô hình giọng nói trong bộ nhớ để iPhone không đóng app.
function choose(lang) {
  const pack = packOf(lang);
  if (loaded && loaded !== pack) speech.close();
  loaded = pack;
  return pack;
}
/** Nạp sẵn trong lúc người dùng đang nói. */
export const prepareSpeech = lang => speech.call({ pack: choose(lang) });
export const recognize = (audio, rate, lang) =>
  speech.call({ pack: choose(lang), audio, rate, lang }, [audio.buffer]);
export function closeAll() { translator.close(); speech.close(); loaded = null; }
export { packOf };
