// Ghi âm từ micro ở tần số gốc của máy.
const WORKLET = `registerProcessor('tap', class extends AudioWorkletProcessor {
  process(inputs) { const c = inputs[0][0]; if (c) this.port.postMessage(c.slice()); return true; }
});`;

function session(type) {
  // iOS: trả loa ngoài về bình thường sau khi dùng micro.
  try { if (navigator.audioSession) navigator.audioSession.type = type; } catch { /* không hỗ trợ */ }
}

const wait = ms => new Promise(r => setTimeout(r, ms));
const within = (ms, job) => Promise.race([job, wait(ms).then(() => { throw new Error('Micro không khởi động'); })]);

export async function record({ onLevel, onEnd, maxSeconds = 60 }) {
  if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('no mic'), { name: 'NotSupportedError' });
  const Context = window.AudioContext ?? window.webkitAudioContext;
  // Tạo ngay trong lúc chạm nút, nếu không iOS sẽ để ở trạng thái tạm dừng.
  session('play-and-record');
  const context = new Context();
  // Safari có thể từ chối ở đây rồi cho phép khi micro đã mở, nên lỗi lần này không tính.
  context.resume().catch(() => {});
  let stream;
  const release = async () => {
    stream?.getTracks().forEach(t => t.stop());
    if (context.state !== 'closed') await context.close().catch(() => {});
    session('auto');
  };
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch (error) {
    await release();
    throw Object.assign(error, { mic: true });
  }
  try {
    await within(5000, (async () => {
      for (let i = 0; context.state !== 'running'; i++) {
        await Promise.race([context.resume(), wait(500)]).catch(error => { if (i > 5) throw error; });
        if (context.state !== 'running') await wait(100);
      }
    })());
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
    try { await context.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
  } catch (error) {
    await release();
    throw error;
  }
  const rate = context.sampleRate;
  const chunks = [];
  let total = 0, open = true;
  const source = context.createMediaStreamSource(stream);
  const tap = new AudioWorkletNode(context, 'tap', { numberOfInputs: 1, numberOfOutputs: 1 });
  let level = 0, count = 0;
  tap.port.onmessage = ({ data }) => {
    if (!open) return;
    chunks.push(data);
    total += data.length;
    for (const v of data) level = Math.max(level, Math.abs(v));
    if (++count % 8 === 0) { onLevel(level, total / rate); level = 0; }
    if (total >= maxSeconds * rate) onEnd();
  };
  source.connect(tap);
  tap.connect(context.destination);
  stream.getAudioTracks()[0].addEventListener('ended', () => { if (open) onEnd(); });

  return {
    async stop() {
      if (!open) return null;
      open = false;
      source.disconnect(); tap.disconnect();
      await release();
      const audio = new Float32Array(total);
      let at = 0;
      for (const c of chunks) { audio.set(c, at); at += c.length; }
      return { audio, rate };
    },
  };
}
