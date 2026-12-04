# 05 – FR-L2 hàng, cột và bảng bố cục

Status: ready-for-agent
Type: task
Blocked by: 03, 04
Spec: [../spec.vi.md](../spec.vi.md) §5 FR-L2, §7
Bản tiếng Anh: [05-layout-table.md](05-layout-table.md)

## Nội dung
Gom khối thành hàng và cột với ngưỡng tương đối; xuất `<table class="layout">`. Sanitizer cho phép `class="layout"` trên `table`; Table của Tiptap có thêm attribute `layout`; CSS ẩn viền; kiểm tra xuất Word không có viền.

## Hoàn thành khi
- Điểm của thuộc tính liên quan tăng và không mẫu nào bị giảm điểm; baseline được tạo lại trong cùng commit.
- `npm run typecheck`, `npm run build`, `npm test`, `npm run test:e2e` đều pass.

## Comments
