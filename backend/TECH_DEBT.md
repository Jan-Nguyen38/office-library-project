# TECH DEBT

Theo dõi tiến độ refactor backend sang kiến trúc trong [CLAUDE.md](CLAUDE.md)
(`controller → service → repository → schema`, Mongoose `.lean()`, không `any`).

Trạng thái: ✅ Đã xong · 🚧 Đang làm · ⏳ Chưa bắt đầu

## Tiến độ theo module

| Module | Trạng thái | Ngày | Ghi chú |
|---|---|---|---|
| `users` | ✅ Đã xong | 2026-12-04 | Xem chi tiết bên dưới |
| `auth` | ⏳ Chưa bắt đầu | | Đang gọi `UsersService` / `RefreshTokensService`; nhận kết quả lean từ `users` |
| `documents` | ⏳ Chưa bắt đầu | | |
| `templates` (gồm `scan/`) | ⏳ Chưa bắt đầu | | |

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

## Nợ kỹ thuật khác (phát hiện khi refactor `users`)

| Vị trí | Vấn đề | Mức độ |
|---|---|---|
| `nest-cli.json` | `npm run build` (SWC) không kiểm tra type, nên lỗi type chỉ lộ ra khi chạy `npx tsc --noEmit`. Nên thêm script `typecheck` và chạy trong CI | Trung bình |
| `src/modules/templates/templates.service.ts:65,71` | oxlint `no-misused-spread`: spread instance của class | Thấp |
| `src/modules/documents/documents.service.ts:62` | oxlint `no-misused-spread` | Thấp |
| `src/modules/templates/templates.service.ts:195` | Tham số `updateTemplateDto` không được dùng | Thấp |
| `src/core/transform.interceptor.ts:12` | Generic `T` không được dùng | Thấp |
