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

**2026-12-04 – đã làm xong, chờ duyệt.**
- `ocr.types.ts`: `Box`, `OcrLine`, `OcrTextBlock`/`OcrTableBlock`; `box` và `lines` là trường **tuỳ chọn** (đã duyệt), kèm type guard `hasGeometry` (khối chữ có box và ít nhất 1 dòng) và `hasBox`.
- Mapper: đọc `pages[].unit/width/height/lines`; box chuẩn hoá về 0..1 (pixel và inch cho cùng một box), góc tính từ cạnh trên theo đơn vị gốc; dòng được gán vào paragraph theo span; chữ viết tay được lọc khỏi dòng như với paragraph. Trang không có kích thước thì bỏ qua phần hình học.
- `azureLayoutToPages` được tách thành các hàm nhỏ (mỗi hàm dưới 40 dòng).
- Đã kiểm chứng: HTML bản nháp giống hệt từng byte ở cả 15 mẫu corpus, điểm corpus không đổi (không ghi lại baseline); 13 test mới trong `azure-layout.geometry.spec.ts`, gồm cả fixture NVQS thật (hai cột phần đầu giấy nằm ở hai nửa trang, chữ "BỘ" của con dấu ở −90°, nét chữ ký bị bỏ).
