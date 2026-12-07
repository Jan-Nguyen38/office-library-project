# 04 – FR-L4 lọc chữ con dấu

Status: ready-for-agent
Type: task
Blocked by: 02
Spec: [../spec.vi.md](../spec.vi.md) §5 FR-L4, §7
Bản tiếng Anh: [04-stamp-filter.md](04-stamp-filter.md)

## Nội dung
Bỏ dòng bị xoay và dòng đè lên dòng khác có chiều cao khác biệt; liệt kê chữ bị bỏ trong trường mới `droppedText` (chỉ thêm) của kết quả nháp, hiển thị ở màn hình duyệt.

## Hoàn thành khi
- Điểm của thuộc tính liên quan tăng và không mẫu nào bị giảm điểm; baseline được tạo lại trong cùng commit.
- `npm run typecheck`, `npm run build`, `npm test`, `npm run test:e2e` đều pass.

## Comments

**2026-12-04 (từ số đo của ticket 01 trên fixture NVQS):** dòng thân bài cao khoảng 29 px; dòng chữ con dấu cao 18–21 px và nằm trong khối ký tên. Chỉ "BỘ" bị xoay (−90°); "XÂY" chỉ nghiêng −1,2° và gần như không đè lên "TL. HIỆU TRƯỞNG", nên riêng luật (a) sẽ bỏ sót, và ngưỡng chồng lấn 30% của luật (b) cũng có thể bỏ sót. Cần tinh chỉnh FR-L4 trên bộ mẫu (ví dụ: chiều cao nhỏ so với trung vị của trang, kết hợp với việc nằm trong một cụm dòng nhỏ), vẫn giữ nguyên tắc 2 (ngưỡng tương đối) và nguyên tắc 4 (không mẫu nào được tệ đi).

**2026-12-04 – đã làm xong, chờ duyệt.**
- `OcrLine.height` (tuỳ chọn): chiều cao chữ đo vuông góc với hướng chữ, do mapper tính (`textHeight`).
- `dropStampLines` trong `scan/layout-rules.ts`: luật (a) nghiêng > 10° và (b) chiều cao < 0,78 × trung vị kèm điều kiện cụm (xem spec FR-L4). Chạy trước FR-L1 trong `buildDraft`.
- API: thêm `droppedText: string[]` vào kết quả nháp scan (chỉ thêm). Frontend: trường tuỳ chọn trong `IScanDraft.result` (cho draft cũ), hiển thị thành một dòng ghi chú ở màn hình duyệt khi không rỗng.
- Corpus: bỏ đúng 6 dòng chữ con dấu của NVQS ("XÂY", "ĐẠI HỌC", "GIAO THÔNG VẬN TẢI", "THÀNH PHỐ", "HỒ CHÍ MINH", "BỘ"), không bỏ dòng nào ở 14 mẫu gốc. NVQS không nhiễu 0 → 3/3, số dòng 6 → 7/9, CER 0,0706 → 0,0012. Không mẫu nào giảm; đã ghi lại baseline.
- Test: `stamp-filter.spec.ts` (9 test), một case e2e qua API; frontend `tsc --noEmit` và lint sạch.
