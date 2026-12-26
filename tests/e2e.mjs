// Thử cả app trong trình duyệt thật. node tests/e2e.mjs <webkit|chromium> [thư mục playwright] [thư mục dl]
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { serve } from './server.mjs';
const [name = 'webkit', pw = '/tmp/web/node_modules/playwright-core', dl = '/tmp/dl'] = process.argv.slice(2);
const playwright = await import(pw + '/index.mjs');
const site = new URL('../site', import.meta.url).pathname, port = +(process.env.PORT ?? (name === 'webkit' ? 8101 : 8102));
let server = await serve(site, port);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-'));
const device = playwright.devices['iPhone 15'];
const shots = process.env.SHOTS ?? '/tmp/shots'; fs.mkdirSync(shots, { recursive: true });
const open = async () => {
  const c = await playwright[name].launchPersistentContext(profile, { ...device, defaultBrowserType: undefined, locale: 'vi-VN', ...(name === 'chromium' ? { executablePath: '/usr/bin/google-chrome', permissions: ['microphone'], args: ['--autoplay-policy=no-user-gesture-required'] } : {}) });
  await c.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { get: () => localStorage.getItem('t-safari') !== '1' });
    // Micro giả: phát tệp ghi âm thật vào một MediaStream. Phần còn lại của đường ghi âm là mã thật của app.
    window.micGain = 1;
    const md = window.MediaDevices.prototype;
    md.getUserMedia = async () => {
      if (window.micError) throw new DOMException('x', window.micError);
      const ctx = new AudioContext(); const buf = await ctx.decodeAudioData(Uint8Array.from(atob(window.micWav), c => c.charCodeAt(0)).buffer);
      const src = ctx.createBufferSource(), gain = ctx.createGain(), dest = ctx.createMediaStreamDestination();
      src.buffer = buf; gain.gain.value = window.micGain; src.connect(gain).connect(dest); src.start(ctx.currentTime + 0.4);
      window.micSeconds = buf.duration; window.lastStream = dest.stream; return dest.stream;
    };
    window.spoken = [];
    const voices = ['vi-VN', 'en-US', 'de-DE'].map(lang => ({ lang, name: lang, localService: true, default: false }));
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: class { constructor(t) { this.text = t; } } });
    Object.defineProperty(window, 'speechSynthesis', { value: { getVoices: () => voices, cancel() {}, speak(u) { window.spoken.push([u.lang, u.voice?.lang, u.text]); window.lastUtterance = u; } } });
  });
  const p = c.pages()[0] ?? await c.newPage();
  p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  p.on('pageerror', e => errors.push('pageerror ' + e.message));
  return { c, p };
};
const errors = []; let bad = 0, n = 0;
const ok = (cond, what, extra = '') => { n++; if (!cond) bad++; console.log(cond ? 'ĐẠT ' : 'HỎNG', what, extra); };
const out = p => p.locator('#output').textContent();
const waitOut = (p, not = '') => p.waitForFunction(x => { const o = document.querySelector('#output'); return !o.classList.contains('empty') && o.textContent !== x && document.querySelector('#busy').hidden; }, not, { timeout: 25000 });
const clear = async p => { if (await p.locator('#clear').isVisible()) await p.click('#clear'); };
const pick = async (p, a, b) => { await p.selectOption('#from', a); if (await p.inputValue('#to') !== b) await p.selectOption('#to', b); };

process.on('uncaughtException', async e => {
  console.log('DỪNG:', e.message);
  try { console.log(await p.evaluate(() => ({ error: document.querySelector('#error').textContent, input: document.querySelector('#input').value, output: document.querySelector('#output').textContent, busy: !document.querySelector('#busy').hidden, pair: document.querySelector('#from').value + document.querySelector('#to').value, mics: document.querySelector('#mics').textContent, setup: document.querySelector('#setup').open })), errors); await p.screenshot({ path: `${shots}/${name}-fail.png` }); } catch (x) { console.log(x.message); }
  process.exit(2);
});
let { c, p } = await open();
await p.goto(server.url); 
// 1. Mở trong Safari (chưa thêm vào Màn hình chính)
await p.evaluate(() => localStorage.setItem('t-safari', '1')); await p.reload();
await p.waitForSelector('#install:visible'); await p.screenshot({ path: `${shots}/${name}-1-install.png` });
ok(await p.locator('#download').isHidden(), 'Safari: hướng dẫn thêm vào Màn hình chính trước khi tải');
await p.evaluate(() => localStorage.setItem('t-safari', '0')); await p.reload();
// 2. Tải dữ liệu: đứt mạng, tệp hỏng, tạm dừng, tải tiếp
await p.waitForSelector('#start:visible'); await p.screenshot({ path: `${shots}/${name}-2-setup.png` });
server.state.breakNext = 1; server.state.corruptNext = 1; server.state.delay = 250;
await p.click('#start'); await p.waitForFunction(() => +document.querySelector('#start').textContent.match(/(\d+)%/)?.[1] >= 25, null, { timeout: 60000 });
await p.screenshot({ path: `${shots}/${name}-3-loading.png` });
await p.click('#start'); await p.waitForFunction(() => document.querySelector('#start').textContent.startsWith('Tải tiếp'));
const before = server.state.bin; ok(true, 'Tạm dừng tải', await p.textContent('#start'));
await p.reload(); await p.waitForFunction(() => document.querySelector('#start').textContent.startsWith('Tải tiếp'));
server.state.delay = 0; await p.click('#start');
await p.waitForSelector('#start', { state: 'hidden', timeout: 90000 });
ok(await p.locator('#setup-error').isHidden() && /Đã đủ/.test(await p.textContent('#setup-hint')), 'Tải tiếp đến hết sau khi đứt mạng và gặp tệp hỏng', `${before} + ${server.state.bin - before} lượt tải`);
await p.screenshot({ path: `${shots}/${name}-4-done.png` });
errors.length = 0;
// 3. Tắt hẳn máy chủ, đóng trình duyệt, mở lại: phải chạy hoàn toàn không mạng
await c.close(); await server.stop(); ({ c, p } = await open());
await p.goto(server.url); await p.waitForFunction(() => document.querySelector('.mic'));
await p.waitForTimeout(500);
ok(await p.locator('#setup').evaluate(d => !d.open) && await p.locator('#need-data').isHidden(), 'Mở lại app khi không có mạng');
const T = [['vi', 'de', 'Nhà vệ sinh ở đâu?', /Wo ist/], ['vi', 'en', 'Tôi bị dị ứng với đậu phộng.', /allergic to peanuts/i], ['en', 'vi', 'Where is the nearest train station?', /ga/i], ['en', 'de', 'I lost my passport.', /Pass/], ['de', 'vi', 'Ich brauche einen Arzt.', /bác sĩ/i], ['de', 'en', 'Was kostet das?', /cost/i]];
for (const [a, b, text, want] of T) {
  await clear(p); await pick(p, a, b);
  const t = Date.now(); await p.fill('#input', text); await waitOut(p); const r = await out(p);
  ok(want.test(r), `Dịch ${a}→${b}`, `${text} => ${r} (${Date.now() - t} ms)`);
  if (a === 'vi' && b === 'de') await p.screenshot({ path: `${shots}/${name}-5-translate.png` });
}
// 4. Giọng nói
const wavs = { vi: 'vi_vn', en: 'en_us', de: 'de_de' };
const refs = {};
for (const [l, d] of Object.entries(wavs)) {
  const rows = fs.readFileSync(`${dl}/fleurs/${d}/test.tsv`, 'utf8').split('\n').map(x => x.split('\t')).filter(r => fs.existsSync(`${dl}/fleurs/${d}/test/${r[1]}`)).sort((x, y) => x[5] - y[5]);
  refs[l] = [rows[4], rows[9]].map(r => ({ text: r[2], b64: fs.readFileSync(`${dl}/fleurs/${d}/test/${r[1]}`).toString('base64') }));
}
const talk = async (l, item, shot) => {
  await p.evaluate(b => { window.micWav = b; }, item.b64);
  await p.click(`.mic[data-lang=${l}]`); await p.waitForSelector(`.mic.on[data-lang=${l}]`, { timeout: 8000 }).catch(async e => { console.log('micro không mở:', await p.textContent('#error'), await p.textContent('#mics'), errors); await p.screenshot({ path: `${shots}/${name}-fail.png` }); throw e; });
  await p.waitForFunction(() => window.micSeconds); const s = await p.evaluate(() => window.micSeconds);
  await p.waitForTimeout(s * 1000 + 900); if (shot) await p.screenshot({ path: `${shots}/${name}-${shot}.png` });
  const t = Date.now(); await p.click(`.mic[data-lang=${l}]`);
  await p.waitForFunction(() => [...document.querySelectorAll('.mic')].every(b => !b.disabled) && document.querySelector('#busy').hidden, null, { timeout: 60000 });
  return Date.now() - t;
};
const words = s => new Set(s.toLowerCase().match(/[\p{L}]+/gu));
for (const l of ['vi', 'en', 'de']) for (const [i, item] of refs[l].entries()) {
  await pick(p, l === 'vi' ? 'de' : l, l === 'vi' ? 'vi' : 'vi'); // tiếng Việt bắt đầu từ chiều ngược để thử tự đảo
  const ms = await talk(l, item, l === 'vi' && !i ? '6-listening' : ''); const got = await p.inputValue('#input'), tr = await out(p);
  const w = words(item.text), hit = [...w].filter(x => words(got).has(x)).length / w.size;
  ok(hit > 0.6 && await p.inputValue('#from') === l && !/hiện ở đây/.test(tr), `Nói ${l}`, `(${ms} ms, đúng ${Math.round(hit * 100)}% từ)\n   gốc : ${item.text}\n   nghe: ${got}\n   dịch: ${tr}`);
}
await p.screenshot({ path: `${shots}/${name}-7-voice.png` });
ok(await p.evaluate(() => window.lastStream.getTracks().every(t => t.readyState === 'ended')), 'Micro được tắt sau khi nói');
await p.evaluate(() => { window.micGain = 0; }); await talk('vi', refs.vi[0]);
ok(/Không nghe rõ/.test(await p.textContent('#error')), 'Im lặng: báo không nghe rõ'); 
await p.evaluate(() => { window.micError = 'NotAllowedError'; }); await p.click('.mic[data-lang=vi]'); await p.waitForFunction(() => /chưa được phép/.test(document.querySelector('#error').textContent));
ok(await p.locator('.mic[data-lang=vi]').isEnabled(), 'Từ chối quyền micro: báo rõ và bấm lại được');
await p.evaluate(() => { window.micError = null; window.micGain = 1; });
// 5. Đọc, đảo chiều, lịch sử, gõ nhanh, văn bản dài
await clear(p); await pick(p, 'vi', 'de'); await p.fill('#input', 'Cảm ơn bạn rất nhiều.'); await waitOut(p);
await p.click('[data-speak=output]'); await p.click('[data-speak=output]'); await p.click('[data-speak=input]');
const spoken = await p.evaluate(() => window.spoken); ok(spoken.length === 2 && spoken[0][1] === 'de-DE' && spoken[1][1] === 'vi-VN', 'Đọc đúng giọng, chạm lại thì dừng', JSON.stringify(spoken));
await p.evaluate(() => window.lastUtterance.onend());
const de = await out(p); await p.click('#swap'); await waitOut(p, de);
ok(await p.inputValue('#input') === de && await p.inputValue('#from') === 'de', 'Đảo chiều', `${de} => ${await out(p)}`);
await p.selectOption('#from', 'vi'); ok(await p.inputValue('#to') === 'de', 'Chọn trùng ngôn ngữ thì đảo chiều');
await p.click('#clear'); await p.locator('#input').pressSequentially('Tôi muốn mua một vé đi Berlin', { delay: 25 }); await waitOut(p); await p.waitForTimeout(700);
ok(/Berlin/.test(await out(p)) && /Ticket|Fahrkarte|Karte/.test(await out(p)), 'Gõ liên tục', await out(p));
await p.click('#clear'); ok(/hiện ở đây/.test(await out(p)), 'Xoá');
const para = Array.from({ length: 40 }, (_, i) => `Câu số ${i + 1}: hôm nay trời đẹp và tôi đi chợ mua rau, thịt và trái cây cho cả nhà.`).join('\n').slice(0, 5000);
const t9 = Date.now(); await p.fill('#input', para); await waitOut(p); ok((await out(p)).split('\n').length === 40, 'Văn bản dài 40 dòng', `${Date.now() - t9} ms`);
await p.fill('#input', '123 😀 !!!'); await waitOut(p, await out(p)); ok(await out(p) === '123 😀 !!!', 'Chỉ có số và ký hiệu thì giữ nguyên');
await p.fill('#input', '<b>Xin chào</b> <script>alert(1)</script>'); await p.waitForTimeout(1500); ok(await p.locator('#output script, #output b').count() === 0, 'Không chạy HTML trong văn bản');
await p.click('#open-history'); const rows = await p.locator('#history-list li').count(); await p.screenshot({ path: `${shots}/${name}-8-history.png` });
await p.locator('.star').nth(2).click(); await p.click('#history-clear'); ok(rows > 10 && await p.locator('#history-list li').count() === 1, 'Lịch sử: đánh sao và xoá', `${rows} mục`);
await p.locator('#history-list .open').first().click(); ok(!/hiện ở đây/.test(await out(p)), 'Mở lại câu trong lịch sử');
await p.emulateMedia({ colorScheme: 'dark' }); await p.screenshot({ path: `${shots}/${name}-9-dark.png` });
ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Không tràn ngang');
await p.reload(); await p.waitForTimeout(500); await p.click('#open-history'); ok(await p.locator('#history-list li').count() === 1, 'Lịch sử còn sau khi mở lại'); await p.click('#history [data-close]');
const real = errors.filter(e => !/NotAllowedError|sw\.js|Load failed|service worker|ERR_CONNECTION|Could not connect|DOMException/i.test(e)); ok(!real.length, 'Không có lỗi ngầm', real.join(' | '));
// 6. Xoá dữ liệu khi không có mạng, rồi báo lỗi tải
await p.click('#open-setup'); await p.click('#remove'); await p.click('#remove'); await p.waitForSelector('#start:visible'); await p.click('#start');
await p.waitForSelector('#setup-error:visible', { timeout: 40000 }); ok(true, 'Tải khi không có mạng: báo lỗi', await p.textContent('#setup-error'));
await c.close(); fs.rmSync(profile, { recursive: true, force: true });
console.log(`${name}: ${n - bad}/${n} đạt`); process.exit(bad ? 1 : 0);
