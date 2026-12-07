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

**2026-12-04 – đã làm xong (05a + 05b), chờ duyệt.**
- 05a: `scan/layout-table.ts` (`withLayoutTables`): gom hàng khi chồng lấn chiều cao 50%, hàng bố cục khi khoảng cách ≥ 2% (đã duyệt đổi từ 5%) và mỗi ô rộng ≤ 60%, gộp lưới theo điểm bắt đầu cột, khối đứng riêng nằm giữa các hàng lưới được đưa vào cột của nó. `lineMajorityAlign` trong `layout-rules.ts`. Post-processor xuất `<table class="layout">` với `colwidth` ở từng ô; căn lề và nhận biết đoạn tự xuống dòng đo theo cột; luật "IN HOA ở đầu trang → `<h2>`" tắt trong ô. Sanitizer của backend chỉ cho phép `class="layout"` trên bảng. Frontend: extension Tiptap `LayoutTable` (attribute + node view) ở cả hai editor, CSS không viền, viền nét đứt chỉ trong editor.
- 05b: khai báo `jszip` là dependency trực tiếp (đã cài sẵn, 3.10.2; một dòng trong package.json và lockfile). `common/utils/docx.ts`: `htmlToDocx` ghi viền nil cho bảng bố cục (lưu mẫu từ scan và xuất Word tài liệu giờ đều dùng nó); `docxLayoutTables` + `docxToHtml` đọc lại thành `class="layout"`. Bản xuất cũ và mẫu Word không bị ảnh hưởng.
- Corpus: NVQS cột 0 → 10/12, căn lề 16 → 18/21; các mẫu gốc không đổi; không mẫu nào giảm; đã ghi lại baseline. 2 điểm cột còn lại là khối ký tên (ticket 06).
- Test: `layout-table.spec.ts` (9 test), sanitizer, `docx.spec.ts` (5 test), vòng lưu–đọc docx; e2e: scan → bản nháp → lưu .docx → nội dung vẫn là bảng bố cục. Nhóm e2e "security and limits" giờ bắt đầu ở một phút mới (suite đã chạm giới hạn 10 lượt scan/phút).
