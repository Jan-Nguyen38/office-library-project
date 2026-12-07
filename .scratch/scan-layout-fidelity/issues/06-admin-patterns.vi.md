# 06 – FR-L3 mẫu văn bản hành chính

Status: ready-for-agent
Type: task
Blocked by: 05
Spec: [../spec.vi.md](../spec.vi.md) §5 FR-L3
Bản tiếng Anh: [06-admin-patterns.md](06-admin-patterns.md)

## Nội dung
Khi tìm thấy quốc hiệu: phần đầu giấy cơ quan/quốc hiệu thành một hàng bố cục 2 cột; khối ký tên (`TL.`, `KT.`, `Q.`, `TM.`, chức danh viết hoa) ở cột phải, căn giữa. Quốc hiệu và tiêu ngữ vẫn in đậm.

## Hoàn thành khi
- Điểm của thuộc tính liên quan tăng và không mẫu nào bị giảm điểm; baseline được tạo lại trong cùng commit.
- `npm run typecheck`, `npm run build`, `npm test`, `npm run test:e2e` đều pass.

## Comments

**2026-12-04 – đã làm xong, chờ duyệt.**
- `scan/vn-admin-layout.ts`: `withSignatureTable` (chạy trước FR-L2) và `withCentredHeader`; `isSignatureTitle` trong `vn-admin.ts`. Ô của bảng bố cục giờ chứa được nhiều khối và một căn lề bắt buộc tuỳ chọn (`LayoutCell`).
- Phát hiện khi viết test và đã sửa: khối ký tên gần lề phải bị FR-L1 tách đôi (dòng rộng nhất "căn phải", các dòng khác "căn trái"), khiến "TL. …" nằm ngoài bảng. FR-L1 giờ yêu cầu thêm tâm ngang của hai dòng lệch nhau quá 10% chiều rộng; FR-L3 gom cả các khối chức danh xếp ngay trên chức danh cuối cùng.
- Corpus: NVQS cột 10 → 12/12, căn lề 18 → 20/21; các mẫu gốc không đổi; không mẫu nào giảm; đã ghi lại baseline.
- Test: `vn-admin-layout.spec.ts` (10 test), một test chống thụt lùi cho FR-L1; e2e của FR-L2 giờ kỳ vọng hàng phần đầu giấy căn giữa.
- **Cần kiểm lại khi có thêm bản scan thật:** ngưỡng 40% (khối ký tên ở phần phải) và 30% (phần thân bài), cùng luật "Nơi nhận", mới chỉ đo trên NVQS (không có "Nơi nhận") và unit test. Cần đo lại ngay khi có công văn hoặc quyết định thật có "Nơi nhận" trong `test/fixtures/scan/`.
