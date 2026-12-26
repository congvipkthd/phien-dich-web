// Cập nhật app: dữ liệu ngôn ngữ giữ nguyên, chỉ đổi giao diện khi người dùng chạm nút.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { execFileSync } from 'node:child_process'; import { serve } from './server.mjs';
const pw = process.argv[2] ?? '/tmp/web/node_modules/playwright-core';
const { webkit, devices } = await import(pw + '/index.mjs');
const root = new URL('..', import.meta.url).pathname, tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pd-up-'));
for (const d of ['site', 'tools']) fs.cpSync(root + d, `${tmp}/${d}`, { recursive: true });
const server = await serve(tmp + '/site', 8130);
const c = await webkit.launchPersistentContext(tmp + '/profile', { ...devices['iPhone 15'], defaultBrowserType: undefined });
await c.addInitScript(() => Object.defineProperty(navigator, 'standalone', { get: () => true }));
const p = c.pages()[0]; await p.goto(server.url); await p.click('#start'); await p.waitForSelector('#start', { state: 'hidden', timeout: 60000 });
const got = server.state.bin, old = await p.textContent('#version');
fs.appendFileSync(tmp + '/site/style.css', '\n/* mới */'); execFileSync('node', [tmp + '/tools/build-sw.mjs']);
await p.reload(); await p.waitForSelector('#update:visible', { timeout: 30000 });
await Promise.all([p.waitForNavigation(), p.click('#update')]); await p.waitForTimeout(1500);
const now = await p.textContent('#version'), names = await p.evaluate(() => caches.keys());
const pass = now !== old && names.length === 2 && await p.locator('#need-data').isHidden() && await p.locator('#update').isHidden() && server.state.bin === got;
console.log(pass ? 'ĐẠT' : 'HỎNG', 'cập nhật app', old, '->', now, names, server.state.bin - got, 'lượt tải lại');
await c.close(); await server.stop(); fs.rmSync(tmp, { recursive: true, force: true }); process.exit(pass ? 0 : 1);
