# 02 – Hình học không phụ thuộc engine

Status: ready-for-agent
Type: task
Blocked by: 01
Spec: [../spec.vi.md](../spec.vi.md) §6
Bản tiếng Anh: [02-geometry.md](02-geometry.md)

## Nội dung
Thêm `OcrLine` và `Box` (chuẩn hoá 0..1, có góc xoay) vào `ocr.types.ts`; mapper Azure đọc `pages[].lines`, `unit`, `height` và điền `lines`/`box` cho mọi khối. Chưa đổi HTML bản nháp (điểm giữ nguyên).

## Hoàn thành khi
- Điểm của thuộc tính liên quan tăng và không mẫu nào bị giảm điểm; baseline được tạo lại trong cùng commit.
- `npm run typecheck`, `npm run build`, `npm test`, `npm run test:e2e` đều pass.

## Comments
