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

**2026-12-04 – đã triển khai (phương án B), chờ duyệt.**
- Đo trước: khi so với trung vị các dòng cùng kiểu chữ, tiêu đề thật (1,13–1,36 lần) và dòng cỡ thân bài (tới 1,18 lần) chồng lên nhau, nên ngưỡng 1,15 của spec sẽ biến "Điều 2. …" thành `<h2>`. Ngưỡng được duyệt là 1,25 / 1,4, không làm lớp "nhỏ hơn".
- Ghi hai mẫu tổng hợp (HTML hư cấu trong `scripts/scan-corpus/sources/`, chỉ biến thể `-scan`, 2 lần gọi Azure F0): `thong-bao-co-chu-scan` và `quy-che-noi-bo-scan`. Hai phát hiện trên các mẫu này làm thay đổi thiết kế:
  - Trung vị các dòng IN HOA bị chính tiêu đề kéo lên khi trang có ít dòng IN HOA cỡ thân bài (tiêu đề chương 17pt chỉ đo được 1,21 lần). Mốc giờ là trung vị các dòng **chữ thường**; theo mốc này tiêu đề đạt 1,17–1,47 lần, dòng thân bài tới 1,16 lần. Chỉ khi trang có dưới 3 dòng chữ thường thì dòng IN HOA mới được so với dòng IN HOA.
  - Để "cỡ thân bài đo được" chặn luật đoán "IN HOA gần đầu trang là tiêu đề" làm `don-xin-nghi-phep-scan` mất 1 điểm: tiêu đề 16pt của mẫu này chỉ đo được 1,13 lần. Giờ chỉ kết luận "thân bài" khi dưới 1,1 lần; vùng 1,1–1,25 là không xác định và luật hiện tại quyết định.
- `scan/size-class.ts` (`pageSizeClasses`), dùng trong `blockHtml`: lớn nhất → `<h1>`; lớn hơn → `<h2>` cho đề mục do engine gắn vai trò hoặc dòng IN HOA ngắn, không có điều kiện vị trí (tiêu đề chương nằm giữa trang, khoảng 46–48% chiều cao trang trên các mẫu); không áp dụng trong ô bảng bố cục và cho chữ căn phải.
- `render.ts` render thêm `sources/*.html` và nhận danh sách id; `expected.ts` sinh thêm kỳ vọng cho các nguồn, cỡ chữ lấy từ `font-size` ghi trực tiếp.
- Corpus: `quy-che-noi-bo-scan` cỡ chữ 13 → 15/18 (`QUY CHẾ` thành `<h1>`, `CHƯƠNG II` thành `<h2>`), `thong-bao-co-chu-scan` 11 → 13/17 (`KẾ HOẠCH TỔ CHỨC` thành `<h2>`, `LƯU Ý CHUNG` không còn là `<h2>`). 15 mẫu cũ không đổi; không mẫu nào giảm điểm.
- Còn trượt: `THÔNG BÁO` 20pt đo được 1,37 lần (dấu làm `KẾ HOẠCH TỔ CHỨC` 17pt đo được 1,35 lần), nên ra `<h2>` chứ không phải `<h1>`; `CHƯƠNG I` bị engine gộp với dòng phụ đề phía trên (FR-L1 không tách dòng chữ thường đứng trước dòng IN HOA). Các chỗ trượt khác là các đoạn một dòng bị engine gộp thành một khối, giống ở các mẫu gốc.
- Test: `size-class.spec.ts` (9).
- **Cần kiểm tra lại khi có scan thật:** các ngưỡng 1,1 / 1,25 / 1,4 và tỉ lệ 0,93–0,97 giữa dòng IN HOA cỡ thân bài và trung vị dòng chữ thường.
