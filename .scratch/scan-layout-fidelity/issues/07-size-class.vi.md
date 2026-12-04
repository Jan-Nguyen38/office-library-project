# 07 – FR-L5 loại cỡ chữ tương đối

Status: ready-for-agent
Type: task
Blocked by: 02
Spec: [../spec.vi.md](../spec.vi.md) §5 FR-L5
Bản tiếng Anh: [07-size-class.md](07-size-class.md)

## Nội dung
Phân loại chiều cao dòng trung vị của mỗi khối so với chữ thân bài của trang (nhỏ hơn/thân bài/lớn hơn/lớn nhất) và chuyển sang `h1`/`h2`; vai trò engine trả về vẫn được ưu tiên.

## Hoàn thành khi
- Điểm của thuộc tính liên quan tăng và không mẫu nào bị giảm điểm; baseline được tạo lại trong cùng commit.
- `npm run typecheck`, `npm run build`, `npm test`, `npm run test:e2e` đều pass.

## Comments
