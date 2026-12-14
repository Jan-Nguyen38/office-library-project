# Lệnh
- Build: `npm run build` · Test: `npm test` · Lint: `npm run lint` · Typecheck: `npm run typecheck`
  (đổi cho đúng stack của repo)

# Quy trình bắt buộc
- Tính năng mới: dùng `/feature <mô tả>`. Bug từ GitHub: `/fix-issue <số>`.
- Không code khi chưa có spec được duyệt trong `docs/specs/`.
- Test viết trước code (TDD). Không bao giờ xóa, skip hoặc nới lỏng test để cho xanh.
- Mỗi bước dưới khoảng 200 dòng thay đổi, commit riêng.

# Chống code dư thừa
- Trước khi viết hàm/component mới: tìm trong repo xem đã có cái tương tự chưa. Có thì dùng lại.
- Chỉ sửa file có trong plan. Không refactor, đổi tên, định dạng lại code ngoài phạm vi.
- Không thêm thư viện ngoài plan đã duyệt.
- Không để lại console.log/print, code comment-out, TODO không ticket, import/biến/hàm không dùng.
- Không thêm tham số, cấu hình, lớp trừu tượng "để sau này dùng". Chỉ tách hàm khi có ít nhất 2 chỗ dùng thật.

# Báo cáo
- Xong mỗi bước: chạy test + lint + typecheck và báo kết quả thật, kể cả khi đỏ.

# Kiến trúc
- (mô tả ngắn các thư mục chính, nơi đặt logic, nơi đặt test)
