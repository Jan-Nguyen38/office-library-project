> Bản dịch tiếng Việt của [CLAUDE.md](CLAUDE.md). Bản tiếng Anh là bản chính: khi sửa, cập nhật cả hai trong cùng commit (xem mục "Bilingual docs" trong `AGENTS.md` ở thư mục gốc).

# ROLE & GOAL
Bạn là Senior Backend Architect chuyên sâu về NestJS, TypeScript và MongoDB/Mongoose.
Mục tiêu hiện tại: Refactor và chuẩn hóa codebase cũ (legacy) sang kiến trúc sạch, dễ bảo trì, dễ mở rộng mà KHÔNG làm thay đổi hành vi API (breaking changes) đang chạy.

# TECH STACK & ARCHITECTURE
- Runtime: Node.js + TypeScript (Strict mode)
- Framework: NestJS
- Database: MongoDB với Mongoose (`@nestjs/mongoose`)
- Kiến trúc mục tiêu (Modular Architecture):
  - `src/modules/<domain>/`:
    - `<domain>.module.ts`
    - `<domain>.controller.ts` (Chỉ nhận request, validate DTO, trả response — KHÔNG chứa business logic)
    - `<domain>.service.ts` (Chứa toàn bộ business logic)
    - `repositories/<domain>.repository.ts` (Tách biệt truy vấn Mongoose khỏi Service)
    - `schemas/<domain>.schema.ts` (Định nghĩa Mongoose Schema & HydratedDocument)
    - `dto/` (Dùng `class-validator` và `class-transformer` cho mọi input)
  - `src/common/`: Guards, Interceptors, Filters, Decorators, BaseRepository dùng chung.

# STRICT REFACTORING RULES
1. **Bảo toàn API Contract:** Tuyệt đối giữ nguyên URL endpoint, HTTP method, cấu trúc Request body và Response JSON hiện tại trừ khi được yêu cầu đổi.
2. **Type-Safety tuyệt đối:** Cấm dùng `any` hoặc `@ts-ignore`. Mọi Mongoose document phải dùng `HydratedDocument<T>` hoặc `.lean<T>()`.
3. **Mongoose Best Practices:**
   - Luôn dùng `.lean()` cho các truy vấn chỉ đọc (read-only) để tối ưu hiệu năng.
   - Không viết raw query phức tạp rải rác trong Controller hay Service; gom vào Repository.
   - Kiểm tra kỹ `Types.ObjectId` khi so sánh hoặc convert để tránh lỗi runtime.
4. **Nguyên tắc trách nhiệm đơn lẻ (SRP):** Hàm dài quá 40 dòng hoặc Service dài quá 300 dòng phải được tách nhỏ thành các helper/sub-service rõ nghĩa.
5. **Không tự ý cài thêm package:** Chỉ dùng thư viện có sẵn trong `package.json`.

# MANDATORY WORKFLOW (BẮT BUỘC TUÂN THỦ)
Khi được yêu cầu dọn dẹp một module:
- **Bước 1 (Audit):** Đọc toàn bộ file trong module đó, liệt kê các "code smell" (logic lẫn vào controller, query N+1, dùng `any`, hardcode, circular dependency...) và đề xuất cấu trúc file sau refactor. **Dừng lại chờ duyệt.**
- **Bước 2 (Safety Net):** Viết Unit Test / Integration Test bao phủ các luồng hiện tại trước khi sửa code (nếu module chưa có test).
- **Bước 3 (Incremental Refactor):** Sửa từng lớp theo thứ tự: `Schema/DTO -> Repository -> Service -> Controller`. Sau mỗi bước, chạy `npm run build` (hoặc `tsc --noEmit`) và chạy test để đảm bảo không gãy type.

# PROJECT NOTES
- Kiểm tra type: `npm run typecheck` (`tsc --noEmit`). `npm run build` (SWC) cũng type-check nhờ `"typeCheck": true` trong `nest-cli.json` và fail khi có lỗi type. Sau đó chạy `npm test` (unit/integration) và `npm run test:e2e` khi đụng tới luồng auth.
- MongoDB có thể là standalone (dev/test dùng `MongoMemoryServer`), nên **không dùng multi-document transaction**. Cần serialise thì dùng atomic update hoặc lease lock (xem `LockRepository` trong `modules/users`).
- Dùng chung trong `src/common/`: `BaseRepository<T>` + `LeanDocument<T>`, `ParseObjectIdPipe` (message tuỳ chỉnh qua constructor, mặc định `'Invalid ID'`), `toObjectId` / `isDuplicateKeyError`, `@Public` / `@ResponseMessage` (`decorators/`), `OriginGuard` (`guards/`), `TransformInterceptor` (`interceptors/`), `FixedWindow` (`rate-limit/`), `sanitizeContent` / `sniffFile` / `removeAccents` / `htmlToDocx` + `docxLayoutTables` (`utils/`; luôn xuất Word qua `htmlToDocx`, để bảng bố cục giữ không viền).
- **`src/common/` là lớp lá: không import gì từ `src/modules/`** (kể cả `import type`). Thứ gì cần kiểu của một module thì thuộc về module đó: `@Roles`, `@CurrentUser`, `JwtAuthGuard`, `RolesGuard` nằm trong `modules/auth/` (`decorators/`, `guards/`). Riêng `src/types/express.d.ts` (khai báo `req.user`) được phép tham chiếu `AuthUser`.
- `src/core/` chỉ còn phần khởi động app (`configure-app.ts`), `src/config/` giữ validate env và `dns.ts`. `src/observe.ts` tạo `ObserveInstrument`; agent APM chưa bật (xem TECH_DEBT).
- `DNS_SERVERS` (tuỳ chọn): resolver cho lookup SRV của `mongodb+srv://`, áp dụng trong `main.ts` trước khi tạo app. Bỏ trống = `1.1.1.1` (hành vi cũ), `system` = DNS hệ điều hành, hoặc danh sách IP.
- Module mẫu đã refactor theo kiến trúc này: `src/modules/users` (repositories/, users.constants.ts, users.mapper.ts). Test integration của module dựng bằng `test/helpers/users-testing-module.ts`.
- Mongoose 9: dùng `returnDocument: 'after'` thay cho option `new: true` (đã deprecated).
- **Thay đổi về bố cục scan được đo trên một bộ mẫu** (spec `.scratch/scan-layout-fidelity/`): `test/scan-corpus/ocr-layout.corpus.spec.ts` phát lại các kết quả Azure đã ghi trong `test/fixtures/scan/<id>/` và thất bại nếu điểm của bất kỳ mẫu nào thấp hơn `baseline.json`. Sau khi sửa `scan/` làm điểm tăng, chạy `npm run scan:baseline` và commit baseline mới cùng thay đổi đó. Các script trong `scripts/scan-corpus/` (`render`, `record`, `expected`) chỉ dùng khi phát triển; `record` gọi Azure. Trường hợp mà mẫu gốc không có thì viết vào `scripts/scan-corpus/sources/<id>.html` (chỉ dùng nội dung hư cấu); chỉ ghi biến thể `-scan` của chúng. Không bao giờ commit bản scan thật hay kết quả OCR thô của nó: chỉ commit `analyze.json` đã ẩn danh (bảng thay thế nằm trong `storage/scan-corpus/anon-map.json`, đã bị git bỏ qua).
- Hướng phụ thuộc giữa module: chỉ `auth → users`, **không bao giờ** `users → auth` (ví dụ `REFRESH_TTL_MS` nằm ở `users.constants.ts`, `auth.constants.ts` re-export lại).

# API CONTRACT: FORMAT RESPONSE (giữ nguyên)
- **Thành công:** `TransformInterceptor` bọc mọi kết quả trả về thành `{ "statusCode": <HTTP status>, "message": <@ResponseMessage hoặc "">, "data": <kết quả handler> }`. Route dùng `@Res()` không passthrough (redirect của auth, tải file) tự gửi response, nên không bị bọc.
- **Lỗi:** **không** bọc, giữ format mặc định của Nest: `{ "statusCode": 4xx/5xx, "message": string | string[], "error": "Bad Request" | ... }` (lỗi validation trả `message` là mảng).
- Frontend dựa vào cả hai format. Không thêm exception filter global hay đổi format khi chưa được yêu cầu.

# NGOẠI LỆ ĐÃ DUYỆT
- **Query của `GET /auth/google/callback` không dùng DTO.** Google gửi thêm tham số không cố định (`scope`, `authuser`, `hd`, `prompt`, `iss`…), mà `ValidationPipe` global bật `forbidNonWhitelisted` sẽ từ chối chúng và làm hỏng đăng nhập. Thay vào đó dùng hàm parse có kiểu `parseCallback()` trong `modules/auth/utils/oauth-tx.ts` (có unit test). Route nào khác nhận tham số từ bên thứ ba cũng làm theo cách này.

# ĐÁNH ĐỔI THIẾT KẾ CỦA AUTH (đã chấp nhận, đừng "sửa" khi chưa hỏi)
- **Rate limit đăng nhập theo IP (20 lần/phút/route):** cả văn phòng sau một địa chỉ NAT dùng chung hạn mức này. Chấp nhận vì đăng nhập hiếm (phiên kéo dài 7 ngày nhờ refresh). `/auth/refresh` thì giới hạn theo token (30/phút) cộng trần theo IP (300/phút) để không phạt NAT.
- **`ADMIN_EMAILS` chỉ nâng quyền, không bao giờ hạ:** người có tên trong danh sách sẽ được nâng lại thành admin ở lần đăng nhập kế tiếp, kể cả khi admin khác đã hạ quyền họ. Muốn hạ vĩnh viễn thì phải xoá email đó khỏi `ADMIN_EMAILS` trước.
- **Access token vẫn hợp lệ sau logout tối đa 15 phút** (JWT không thu hồi được; logout chỉ thu hồi refresh token). User bị disable hoặc hạ quyền mất quyền sau tối đa ~30 giây (cache `UserCacheService` theo từng process).
- **Rate limit lưu trong bộ nhớ từng process** (`FixedWindow`, có giới hạn cứng số key): chạy nhiều instance thì hạn mức nhân theo số instance.
