# 03 – FR-L1 xuống dòng

Status: ready-for-agent
Type: task
Blocked by: 02
Spec: [../spec.vi.md](../spec.vi.md) §5 FR-L1
Bản tiếng Anh: [03-line-breaks.md](03-line-breaks.md)

## Nội dung
Khối căn giữa/căn phải (và tiêu đề, phần đầu giấy, khối ký tên) giữ xuống dòng bằng `<br>`; đoạn thân bài vẫn nối dòng như hiện tại.

## Hoàn thành khi
- Điểm của thuộc tính liên quan tăng và không mẫu nào bị giảm điểm; baseline được tạo lại trong cùng commit.
- `npm run typecheck`, `npm run build`, `npm test`, `npm run test:e2e` đều pass.

## Comments

**2026-12-04 – đã làm xong, chờ duyệt.**
- `scan/layout-rules.ts` (không phụ thuộc engine): `alignOf` (chuyển từ mapper, kết quả không đổi), `contentRange`, `isWrapped`, `splitMerged`, `keptLines`. `scan/vn-admin.ts`: `isNationalName`/`isMotto` (chuyển từ post-processor).
- Khác với kế hoạch đã duyệt, có số liệu chứng minh: luật tách theo tỉ lệ chiều cao dòng ≥ 1,15 được thay bằng "dòng IN HOA nối tiếp bằng dòng chữ thường trong khối tiêu đề/đề mục" (xem spec FR-L1). Luật chiều cao đã tách nhầm quốc hiệu khỏi tiêu ngữ ở `don-xin-nghi-phep`.
- Corpus so với baseline trước (không mẫu nào giảm; đã ghi lại baseline): `lines` đạt tối đa ở cả 14 mẫu gốc; bao-cao +1 có mặt +2 căn lề +1 số dòng +1 cỡ chữ; don-xin +1 có mặt +1 căn lề +2 số dòng +1 cỡ chữ; bao-gia, hop-dong, thu-moi mỗi mẫu +1 số dòng; NVQS số dòng 4 → 6/9.
- Để lại cho ticket sau: NVQS "HIỆU TRƯỞNG…" và "Căn cứ…" vẫn là một khối có `<br>` (cùng kiểu đổi hoa/thường, nhưng Azure đánh dấu là đoạn thường; không có styleFont thì không thấy được đậm/nghiêng); chữ con dấu trong khối ký tên (ticket 04); căn lề theo cột của phần đầu giấy (ticket 05).
