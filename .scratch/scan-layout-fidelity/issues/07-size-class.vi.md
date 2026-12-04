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

**2026-12-04 (từ ticket 03):** chiều cao khung bao thô của dòng quá nhiễu cho FR-L5 như đang viết: các dòng cùng cỡ chữ chênh nhau tới 1,17 lần trên bản render sạch (chữ hoa có dấu chồng) và tới 1,68 lần trên bản scan nghiêng. Cần đo chiều cao vuông góc với góc nghiêng của chữ (từ hai cạnh bên của polygon) và so giữa các dòng cùng kiểu hoa/thường trước khi áp ngưỡng 1,15 / 1,4; kiểm tra lại các ngưỡng trên corpus.
