# Phiên Dịch (app web)

App web dịch Anh, Đức, Việt bằng chữ và giọng nói. Mọi việc chạy ngay trên máy: cần mạng một lần để tải dữ liệu (khoảng 250 MB), sau đó dùng được ở chế độ máy bay. Không có máy chủ, không có tài khoản, không gửi dữ liệu đi đâu.

Mở app: https://congvipkthd.github.io/phien-dich-web/

## Cấu trúc

- `site/`: toàn bộ app, là thứ được đưa lên GitHub Pages (nhánh `gh-pages`).
- `site/lib/audio.js`, `recognizer.js`: nhận giọng nói bằng ONNX Runtime Web.
- `site/lib/translator.js`: dịch bằng Bergamot. Đức và Việt dịch qua tiếng Anh.
- `site/lib/store.js`: tải, kiểm tra SHA-256 và lưu mô hình trong Cache Storage.
- `tools/build-sw.mjs`: chạy sau mỗi lần sửa trong `site/` để tạo lại `site/sw.js`.
- `tools/deploy.sh`: đưa `site/` lên nhánh `gh-pages`.
- `tools/pack-models.py`: nén và cắt mô hình.
- `tests/`: `asr.mjs` đo độ chính xác giọng nói, `mt.mjs` thử câu dịch, `e2e.mjs` thử cả app trong WebKit và Chrome, có tắt máy chủ, `update.mjs` thử cập nhật app.

## Thành phần của bên thứ ba

| Thành phần | Nguồn | Giấy phép |
|---|---|---|
| Máy dịch Bergamot v0.6.0 | https://github.com/mozilla/bergamot-translator (bản build trong Firefox) | MPL 2.0 |
| Mô hình dịch en, de, vi | https://github.com/mozilla/translations | MPL 2.0 |
| Nhận giọng tiếng Việt (VietASR Zipformer) | https://huggingface.co/zzasdf/viet_iter3_pseudo_label, bản ONNX int8 của sherpa-onnx | Apache 2.0 |
| Nhận giọng tiếng Anh, Đức (`stt_multilingual_fastconformer_hybrid_large_pc_blend_eu`) | NVIDIA NeMo, bản ONNX int8 của sherpa-onnx | CC BY 4.0 |
| ONNX Runtime Web | https://github.com/microsoft/onnxruntime | MIT |
