"""Nén (gzip) và cắt các mô hình thành phần nhỏ để đặt trên GitHub Pages.
python3 tools/pack-models.py <thư mục chứa mô hình đã tải>"""
import concurrent.futures as cf, gzip, hashlib, json, pathlib, sys
src, out = pathlib.Path(sys.argv[1]), pathlib.Path(__file__).parent.parent / 'site/models'
out.mkdir(parents=True, exist_ok=True)
CHUNK = 16 * 1024 * 1024
S = 'sherpa-onnx-nemo-fast-conformer-ctc-en-de-es-fr-14288-int8'
packs = {'translate': {}, 'voice-vi': {
    'vi-encoder.onnx': 'vi70/encoder-epoch-12-avg-8.int8.onnx', 'vi-decoder.onnx': 'vi70/decoder-epoch-12-avg-8.onnx',
    'vi-joiner.onnx': 'vi70/joiner-epoch-12-avg-8.int8.onnx', 'vi-tokens.txt': 'vi70/tokens.txt'},
    'voice-ende': {'ende-model.onnx': f'{S}/{S}/model.int8.onnx', 'ende-tokens.txt': f'{S}/{S}/tokens.txt'}}
for p in ('vien', 'envi', 'deen', 'ende'):
    packs['translate'].update({f'{p}.model': f'mt/model.{p}.intgemm.alphas.bin', f'{p}.lex': f'mt/lex.50.50.{p}.s2t.bin', f'{p}.vocab': f'mt/vocab.{p}.spm'})
# Hai máy chạy wasm đi cùng mô hình, để service worker cài thật nhanh.
wasm = pathlib.Path(__file__).parent.resolve() / 'vendor'
packs['translate']['engine.wasm'] = wasm / 'bergamot.wasm'
packs['voice-vi']['speech.wasm'] = packs['voice-ende']['speech.wasm'] = wasm / 'ort-wasm-simd-threaded.wasm'
def part(job):
    raw = job
    z = gzip.compress(raw, 6, mtime=0)
    name = hashlib.sha256(z).hexdigest()
    (out / f'{name[:20]}.bin').write_bytes(z)
    return {'url': f'models/{name[:20]}.bin', 'size': len(z), 'sha256': name, 'raw': len(raw)}
old = set(out.glob('*.bin')); manifest = {}
with cf.ProcessPoolExecutor(4) as pool:
    for pack, files in packs.items():
        manifest[pack] = {}
        for name, f in files.items():
            b = (src / f).read_bytes()
            manifest[pack][name] = {'size': len(b), 'parts': list(pool.map(part, [b[i:i + CHUNK] for i in range(0, len(b), CHUNK)]))}
used = {p['url'].split('/')[1] for k in manifest.values() for f in k.values() for p in f['parts']}
for f in old:
    if f.name not in used: f.unlink()
(out / 'manifest.js').write_text('export default ' + json.dumps(manifest, indent=1) + ';\n')
for k, v in manifest.items(): print(k, round(sum(p['size'] for f in v.values() for p in f['parts']) / 1e6, 1), 'MB nén /', round(sum(f['size'] for f in v.values()) / 1e6, 1), 'MB')
