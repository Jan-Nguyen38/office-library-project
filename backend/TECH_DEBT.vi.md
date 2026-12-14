> Bản dịch tiếng Việt của [TECH_DEBT.md](TECH_DEBT.md). Bản tiếng Anh là bản chính: khi sửa, cập nhật cả hai.

# TECH DEBT

Theo dõi tiến độ refactor backend sang kiến trúc trong [CLAUDE.vi.md](CLAUDE.vi.md)
(`controller → service → repository → schema`, Mongoose `.lean()`, không `any`).

Trạng thái: ✅ Đã xong · 🚧 Đang làm · ⏳ Chưa bắt đầu

## Tiến độ theo module

| Module | Trạng thái | Ngày | Ghi chú |
|---|---|---|---|
| `users` | ✅ Đã xong | 2026-12-04 | Xem chi tiết bên dưới |
| `auth` | ✅ Đã xong | 2026-12-04 | Xem chi tiết bên dưới |
| Lớp `common` (hạ tầng dùng chung) | ✅ Đã xong | 2026-12-04 | Xem chi tiết bên dưới |
| `documents` | ⏳ Chưa bắt đầu | | |
| `templates` (gồm `scan/`) | 🚧 Đang làm | 2026-12-04 | Giữ bố cục bản scan: xong ticket 01–07, xem bên dưới |

## ✅ `users` (xong ngày 2026-12-04)

**Đã làm**
- Tách toàn bộ query Mongoose sang `repositories/` (`UserRepository`, `RefreshTokenRepository`, `LockRepository`); service không còn inject `Model`.
- Mọi truy vấn chỉ đọc đều dùng `.lean<T>()`; đổi `new: true` (đã deprecated) sang `returnDocument: 'after'`.
- Bỏ các giá trị viết cứng, chuyển vào `users.constants.ts`; `toAuthUser` chuyển sang `users.mapper.ts` (vẫn re-export từ `users.service.ts`).
- Kiểm tra `:id` bằng `ParseObjectIdPipe` dùng chung (`src/common/pipes`).
- Tách `RefreshTokensService.rotateOnce` thành `issueNext` và `shareRecentRotation`.
- **Sửa race condition "admin cuối cùng":** hai request hạ quyền chạy song song từng có thể để hệ thống không còn admin nào. Giờ các thay đổi có thể làm mất quyền admin được xếp hàng bằng lease lock atomic (collection `locks`), vì MongoDB standalone không có transaction.
- Có test (integration với mongodb-memory-server): `users.service.spec.ts`, `refresh-tokens.service.spec.ts`, `users.controller.spec.ts` (contract HTTP), `parse-object-id.pipe.spec.ts`.

**Thay đổi hành vi đã được duyệt**
- Request phải chờ lock quá 5 giây nhận 409 `'Another admin change is in progress, please try again'`.
- `findByProvider` / `findByEmail` / `recordLogin` / `create` trả về object lean thay vì Mongoose document.
- Gọi thẳng `UsersService.update()` với id sai định dạng ném 404; qua HTTP vẫn trả 400 `'Invalid user ID'` (do pipe chặn trước).

**Việc còn lại / theo dõi thêm**
- `LockRepository` + `Lock` schema đang nằm trong `users`. Nếu module khác cần lock, chuyển vào `src/common`.
- `UserCacheService` xoá toàn bộ cache khi đầy 5.000 mục; cache theo từng process, nên đổi role/status trên một instance khác có thể trễ tối đa 30 giây.

## ✅ `auth` (xong ngày 2026-12-04)

**Đã làm**
- Controller chỉ đọc cookie/query, gọi service, set cookie và redirect. Luồng OAuth (kiểm tra `state`, `oauth_tx`, đổi code với Google) chuyển sang `OAuthFlowService`; `AuthService.completeLogin` tách thành `loginExisting` / `registerNew` / `issueSession`.
- `cookies.ts` tách thành `auth.constants.ts` (hằng số) và `AuthCookiesService` (cờ `secure` lấy qua `ConfigService`); `cookies.ts` chỉ còn re-export.
- Cấu trúc thư mục mới: `utils/` (`safe-next`, `oauth-tx` với `parseCallback`), `policies/email-domain.ts`, `strategies/jwt.strategy.ts`.
- Bỏ `any` ngầm trên `req.user`: `src/types/express.d.ts` mở rộng `Express.User` thành `AuthUser`; `RolesGuard` và `@CurrentUser()` đã có kiểu.
- Gỡ phụ thuộc `users → auth`: `REFRESH_TTL_MS` chuyển sang `users.constants.ts`.
- Bỏ trùng lặp: `isDuplicateKey` → `isDuplicateKeyError` (common); JWT secret/thuật toán dùng chung `JWT_ALGORITHM`.
- **B1:** `FixedWindow` có giới hạn cứng số key (xoá window hết hạn trước, rồi window cũ nhất); `/auth/refresh` có thêm trần 300 request/phút/IP.
- **B2:** lỗi bất ngờ trong callback (DB lỗi, user biến mất giữa chừng) redirect về `/login?error=server` thay vì trả JSON.
- Test mới: `auth.service.spec`, `oauth-flow.service.spec`, `auth-cookies.service.spec`, `rate-limit.guard.spec`, `oauth-tx.spec`, `safe-next.spec`, `email-domain.spec`, `fixed-window.spec`; thêm một ca e2e cho `error=server`.

**Đánh đổi đã chấp nhận** (chi tiết trong [CLAUDE.vi.md](CLAUDE.vi.md#đánh-đổi-thiết-kế-của-auth-đã-chấp-nhận-đừng-sửa-khi-chưa-hỏi))
- B3: rate limit đăng nhập theo IP, nên một văn phòng sau NAT dùng chung 20 lần/phút.
- B4: `ADMIN_EMAILS` chỉ nâng quyền; admin khác không hạ vĩnh viễn được người có tên trong danh sách.
- B5: access token còn hiệu lực tối đa 15 phút sau logout; disable/hạ quyền có hiệu lực sau tối đa ~30 giây.

**Việc còn lại / theo dõi thêm**
- B6: cookie chỉ có `Secure` khi `NODE_ENV=production`. Nên kiểm tra biến này trong quy trình deploy, hoặc thêm biến `COOKIE_SECURE` tường minh.
- B7: rate limit trong bộ nhớ từng process; khi chạy nhiều instance cần chuyển sang kho chung (ví dụ Redis).

## ✅ Lớp `common` (xong ngày 2026-12-04)

**Đã làm**
- Gom hạ tầng dùng chung vào `src/common/`: `decorators/` (`@Public`, `@ResponseMessage`), `guards/origin.guard.ts`, `interceptors/transform.interceptor.ts`, `rate-limit/fixed-window.ts`, `utils/` (`sanitize-html.ts`, `file-type.ts`, `text.ts`). Xoá hẳn `src/decorator/` và `src/helpers/`, sửa thẳng 19 dòng import (không để re-export).
- `@Roles`, `@CurrentUser` chuyển vào `modules/auth/decorators/`; `common/` là lớp lá, không import từ `modules/`.
- `TransformInterceptor`: bỏ `data: any` và generic `T` thừa (kiểu `ApiResponse<T>`), format response giữ nguyên.
- `app.module.ts`: dọn import, `APP_GUARD`/`APP_INTERCEPTOR` lấy từ `@nestjs/core`, bỏ `dns.setServers` ở cấp module. `createObserveModule()` tách sang `src/observe.ts`.
- `dns.setServers` chuyển sang `main.ts`, đọc `DNS_SERVERS` (mặc định `1.1.1.1` như cũ, `system` để dùng DNS hệ điều hành). Thêm `PORT`, `TRUST_PROXY`, `DNS_SERVERS` (đều tuỳ chọn) vào bước validate env.
- `nest-cli.json`: `"typeCheck": true`, nên `npm run build` fail khi có lỗi type; thêm script `npm run typecheck`.
- Unit test chạy trong cùng môi trường Jest với e2e (`test/helpers/node-environment.cjs`) để test được sanitize-html thật.
- Test mới: `sanitize-html`, `text` (`removeAccents`), `transform.interceptor`, `origin.guard`, các decorator, `config/dns`.

**Việc còn lại / theo dõi thêm**
- Sanitizer giữ nguyên `target`/`rel` của thẻ `<a>` như người dùng gửi, không ép `rel="noopener noreferrer"` (đã ghi lại bằng test). Trình duyệt hiện đại tự hiểu `noopener` với `target="_blank"`; nếu cần hỗ trợ trình duyệt cũ thì thêm `transformTags`.
- `@nestjs/observe`: chỉ `ObserveInstrument` được nối vào `main.ts`; `ObserveModule.forRoot()` chưa có trong `imports` nên agent APM không ghi và không gửi telemetry. Bật nó là quyết định gửi dữ liệu ra dịch vụ ngoài (cần `OBSERVE_APP_KEY` / `OBSERVE_APP_SECRET`, nên kèm `enabled` theo môi trường).
- `PORT` vẫn đọc qua `process.env` trong `main.ts` (trước khi có `ConfigService`), nhưng giờ đã được validate.

## 🚧 Giữ bố cục bản scan (spec `.scratch/scan-layout-fidelity/`)

| Ticket | Trạng thái | Ngày |
|---|---|---|
| 01 Bộ công cụ đánh giá và baseline | ✅ Đã xong | 2026-12-04 |
| 02 Hình học không phụ thuộc engine | ✅ Đã xong | 2026-12-04 |
| 03 FR-L1 xuống dòng | ✅ Đã xong | 2026-12-04 |
| 04 FR-L4 lọc chữ con dấu + droppedText | ✅ Đã xong | 2026-12-04 |
| 05 FR-L2 bảng bố cục + vòng lưu–đọc Word | ✅ Đã xong | 2026-12-04 |
| 06 FR-L3 phần đầu giấy và khối ký tên theo Nghị định 30 | ✅ Đã xong | 2026-12-04 |
| 07 FR-L5 loại cỡ chữ tương đối | ✅ Xong | 2026-12-04 |
| 08 Chỗ trống từ giấy đã điền (tuỳ chọn, làm sau) | ⏳ Chưa bắt đầu | |

**Ticket 01 đã xong**
- 15 mẫu đã ghi trong `test/fixtures/scan/` (14 bản render từ mẫu gốc, 1 bản scan thật đã ẩn danh); `ocr-layout.corpus.spec.ts` thất bại nếu điểm của bất kỳ mẫu nào thấp hơn `baseline.json`.
- Tách `docxToHtml` khỏi `TemplatesService` (`templates/docx-to-html.ts`); engine Azure có thêm `analyzeAll`/`analyzeRange` và hàm thuần `pagesFromChunks`. Hành vi không đổi.
- Baseline của bản scan NVQS: có mặt 20/21, căn lề 16/21, số dòng 4/9, cỡ chữ 7/8, cột 0/12, không nhiễu 0/3, CER 0,0706.
- Dữ liệu cá nhân: tên thật còn sót trong `azure-layout.mapper.spec.ts` đã được thay bằng tên giả cùng độ dài (vẫn còn trong lịch sử git cũ).

**Còn lại / cần theo dõi**
- Ngưỡng của FR-L4 (0,78, điều kiện cụm) lấy từ một bản scan thật; cần kiểm tra lại khi nhóm bổ sung bản scan thật.
- Ngưỡng của FR-L3 (khối ký tên từ 40% chiều rộng, thân bài trong khoảng 30%) và cột trái "Nơi nhận" mới chỉ đo trên NVQS (không có "Nơi nhận") cùng unit test; cần kiểm lại với công văn, quyết định thật.
- Ngưỡng của FR-L5 (1,1 / 1,25 / 1,4 so với trung vị dòng chữ thường) lấy từ các bản render mẫu gốc và hai mẫu tổng hợp; cần kiểm tra lại trên scan thật. Giới hạn đã biết: dấu làm chiều cao chữ IN HOA dao động khoảng 15%, nên tiêu đề IN HOA 20pt có thể ra `<h2>` (spec FR-L5).
- Corpus có 17 mẫu: 14 bản render mẫu gốc, 2 nguồn tổng hợp (`scripts/scan-corpus/sources/`, FR-L5) và 1 bản scan thật đã ẩn danh.
- Các mẫu gốc đã đạt điểm cao nên chủ yếu dùng để chống thụt lùi; nhóm sẽ bổ sung thêm 5–10 bản scan thật.

## Nợ kỹ thuật khác (phát hiện khi refactor `users`, `auth` và `common`)

| Vị trí | Vấn đề | Mức độ |
|---|---|---|
| CI | Chưa có pipeline chạy `npm run typecheck`, `npm test`, `npm run test:e2e` cho mỗi PR | Trung bình |
| `src/modules/templates/templates.service.ts:32,38` | oxlint `no-misused-spread`: spread instance của class | Thấp |
| `src/modules/documents/documents.service.ts:62` | oxlint `no-misused-spread` | Thấp |
| `src/modules/templates/templates.service.ts:157` | Tham số `updateTemplateDto` không được dùng | Thấp |
