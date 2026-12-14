---
description: Sửa một GitHub issue theo quy trình: test tái hiện bug → sửa → review.
argument-hint: <số issue>
allowed-tools: Bash(gh issue view:*), Bash(gh api:*)
---
Sửa GitHub issue #$ARGUMENTS theo quy trình:

1. Đọc issue: `gh issue view $ARGUMENTS --comments`. Tóm tắt bug, bước tái hiện, kết quả mong đợi.
2. Tạo nhánh `fix/$ARGUMENTS-<ten-ngan>`.
3. Gọi **spec-planner**: spec ngắn gồm nguyên nhân gốc (tìm trong code, ghi file:dòng), tiêu chí "bug không còn", file sẽ sửa.
   → DỪNG, chờ tôi duyệt.
4. Gọi **test-writer**: viết test TÁI HIỆN bug, xác nhận test đỏ.
5. Gọi **implementer**: sửa nguyên nhân gốc (không vá triệu chứng), test xanh, toàn bộ test cũ vẫn xanh. Commit "fix: ... (#$ARGUMENTS)".
6. Gọi **cleanup-reviewer** trên diff, xử lý phát hiện như lệnh /feature.
7. Báo cáo: nguyên nhân gốc, diff --stat, kết quả test thật. Không push trừ khi tôi yêu cầu.
