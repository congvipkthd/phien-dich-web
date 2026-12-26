// Tạo site/sw.js với danh sách tệp của app và mã phiên bản. Chạy sau mỗi lần sửa trong site/.
import fs from 'node:fs'; import path from 'node:path'; import { createHash } from 'node:crypto';
const site = new URL('../site/', import.meta.url).pathname;
const files = fs.readdirSync(site, { recursive: true }).map(String).map(f => f.split(path.sep).join('/'))
  .filter(f => fs.statSync(site + f).isFile() && !f.endsWith('.bin') && f !== 'sw.js' && !f.startsWith('.')).sort();
const template = fs.readFileSync(new URL('sw.template.js', import.meta.url), 'utf8');
const hash = createHash('sha256').update(template);
for (const f of files) hash.update(f).update(fs.readFileSync(site + f));
const version = hash.digest('hex').slice(0, 8);
const list = ['./', ...files.filter(f => f !== 'index.html')];
fs.writeFileSync(site + 'sw.js', template.replace('__VERSION__', version).replace('__FILES__', JSON.stringify(list, null, 1)));
console.log('Bản', version, list.length, 'tệp');
