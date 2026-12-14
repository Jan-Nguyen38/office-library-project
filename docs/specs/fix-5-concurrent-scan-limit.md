# Spec: Fix #5 - giới hạn scan đồng thời bị vượt

## Bối cảnh
`backend/src/modules/templates/scan/scan-drafts.service.ts` `create()` kiểm `running.size >= MAX_CONCURRENT_SCANS` (dòng 117) nhưng chỉ `running.set` ở dòng 141, sau 3 lần await (mkdir 137, writeFile 138, save 139). Với ảnh, mọi request song song chạy đồng bộ tới dòng 137 trước khi có ai set, nên cả N request đều qua được kiểm tra. `running` còn được dùng ở: 107 (destroy abort tất cả), 157 (remove), 216 (process `finally` delete), 299 (sweep). Ngoài dòng 117, không chỗ nào khác đọc `size`.

## Tiêu chí chấp nhận (mỗi dòng = ít nhất 1 test)
- [ ] Khi gọi 5 lần `create()` song song (engine giả treo tới khi abort) và còn 3 chỗ trống, đúng 3 lần thành công, 2 lần bị `ServiceUnavailableException` (503).
- [ ] Khi setup bị lỗi (writeFile file `source*` ném lỗi), `create()` ném lỗi đó và trả lại chỗ: sau đó vẫn tạo được 3 scan, lần thứ 4 bị 503.
- [ ] Hai test hiện có (ready, phase) vẫn xanh.

## Ngoài phạm vi
Không dọn thư mục còn sót khi setup lỗi (sweep đã xóa thư mục không có meta.json). Không sửa entry `cache` khi `save` lỗi. Không đổi race sẵn có giữa sweep và thư mục đang setup (issue #8). Không test riêng 429/503 với quota `perAdmin`: thứ tự kiểm giữ nguyên như cũ. Không đổi thông báo lỗi hay giới hạn.

## Thiết kế
- Dùng lại: Map `running` và `AbortController` hiện có. Không thêm counter hay abstraction.
- Sửa `scan-drafts.service.ts` `create()`: tạo `id = randomUUID()` và `cancel`, rồi `running.set(id, cancel)` ngay sau `perAdmin.allow` (dòng 122, vẫn chưa có await nào). Bọc mkdir/writeFile/save trong `try { ... } catch (e) { this.running.delete(id); throw e; }`. Sau đó gọi `process()` như cũ.
- Entry có trong `running` trước khi có meta vẫn an toàn: `remove()` gọi `load()` trước nên ném 404 và không abort. Sweep chỉ abort khi đọc được meta.json. Nếu `onModuleDestroy` abort sớm thì `process()` nhận signal đã abort, vào catch rồi return, `finally` vẫn delete.
- Test: thêm vào `scan-drafts.service.spec.ts`, dùng lại `start`/thư mục tạm/mock `fs/promises`. Thêm cờ cấp module cho mock `writeFile` để ném lỗi khi path chứa `source`. Engine giả: `recognize` reject khi `signal` abort. `afterEach` đã gọi `onModuleDestroy`. Cần tách `onModuleInit` khỏi `create` (hoặc gọi `service.create` trực tiếp sau `start`) để gọi nhiều lần không await rồi `Promise.allSettled`. Test 1 đỏ ổn định trên code cũ vì PNG không có await trước dòng 137. Test 2 chỉ là chốt hồi quy, trên code cũ cũng xanh.
- API, schema: không đổi. Thư viện mới: không.

## Rủi ro và cách lùi
Nếu quên `delete` ở nhánh lỗi thì mất chỗ vĩnh viễn (test 2 chặn lỗi này). Muốn rollback thì revert 1 commit.

## Kế hoạch bước nhỏ
1. Test (đỏ): tiêu chí 1-2 trong `scan-drafts.service.spec.ts` (~60 dòng).
2. Sửa `create()` trong `scan-drafts.service.ts` (~15 dòng), chạy test + lint + typecheck.
