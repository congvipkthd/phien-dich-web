import * as store from './lib/store.js';
import * as engine from './lib/engine.js';
import { record } from './lib/recorder.js';
import { createHistory } from './lib/history.js';

const LANGS = {
  vi: { label: '🇻🇳 Tiếng Việt', name: 'Tiếng Việt', say: 'Nói tiếng Việt', listen: 'Đang nghe…', wait: 'Đang xử lý…', locale: 'vi-VN' },
  en: { label: '🇬🇧 Tiếng Anh', name: 'Tiếng Anh', say: 'Speak English', listen: 'Listening…', wait: 'One moment…', locale: 'en-US' },
  de: { label: '🇩🇪 Tiếng Đức', name: 'Tiếng Đức', say: 'Deutsch sprechen', listen: 'Ich höre zu…', wait: 'Moment…', locale: 'de-DE' },
};
const PACKS = { translate: 'Dịch Anh, Đức, Việt', 'voice-vi': 'Nghe tiếng Việt', 'voice-ende': 'Nghe tiếng Anh, tiếng Đức' };
const $ = id => document.getElementById(id);
const icon = name => `<svg><use href="#i-${name}"/></svg>`;
const disk = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* bộ nhớ đầy: bỏ qua */ } },
};

const history = createHistory(disk.get('history', []), list => disk.set('history', list));
let [from, to] = (p => (p?.length === 2 && LANGS[p[0]] && LANGS[p[1]] && p[0] !== p[1] ? p : ['vi', 'de']))(disk.get('pair', null));
let output = '', entry = null, job = 0, typing;
let have = null; // số byte đã tải của từng gói
let mic = { state: 'idle' };
let shellSaved = false, shellFailed = false; // app đã lưu đủ tệp để mở khi mất mạng chưa
const complete = pack => have !== null && have[pack] === store.sizeOf(pack);

// ---------- Hiển thị ----------
const input = $('input');
for (const id of ['from', 'to']) {
  $(id).innerHTML = Object.entries(LANGS).map(([k, l]) => `<option value="${k}">${l.label}</option>`).join('');
}

function setIcon(button, name) { button.querySelector('use').setAttribute('href', `#i-${name}`); }

function render() {
  $('from').value = from; $('to').value = to;
  $('from-name').textContent = LANGS[from].name;
  $('to-name').textContent = LANGS[to].name;
  input.lang = from; $('output').lang = to;
  const idle = mic.state === 'idle';
  for (const id of ['from', 'to', 'swap']) $(id).disabled = !idle;
  input.readOnly = !idle;
  $('clear').hidden = !input.value || !idle;
  $('output').textContent = output || 'Bản dịch hiện ở đây';
  $('output').classList.toggle('empty', !output);
  $('copy').disabled = !output;
  document.querySelector('[data-speak=input]').disabled = !input.value.trim() || !idle;
  document.querySelector('[data-speak=output]').disabled = !output || !idle;
  input.style.height = 'auto';
  input.style.height = `${input.scrollHeight}px`;
  renderMics();
  renderNeed();
}

// Hai nút micro giữ nguyên vị trí khi đảo chiều, để hai người đối thoại không bấm nhầm.
let micKey = '';
function renderMics() {
  const pair = Object.keys(LANGS).filter(l => l === from || l === to);
  if (micKey !== pair.join()) {
    micKey = pair.join();
    $('mics').innerHTML = pair.map(l => `<button class="mic" data-lang="${l}" lang="${l}"><i class="meter"></i>${icon('mic')}<span></span></button>`).join('');
  }
  for (const button of $('mics').children) {
    const l = button.dataset.lang, mine = mic.lang === l;
    const on = mine && mic.state === 'on', busy = mine && ['starting', 'working'].includes(mic.state);
    button.classList.toggle('on', on);
    button.disabled = mic.state !== 'idle' && !on;
    button.setAttribute('aria-pressed', on);
    setIcon(button, on ? 'stop' : 'mic');
    button.querySelector('span').textContent = on ? LANGS[l].listen : busy ? LANGS[l].wait : LANGS[l].say;
    if (!on) button.style.removeProperty('--level');
  }
}

function renderNeed() {
  const missing = have && store.packs.filter(p => !complete(p));
  $('need-data').hidden = !missing?.length && !shellFailed;
  if (shellFailed && !missing?.length) $('need-data').textContent = 'App chưa lưu xong để dùng khi mất mạng. Chạm để hoàn tất.';
  if (missing?.length) {
    $('need-data').textContent = complete('translate')
      ? 'Chưa tải xong phần nghe giọng nói. Chạm để tải.'
      : 'Cần tải dữ liệu ngôn ngữ một lần trước khi dùng. Chạm để tải.';
  }
}

function fail(message) {
  $('error').hidden = !message;
  $('error').textContent = message ?? '';
  if (message) $('error').scrollIntoView({ block: 'nearest' });
}

async function refresh() {
  try { have = await store.progress(); } catch { have = Object.fromEntries(store.packs.map(p => [p, 0])); }
  render(); renderPacks();
}

// ---------- Dịch ----------
async function translateNow() {
  clearTimeout(typing);
  const text = input.value.trim(), id = ++job;
  if (!text) { output = ''; entry = null; $('busy').hidden = true; return render(); }
  if (have && !complete('translate')) { output = ''; $('busy').hidden = true; render(); return openSetup(); }
  $('busy').hidden = false;
  const pair = [from, to];
  try {
    const result = await engine.translate(text, ...pair);
    if (id !== job) return;
    output = result;
    fail();
    entry = history.save({ id: entry ?? undefined, from: pair[0], to: pair[1], source: text, target: result });
  } catch (error) {
    if (id !== job) return;
    output = '';
    await explain(error, 'Không dịch được. Hãy thử lại.');
  }
  $('busy').hidden = true;
  render();
}

async function explain(error, message) {
  console.error(error);
  if (error.missing) {
    fail('Thiếu dữ liệu ngôn ngữ trên máy. Hãy tải lại trong phần Dữ liệu ngôn ngữ.');
    await refresh();
  } else fail(message);
}

function setPair(a, b) {
  if (a === b) b = a === from ? to : from; // chọn trùng thì đảo chiều
  if (a === b) b = Object.keys(LANGS).find(l => l !== a);
  [from, to] = [a, b];
  disk.set('pair', [from, to]);
}

input.addEventListener('input', () => {
  clearTimeout(typing);
  if (!input.value.trim()) return translateNow();
  job++; // bỏ kết quả của bản cũ
  if (have && !complete('translate')) return render();
  $('busy').hidden = false;
  render();
  typing = setTimeout(translateNow, 450);
});
input.addEventListener('change', () => { if (input.value.trim() && !output) translateNow(); });
$('from').addEventListener('change', e => {
  stopSpeaking(); const v = e.target.value;
  if (v === to) setPair(to, from); else setPair(v, to);
  entry = null; output = ''; render(); translateNow();
});
$('to').addEventListener('change', e => {
  stopSpeaking(); const v = e.target.value;
  if (v === from) setPair(to, from); else setPair(from, v);
  entry = null; output = ''; render(); translateNow();
});
$('swap').addEventListener('click', () => {
  stopSpeaking();
  const text = output;
  setPair(to, from);
  if (text) input.value = text;
  entry = null; output = ''; render(); translateNow();
});
$('clear').addEventListener('click', () => {
  stopSpeaking(); input.value = ''; fail(); translateNow(); input.focus();
});

$('copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(output); } catch { return fail('Không chép được. Hãy giữ vào bản dịch để chọn và chép.'); }
  setIcon($('copy'), 'check');
  setTimeout(() => setIcon($('copy'), 'copy'), 1500);
});

// ---------- Đọc thành tiếng ----------
let speaking = null;
const synth = window.speechSynthesis;
synth?.getVoices();
const speakButtons = document.querySelectorAll('[data-speak]');

function stopSpeaking() {
  speaking = null;
  synth?.cancel();
  for (const b of speakButtons) setIcon(b, 'speak');
}
function voiceFor(lang) {
  const voices = synth.getVoices().filter(v => v.lang.toLowerCase().replace('_', '-').startsWith(lang));
  const exact = LANGS[lang].locale.toLowerCase();
  const score = v => (v.localService ? 4 : 0) + (v.lang.toLowerCase().replace('_', '-') === exact ? 2 : 0) + (v.default ? 1 : 0);
  return voices.sort((a, b) => score(b) - score(a))[0];
}
for (const button of speakButtons) button.addEventListener('click', () => {
  const which = button.dataset.speak, again = speaking?.which === which;
  stopSpeaking();
  if (again) return;
  if (!synth) return fail('Trình duyệt này không đọc thành tiếng được.');
  const lang = which === 'input' ? from : to;
  const utterance = new SpeechSynthesisUtterance(which === 'input' ? input.value : output);
  const voice = voiceFor(lang);
  if (!voice && synth.getVoices().length) {
    return fail(`Máy chưa có giọng đọc ${LANGS[lang].name.toLowerCase()}. Trên iPhone, thêm giọng trong Cài đặt > Trợ năng > Đọc & Nói.`);
  }
  utterance.lang = LANGS[lang].locale;
  if (voice) utterance.voice = voice;
  speaking = { which, utterance }; // giữ tham chiếu, nếu không Safari có thể bỏ mất sự kiện kết thúc
  const mine = speaking;
  utterance.onend = () => { if (speaking === mine) stopSpeaking(); };
  utterance.onerror = e => {
    if (speaking !== mine) return;
    stopSpeaking();
    if (!['canceled', 'interrupted'].includes(e.error)) fail('Không đọc thành tiếng được. Hãy thử lại.');
  };
  setIcon(button, 'stop');
  synth.speak(utterance);
});

// ---------- Micro ----------
const MIC_ERRORS = {
  NotAllowedError: 'App chưa được phép dùng micro. Chạm lại nút micro và chọn Cho phép. Nếu không thấy câu hỏi, vào Cài đặt > Ứng dụng > Safari > Micro.',
  NotFoundError: 'Không tìm thấy micro trên máy này.',
  NotSupportedError: 'Trình duyệt này không cho dùng micro. Hãy mở app bằng Safari.',
  NotReadableError: 'Micro đang bận, có thể do cuộc gọi. Hãy thử lại sau.',
};

async function startMic(lang) {
  const pack = engine.packOf(lang);
  if (!complete(pack) || !complete('translate')) return openSetup();
  stopSpeaking(); fail(); clearTimeout(typing);
  input.blur();
  mic = { state: 'starting', lang };
  if (lang !== from) { setPair(lang, from); input.value = ''; output = ''; entry = null; job++; $('busy').hidden = true; }
  render();
  engine.prepareSpeech(lang).catch(() => {}); // lỗi (nếu có) sẽ hiện khi nhận giọng nói
  const current = mic;
  try {
    mic.recorder = await record({
      onLevel: level => {
        $('mics').querySelector(`[data-lang=${lang}]`)?.style.setProperty('--level', Math.min(1, Math.sqrt(level) * 1.2).toFixed(2));
      },
      onEnd: () => { if (mic === current) stopMic(); },
    });
    mic.state = 'on';
    // Rời app trong lúc iPhone hỏi quyền hoặc đang mở micro.
    if (document.hidden) return stopMic();
  } catch (error) {
    mic = { state: 'idle' };
    console.error(error);
    fail((error.mic && MIC_ERRORS[error.name]) || 'Không mở được micro. Hãy thử lại.');
  }
  render();
}

async function stopMic() {
  if (mic.state !== 'on') return;
  const { recorder, lang } = mic;
  mic.state = 'working';
  render();
  try {
    const { audio, rate } = await recorder.stop();
    const text = await engine.recognize(audio, rate, lang);
    mic = { state: 'idle' };
    if (!text) { fail('Không nghe rõ. Hãy nói gần micro hơn rồi thử lại.'); return render(); }
    input.value = text; output = ''; entry = null;
    render();
    await translateNow();
    if (output) document.querySelector('.result').scrollIntoView({ block: 'nearest' });
  } catch (error) {
    mic = { state: 'idle' };
    await explain(error, 'Không nhận được giọng nói. Hãy thử lại.');
    render();
  }
}
$('mics').addEventListener('click', e => {
  const lang = e.target.closest('.mic')?.dataset.lang;
  if (!lang) return;
  if (mic.state === 'on') stopMic(); else if (mic.state === 'idle') startMic(lang);
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { stopMic(); stopSpeaking(); }
  else if (loading) keepAwake();
});

// ---------- Lịch sử ----------
function renderHistory() {
  const list = $('history-list');
  list.replaceChildren(...history.list().map(item => {
    const li = document.createElement('li');
    li.innerHTML = `<button class="open"><small></small><span class="src"></span><span class="dst"></span></button>
      <button class="icon star">${icon('star')}</button><button class="icon del" aria-label="Xoá câu này">${icon('trash')}</button>`;
    li.querySelector('small').textContent = `${LANGS[item.from].name} → ${LANGS[item.to].name}`;
    li.querySelector('.src').textContent = item.source;
    li.querySelector('.dst').textContent = item.target;
    const star = li.querySelector('.star');
    star.classList.toggle('starred', item.star);
    star.setAttribute('aria-label', item.star ? 'Bỏ sao' : 'Đánh dấu sao');
    star.onclick = () => { history.toggle(item.id); renderHistory(); };
    li.querySelector('.del').onclick = () => { history.remove(item.id); if (entry === item.id) entry = null; renderHistory(); };
    li.querySelector('.open').onclick = () => {
      if (mic.state !== 'idle') return;
      stopSpeaking(); clearTimeout(typing); job++; $('busy').hidden = true; fail();
      setPair(item.from, item.to);
      input.value = item.source; output = item.target; entry = item.id;
      $('history').close(); render();
    };
    return li;
  }));
  $('history-empty').hidden = history.list().length > 0;
  $('history-clear').hidden = !history.list().some(i => !i.star);
}
$('open-history').addEventListener('click', () => { renderHistory(); $('history').showModal(); });
$('history-clear').addEventListener('click', () => { history.clear(); entry = null; renderHistory(); });
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
}

// ---------- Tải dữ liệu ----------
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
let askInstall = isIOS && !installed;
let loading = null, lock = null;
const mb = n => `${Math.round(n / 1e6)} MB`;

async function keepAwake() {
  try { lock = await navigator.wakeLock?.request('screen'); } catch { lock = null; }
}

function renderPacks() {
  if (!have) return;
  const all = shellSaved && !loading && store.packs.every(complete);
  $('install').hidden = !askInstall || all || !!loading;
  $('download').hidden = !$('install').hidden;
  $('packs').innerHTML = store.packs.map(p => {
    const size = store.sizeOf(p), got = have[p];
    return `<li><div class="row"><span>${PACKS[p]}</span><span>${got === size ? 'Đã tải' : got ? `${mb(got)} / ${mb(size)}` : mb(size)}</span></div>
      ${got && got !== size ? `<progress max="${size}" value="${got}" aria-label="${PACKS[p]}"></progress>` : ''}</li>`;
  }).join('');
  const total = store.packs.reduce((n, p) => n + store.sizeOf(p), 0);
  const got = store.packs.reduce((n, p) => n + have[p], 0);
  $('start').hidden = all;
  $('start').textContent = got === total ? (loading ? 'Đang hoàn tất…' : 'Hoàn tất cài đặt') : loading ? `Đang tải ${Math.floor((got / total) * 100)}%. Chạm để tạm dừng` : got ? `Tải tiếp ${mb(total - got)}` : `Tải tất cả ${mb(total)}`;
  $('setup-hint').textContent = all
    ? 'Đã đủ dữ liệu. App chạy được cả khi không có mạng.'
    : loading ? 'Giữ app mở trong lúc tải. Nếu bị ngắt, lần sau app tải tiếp phần còn lại.'
      : 'Tải một lần khi có Wi-Fi. Sau đó app dịch và nghe ngay trên máy, không cần mạng.';
  $('remove').hidden = !got || !!loading;
}

function openSetup() {
  $('setup-error').hidden = true;
  resetRemove(); renderPacks();
  if (!$('setup').open) $('setup').showModal();
}
$('open-setup').addEventListener('click', openSetup);
$('need-data').addEventListener('click', openSetup);
$('skip-install').addEventListener('click', () => { askInstall = false; renderPacks(); });

$('start').addEventListener('click', async () => {
  if (loading) return store.packs.every(complete) ? undefined : loading.abort();
  const mine = loading = new AbortController();
  $('setup-error').hidden = true;
  navigator.storage?.persist?.().catch(() => {});
  keepAwake();
  let last = 0;
  renderPacks();
  try {
    await store.download(store.packs, bytes => {
      have = { ...bytes };
      if (performance.now() - last > 200) { last = performance.now(); renderPacks(); }
    }, mine.signal);
    renderPacks();
    if (!mine.signal.aborted) await saveShell();
  } catch (error) {
    console.error(error);
    $('setup-error').textContent = error.storage
      ? 'Máy không đủ chỗ trống để lưu. Hãy dọn bớt bộ nhớ (cần khoảng 300 MB) rồi tải tiếp.'
      : error.stuck ? 'Dữ liệu đã tải xong nhưng app chưa lưu xong. Hãy đóng hẳn app (vuốt lên từ danh sách app), rồi mở lại khi có mạng.'
      : navigator.onLine ? 'Tải bị gián đoạn. Chạm nút để tải tiếp.' : 'Đang không có mạng. Hãy bật Wi-Fi rồi tải tiếp.';
    $('setup-error').hidden = false;
  }
  loading = null;
  lock?.release().catch(() => {}); lock = null;
  await refresh();
  if (complete('translate') && input.value.trim() && !output) translateNow();
});

// Phần giao diện cũng phải được lưu xong thì mới mở được app khi mất mạng.
let saving = null;
function saveShell() {
  saving ??= installShell().then(() => { shellSaved = true; shellFailed = false; render(); renderPacks(); })
    .catch(error => { saving = null; shellFailed = true; render(); throw error; });
  return saving;
}
const within = (ms, job) => Promise.race([job, new Promise((_, no) => setTimeout(no, ms, new Error('Quá thời gian chờ')))]);

/** Yêu cầu service worker lưu đủ tệp của app. Trả về mã phiên bản. */
async function prepare(worker) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await within(30000 * attempt, new Promise((resolve, reject) => {
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = ({ data }) => (data.error ? reject(new Error(data.error)) : resolve(data));
        worker.postMessage('prepare', [port2]);
      }));
    } catch (error) {
      if (attempt === 3 || !navigator.onLine) throw error;
    }
  }
}
async function installShell() {
  const sw = navigator.serviceWorker;
  let reg = await sw.getRegistration();
  if (!reg?.active) {
    // Chờ một chút: tải lại trang ngay khi đang đăng ký làm Safari kẹt đến khi đóng app.
    await new Promise(done => setTimeout(done, 1000));
    sw.register('sw.js').catch(console.error);
    reg = await within(15000, sw.ready).catch(error => { throw Object.assign(error, { stuck: true }); });
  }
  $('version').textContent = `Bản ${await prepare(reg.active)}.`;
}

let sure = false;
function resetRemove() { sure = false; $('remove').textContent = 'Xoá dữ liệu đã tải'; }
$('remove').addEventListener('click', async () => {
  if (!sure) { sure = true; $('remove').textContent = 'Chạm lần nữa để xoá. Muốn dùng lại phải tải lại.'; return; }
  resetRemove(); engine.closeAll();
  await store.removeAll();
  await refresh();
});

// ---------- Khởi động ----------
render();
if (!('caches' in window) || !('serviceWorker' in navigator)) {
  fail('Trình duyệt này không lưu được dữ liệu để dùng khi mất mạng. Hãy mở app bằng Safari, không dùng chế độ duyệt web riêng tư.');
} else {
  const offer = async reg => {
    const next = reg.waiting;
    if (!next || !navigator.serviceWorker.controller) return;
    await prepare(next);
    if (reg.waiting !== next) return;
    $('update').hidden = false;
    $('update').onclick = () => {
      navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
      next.postMessage('update');
    };
  };
  saveShell().then(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    reg.addEventListener('updatefound', () => {
      reg.installing?.addEventListener('statechange', () => offer(reg).catch(console.error));
    });
    offer(reg).catch(console.error);
    if (navigator.onLine) reg.update().catch(() => {});
  }).catch(console.error);
  refresh().then(async () => {
    if (!store.packs.every(complete)) openSetup();
    await store.prune().catch(() => {});
  });
}
