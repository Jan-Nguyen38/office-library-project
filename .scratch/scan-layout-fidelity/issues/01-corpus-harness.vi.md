# 01 – Bộ công cụ đánh giá và baseline

Status: resolved
Type: task
Spec: [../spec.vi.md](../spec.vi.md) §4, §9
Bản tiếng Anh: [01-corpus-harness.md](01-corpus-harness.md)

## Nội dung
- Tách `docxToHtml` khỏi `TemplatesService` sang `templates/docx-to-html.ts` (hành vi không đổi) để script dùng lại được.
- `scripts/scan-corpus/render.ts`: mẫu gốc → ảnh trang A4 (bản sạch + bản làm xấu) → PDF chỉ chứa ảnh, qua Chrome DevTools protocol và `pdf-lib`. Kết quả nằm trong `storage/scan-corpus/` (git bỏ qua).
- Engine: phương thức public `analyzeRange()` và hàm thuần `pagesFromChunks()`; `recognize()` dùng cả hai (hành vi không đổi).
- `scripts/scan-corpus/record.ts`: gửi từng mẫu tới Azure, áp bảng ẩn danh cùng độ dài (lưu trong `storage/scan-corpus/`), ghi `test/fixtures/scan/<id>/analyze.json`.
- `expected.json`: sinh tự động cho 14 mẫu gốc từ `docxToHtml`; viết tay cho NVQS, kèm `gt.txt` đã ẩn danh.
- `ocr-layout.corpus.spec.ts` + `baseline.json` + `npm run scan:baseline`.

## Hoàn thành khi
- `npm test` chạy bộ test đánh giá không cần mạng và pass với baseline đã commit từ code hiện tại.
- Không file nào được commit chứa dữ liệu cá nhân của bản scan NVQS.
- `npm run typecheck`, `npm run build`, `npm test`, `npm run test:e2e` đều pass.

## Comments

**2026-12-04 – đã xong (đã duyệt).** Đã ghi 15 fixture (14 bản render từ mẫu gốc, mỗi bản 1 trang; NVQS đã ẩn danh và kiểm tra: phát lại fixture cho ra đúng bản nháp app đã tạo trước đó, sau khi thay cùng các giá trị giả). Baseline: các mẫu gốc đã đạt điểm cao (dùng để chống thụt lùi); NVQS đạt có mặt 20/21, căn lề 16/21, số dòng 4/9, cỡ chữ 7/8, cột 0/12, không nhiễu 0/3, CER 0,0706.
