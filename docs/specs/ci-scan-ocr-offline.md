# Spec: CI backend chạy offline bộ test scan OCR

## Bối cảnh
Unit test luồng scan (`backend/src/modules/templates/scan/*.spec.ts`) và corpus test (`backend/test/scan-corpus/ocr-layout.corpus.spec.ts`, replay `analyze.json` đã commit, so với `baseline.json`) hiện chỉ chạy tay, nên thay đổi làm giảm điểm corpus vẫn lọt vào `main`. `npm test` trong `backend/` đã nhặt cả hai; không test nào cần secret hay gọi Azure (engine dùng `fetch` giả). Chỉ cần một workflow CI.

## Tiêu chí chấp nhận
- [ ] Mỗi PR và mỗi push lên `main` hoặc `developer`, workflow `backend-ci` chạy `npm ci`, `npm run typecheck`, `npm run lint`, `npm test` trong `backend/` trên Node 22; lệnh nào lỗi thì job đỏ; job quá 15 phút thì bị huỷ.
- [ ] Workflow không dùng secret hay biến môi trường Azure, không chạy `test:e2e` hay `e2e/`; quyền `contents: read`.
- [ ] Khi corpus giảm điểm so với `baseline.json`, job đỏ ở `npm test`.

## Ngoài phạm vi
Test gọi Azure thật (`test/scan-templates-live.e2e-spec.ts`, `e2e/`), `npm run test:e2e`, frontend, required check, cache `mongod`, bộ lọc `paths`.

## Thiết kế
- File mới: `.github/workflows/backend-ci.yml`. Không sửa file nào khác, không thêm thư viện.
- Test cần MongoDB dùng `mongodb-memory-server`, tự tải `mongod` khi chạy, không cần secret.

## Kiểm chứng
File cấu hình CI không có test đơn vị; bước "đỏ" là run trên GitHub.
1. Chạy cục bộ các lệnh trên trong `backend/` khi tạm bỏ `.env`: xanh.
2. Run đầu tiên trên GitHub: xanh.
3. Commit thử (không merge) nâng một giá trị trong `backend/test/fixtures/scan/baseline.json`: run đỏ; revert: xanh.

## Rủi ro và cách lùi
Tải `mongod` lỗi mạng làm job đỏ giả, hoặc treo tới khi hết 15 phút; chạy lại job. Lùi: xoá file workflow.

## Kế hoạch
1. Thêm workflow + spec, kiểm chứng mục 1, một commit.
