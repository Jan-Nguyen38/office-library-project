---
description: Làm một tính năng theo quy trình spec → test đỏ → code → review, có điểm dừng để người duyệt.
argument-hint: <mô tả tính năng>
---
Làm tính năng sau theo đúng quy trình, KHÔNG bỏ bước: $ARGUMENTS

1. Tạo nhánh mới `feature/<ten-ngan>` nếu đang ở nhánh chính.
2. Gọi subagent **spec-planner** để viết spec và plan.
   → DỪNG. Cho tôi xem đường dẫn spec, tóm tắt, câu hỏi mở. Chờ tôi gõ "duyệt" mới làm tiếp.
3. Với từng bước trong plan, lặp:
   a. Gọi **test-writer** cho các tiêu chí của bước đó. Xác nhận test đỏ.
   b. Gọi **implementer** để test xanh.
   c. Tự chạy lại test + lint + typecheck. Nếu xanh: commit với message mô tả bước. Nếu đỏ sau 3 lần sửa: DỪNG và báo tôi.
4. Gọi **cleanup-reviewer** trên toàn bộ diff.
   - Có phát hiện "chặn merge" hoặc "nên sửa": gọi implementer sửa, chạy lại test, review lại (tối đa 2 vòng).
5. Báo cáo cuối: danh sách commit, `git diff --stat`, kết quả test thật, các phát hiện còn lại, checklist PR trong `.github/pull_request_template.md` đã tích được ô nào.
Không push, không mở PR trừ khi tôi yêu cầu.
