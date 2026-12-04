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
