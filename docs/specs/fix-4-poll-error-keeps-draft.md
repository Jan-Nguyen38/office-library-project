# Spec: Fix #4 - một lần poll lỗi xoá bản nháp OCR đang chạy

## Bối cảnh
`frontend/src/components/scan-template-form.tsx:83-86`: mọi lỗi của `sendRequest` trong effect poll (dòng 76-93) đều `setDraft(null)` -> `draftId` thành undefined -> cleanup của effect dòng 96-111 gọi `leave()` (dòng 103, 109) -> `discardDraft` (dòng 40-41) gửi `DELETE /api/templates/scan/:id` -> server huỷ OCR, xoá bản nháp. Một 502 lúc deploy hay mạng chập chờn là mất việc của admin.
Dữ kiện: `sendRequest` (`frontend/src/utils/api.ts:57-62`) ném `ApiError` có `status` (HTTP); lỗi mạng ném `TypeError` (không có status). Backend `ScanDraftsService.load` (`backend/src/modules/templates/scan/scan-drafts.service.ts:273-283`) trả 404 "Không tìm thấy bản nháp" khi id sai, không có meta, khác chủ, hoặc đã bị sweep 24 h (dòng 298-300). OCR lỗi thì trả 200 với `status: 'failed'` (dòng 206-214, 301-303); nhánh này đã ổn: poll dừng vì `processing` false, UI hiện Alert "Thử lại / Chọn file khác" (dòng 148-161), không thuộc phạm vi.

## Tiêu chí chấp nhận (mỗi dòng = ít nhất 1 test)
- [x] GET trạng thái trả 502 (hoặc lỗi mạng `route.abort()`) một lần rồi `processing` rồi `ready`: không có request DELETE, UI vẫn ở "đang xử lý" (nút Hủy, thanh tiến độ), cuối cùng mở màn review (nút "Lưu mẫu").
- [x] GET trả 404: hiện `message.error` với nội dung server, quay về ô tải file, không còn GET poll nào sau đó.
- [x] N = 20 lỗi tạm thời liên tiếp (~30 s với POLL_MS 1500): giữ hành vi cũ, tức hiện `message.error` như code cũ (message của lỗi, hoặc "Mất kết nối khi chờ nhận dạng" khi lỗi không có message), quay về ô tải file, bỏ bản nháp (có DELETE), dừng poll (không thêm GET).
- [x] 19×502, 200 `processing`, 19×502, 200 `ready`: không DELETE, đúng 40 GET, mở màn review (poll thành công reset bộ đếm; không reset thì dừng ở lỗi thứ 20).
- [x] Trong lúc đang có lỗi tạm thời, bấm Hủy vẫn gửi DELETE như cũ (không hồi quy FR-13).

## Ngoài phạm vi
Nhánh `failed`; 401 (đã do `fetchWithSession` chuyển về /login); backoff/giãn nhịp poll; thông báo "đang thử kết nối lại"; sửa backend; `discardDraft` khi rời trang.

## Thiết kế
- Dùng lại: `ApiError.status` (`frontend/src/utils/api.ts`), Playwright + `global-setup.ts` + `playwright.config.ts` trong `e2e/`.
- File sẽ sửa: `frontend/src/components/scan-template-form.tsx` (bộ đếm lỗi trong closure của effect poll, ~10 dòng; 404 hoặc đủ N -> xử lý như code cũ (`message.error` + `setDraft(null)`); lỗi khác chỉ đếm; 404 vẫn gửi DELETE thừa vô hại như cũ).
- File mới: `e2e/tests/scan-poll-errors.spec.ts`. Không thêm vào `scan-ocr.spec.ts` vì file đó gọi Azure thật và chỉ chạy theo yêu cầu; file mới giả lập toàn bộ `/api/templates/scan*` bằng `page.route` (POST trả draft `processing`, GET theo kịch bản, DELETE được ghi lại) nên không gọi Azure.
- Cách test, đã khảo sát:
  (a) **Chọn** Playwright `page.route`: thư viện có sẵn, kiểm đúng hành vi thật (React effect + DELETE). Đánh đổi: cần backend chạy + MongoDB (global-setup đọc admin qua `backend/scripts/e2e-session.ts`; `/templates/new` gọi server-side `/templates/scan/enabled`, không chặn được bằng `page.route`) và backend phải có cấu hình Azure để tab "Từ bản scan" hiện (`enabled` = engine khác null, dòng 94-96), nhưng không có request Azure nào. Chậm (~5-10 s/test, POLL_MS 1500; test N = 20 lỗi ~30 s). Chỉ chạy cục bộ, như các test e2e có sẵn.
  (b) Hàm thuần + `node --test`: Node v22.23.3 chạy được `.ts` trực tiếp (đã thử), nhưng chỉ có 1 chỗ dùng -> vi phạm quy tắc "tách hàm khi ≥2 chỗ dùng", và không kiểm được chuỗi setDraft -> cleanup -> DELETE (chính là bug). Loại.
  (c) Thêm Vitest/RTL vào frontend: thư viện mới, ngoài plan. Loại.
- API/schema/migration: không. Thư viện mới: không.

## Rủi ro và cách lùi
Test e2e phụ thuộc text UI và hình dạng envelope `{statusCode,message,data}`/`IScanDraft` giả lập: lấy theo `frontend/src/types` và `scan-ocr.spec.ts`. Không chạy được trong CI không có MongoDB/.env. Lùi: revert 1 commit sửa form.

## Kế hoạch bước nhỏ
1. Test (TDD, đỏ): `e2e/tests/scan-poll-errors.spec.ts`, 5 tiêu chí trên (~150 dòng). Chạy `cd e2e && npx playwright test scan-poll-errors`, xác nhận đỏ đúng chỗ.
2. Sửa `scan-template-form.tsx` (<30 dòng) cho xanh; chạy e2e + `npm run lint`, `npm run build` trong frontend.
