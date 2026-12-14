## Spec
docs/specs/<ten-tinh-nang>.md

## Checklist
- [ ] Mỗi tiêu chí chấp nhận có ít nhất 1 test, test từng đỏ trước khi code
- [ ] Lint, typecheck, toàn bộ test xanh trên CI
- [ ] Không có test bị xóa, skip hoặc nới lỏng
- [ ] Công cụ code chết và trùng lặp không báo gì mới
- [ ] Không thêm thư viện ngoài plan
- [ ] Danh sách file thay đổi khớp với plan
- [ ] Đã chạy cleanup-reviewer (hoặc /code-review) và xử lý hết phát hiện
- [ ] Đã chạy /simplify và chạy lại test
- [ ] Người review đã đọc toàn bộ diff
- [ ] Thay đổi rủi ro có feature flag hoặc cách rollback
