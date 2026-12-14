> Bản dịch tiếng Việt của [spec.md](spec.md). Bản tiếng Anh là bản chính: khi sửa, cập nhật cả hai.

# Spec: Upload template từ file scan

Status: needs-triage

## 1. Bối cảnh

Hiện tại admin chỉ upload được template dạng `.docx` (`POST /templates/upload`, giới hạn 10 MB, kèm thumbnail tùy chọn). Nhiều biểu mẫu văn phòng thực tế chỉ có ở dạng **giấy đã scan** (PDF scan, ảnh chụp JPG/PNG), nên admin phải tự gõ lại sang Word rồi mới upload được.

Tính năng này cho admin upload file scan. Hệ thống sẽ nhận dạng chữ (OCR) để tạo bản nháp nội dung, admin rà soát/chỉnh sửa và đánh dấu chỗ trống `[Nhãn]`, sau đó lưu thành template `.docx` như các template bình thường.

## 2. Mục tiêu / Ngoài phạm vi

**Mục tiêu**
- Biến một biểu mẫu scan thành template `.docx` có thể chỉnh sửa, với tối đa 1 lần rà soát thủ công.
- Template tạo ra phải dùng được ở mọi chức năng hiện có: preview, "Dùng mẫu", điền chỗ trống, xuất Word/HTML, chia sẻ.

**Ngoài phạm vi (phiên bản này)**
- Giữ nguyên bố cục pixel-perfect của bản scan (logo, con dấu, chữ ký, bảng phức tạp lồng nhau).
- Nhận dạng chữ viết tay.
- Upload hàng loạt nhiều biểu mẫu trong một lần.
- Cho người dùng thường (không phải admin) upload.

## 3. Người dùng

- **Admin**: người duy nhất được upload template (giống quyền của `POST /templates/upload` hiện tại, `@Roles('admin')`).

## 4. User stories

1. Là admin, tôi muốn upload file PDF scan hoặc ảnh chụp biểu mẫu để không phải gõ lại toàn bộ nội dung.
2. Là admin, tôi muốn xem bản nháp nhận dạng được **cạnh** ảnh gốc để dễ đối chiếu và sửa lỗi.
3. Là admin, tôi muốn các dòng chấm `.......` / gạch `_____` được gợi ý tự động thành chỗ trống `[Nhãn]` để tiết kiệm thời gian.
4. Là admin, tôi muốn chỉnh sửa bản nháp trong trình soạn thảo quen thuộc (Tiptap) trước khi lưu.
5. Là admin, tôi muốn hủy bất cứ lúc nào mà không để lại file rác trên server.

## 5. Luồng chức năng

```
[Chọn "Tải lên từ bản scan"] → [Chọn file] → [Nhận dạng (OCR)]
      → [Màn hình rà soát: ảnh gốc | bản nháp có thể sửa]
      → [Nhập thông tin: tên, danh mục, mô tả, tags, thumbnail]
      → [Lưu] → tạo .docx → tạo bản ghi Template
```

1. Ở trang upload template, admin chọn tab/chế độ **"Từ bản scan"** (bên cạnh chế độ "Từ file Word" hiện có).
2. Admin chọn 1 file. Frontend kiểm tra định dạng và kích thước trước khi gửi.
3. Backend nhận file, chạy OCR, trả về **bản nháp HTML** + ảnh xem trước từng trang. Trong lúc chờ, UI hiển thị tiến trình (đang xử lý trang x/y).
4. Màn hình rà soát:
   - Trái: ảnh gốc từng trang (zoom, chuyển trang).
   - Phải: editor Tiptap chứa bản nháp, đã có sẵn các công cụ định dạng (đậm, nghiêng, gạch chân, căn lề, bảng).
   - Các đoạn có độ tin cậy OCR thấp được **tô màu cảnh báo** để admin ưu tiên kiểm tra.
   - Các chỗ trống được gợi ý hiển thị dạng `[Chỗ trống 1]`, `[Chỗ trống 2]`… để admin đổi tên thành nhãn có nghĩa (`[Họ và tên]`, `[Ngày sinh]`…).
   - Nút "Chèn chỗ trống" để thêm `[Nhãn]` thủ công tại vị trí con trỏ.
5. Admin nhập metadata (giống form upload hiện tại). Thumbnail mặc định = ảnh trang 1 của bản scan, admin có thể thay.
6. Bấm **Lưu**: backend chuyển HTML → `.docx` (dùng `html-to-docx` sẵn có), lưu vào `public/templates/`, tạo bản ghi Template như luồng upload thường.
7. Bấm **Hủy** hoặc rời trang: bản nháp và file tạm bị xóa (có cảnh báo "thay đổi chưa lưu" như editor tài liệu hiện có).

## 6. Yêu cầu chức năng

| ID | Yêu cầu |
| --- | --- |
| FR-01 | Chỉ admin truy cập được chức năng và các API liên quan. Người không phải admin nhận 403. |
| FR-02 | Định dạng chấp nhận: `.pdf`, `.jpg`/`.jpeg`, `.png`. Kiểm tra cả MIME type lẫn magic bytes, không chỉ đuôi file. |
| FR-03 | Kích thước tối đa 20 MB/file; PDF tối đa 10 trang. Vượt giới hạn → báo lỗi rõ ràng, không xử lý. |
| FR-04 | OCR hỗ trợ **tiếng Việt có dấu** (và tiếng Anh). Kết quả giữ thứ tự đoạn văn và xuống dòng. |
| FR-05 | Nếu PDF đã có lớp text (PDF số, không phải scan), dùng text sẵn có thay vì OCR. |
| FR-06 | Tự động nhận diện: tiêu đề (chữ in hoa/căn giữa ở đầu trang) → heading căn giữa; quốc hiệu/tiêu ngữ ("CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM / Độc lập – Tự do – Hạnh phúc") → căn giữa, đậm. |
| FR-07 | Tự động gợi ý chỗ trống: chuỗi ≥ 4 dấu `.` hoặc `…` hoặc `_` liên tiếp được thay bằng `[Chỗ trống N]`. Nếu ngay trước là một nhãn kết thúc bằng `:` (vd. `Họ và tên: ......`), dùng nhãn đó làm gợi ý: `[Họ và tên]`. Bước này phải **chịu được nhiễu OCR**: benchmark cho thấy không engine nào giữ nguyên quá 63% chỗ trống (`[` hay bị đọc thành `\|`, `/`, `1`; `]` thành `J`, `1`), nên phải nhận cả các biến thể này. |
| FR-08 | Đánh dấu các từ/đoạn có độ tin cậy OCR < ngưỡng (mặc định 70%) để admin rà soát. Đánh dấu này **không** được lưu vào `.docx` cuối. |
| FR-09 | Trước khi lưu, bản nháp phải có ít nhất 1 ký tự nội dung; nếu không có chỗ trống `[...]` nào thì hiển thị cảnh báo (không chặn). |
| FR-10 | Template lưu ra là `.docx` hợp lệ, mở được bằng Word, và đi qua được luồng `GET /templates/:id/content` (mammoth) mà không lỗi. |
| FR-11 | HTML bản nháp phải được sanitize (dùng `helpers/sanitize.ts`) trước khi chuyển sang `.docx`. |
| FR-12 | Tùy chọn lưu kèm file scan gốc để tham khảo sau (trường `sourceScanPath` trên Template). *(Cần chốt — xem mục 10.)* |
| FR-13 | File tạm (ảnh trang, kết quả OCR) bị xóa sau khi lưu thành công, khi admin hủy, hoặc tự hết hạn sau 24 giờ. |
| FR-14 | Xử lý lỗi: file hỏng/không đọc được, OCR không ra chữ nào, OCR quá thời gian → thông báo lỗi tiếng Việt dễ hiểu và cho phép thử lại hoặc chọn file khác. |

## 7. Yêu cầu phi chức năng

| ID | Yêu cầu |
| --- | --- |
| NFR-01 | Thời gian OCR: ≤ 10 giây/trang A4 300 DPI ở môi trường chuẩn; tổng request không quá 120 giây. *(Phương án self-host Paddle + VietOCR đo được 107–137 giây/trang trên CPU, không đạt nếu không có GPU hoặc tối ưu ONNX.)* |
| NFR-02 | Độ chính xác: CER ≤ 5% (kể cả dấu) với bản scan rõ nét 300 DPI, đánh máy; bảng có viền không được mất. Đo bằng `ocrbench/` trên bộ scan thật trước khi chọn engine. *(Engine local tốt nhất đạt CER 4,2–4,6% trên ảnh giả lập.)* |
| NFR-03 | Không chặn event loop của NestJS: OCR chạy ở worker/hàng đợi riêng. |
| NFR-04 | Bảo mật: nếu dùng dịch vụ OCR bên ngoài, phải được duyệt vì nội dung biểu mẫu có thể chứa dữ liệu cá nhân; key cấu hình qua `.env` và được thêm vào `config/env.validation.ts`. Nếu không có key, chức năng "Từ bản scan" bị ẩn, server vẫn khởi động bình thường. |
| NFR-07 | Engine OCR có thể thay thế: logic nghiệp vụ chỉ phụ thuộc vào interface `OcrEngine` (mục 11), không phụ thuộc vào SDK của nhà cung cấp. |
| NFR-05 | Giới hạn tần suất: tối đa 10 lượt OCR/phút/admin (tận dụng `rate-limit.guard.ts`). |
| NFR-06 | UI hoạt động tốt trên màn hình ≥ 1280px; dưới đó, ảnh gốc và editor xếp chồng theo chiều dọc. |

## 8. Thiết kế API đề xuất

**1. Tạo bản nháp từ scan**

`POST /templates/scan` — `multipart/form-data`, field `file`. Quyền: admin.

```json
{
  "statusCode": 201,
  "message": "",
  "data": {
    "draftId": "uuid",
    "pages": [{ "index": 1, "imageUrl": "/scan-drafts/<draftId>/1.png" }],
    "html": "<h2 style=\"text-align:center\">ĐƠN XIN NGHỈ PHÉP</h2><p>Họ và tên: [Họ và tên]</p>…",
    "lowConfidenceCount": 7,
    "suggestedBlanks": ["Họ và tên", "Chức vụ", "Chỗ trống 3"]
  }
}
```

**2. Lưu template từ bản nháp**

`POST /templates/scan/:draftId/commit` — `multipart/form-data`: `name`, `category`, `description?`, `tags?`, `html`, `thumbnail?` (nếu không gửi thì dùng ảnh trang 1). Trả về `{ _id }` giống `POST /templates/upload`.

**3. Hủy bản nháp**

`DELETE /templates/scan/:draftId` — xóa file tạm.

Bản nháp lưu tạm trong collection `scan_drafts` (TTL index 24h) hoặc trên đĩa ở `tmp/scan-drafts/<draftId>/`, **không** nằm trong thư mục `public/`. Ảnh trang trả về qua endpoint có kiểm tra quyền admin.

## 9. Tiêu chí nghiệm thu

- [ ] Admin upload PDF scan 2 trang của "Đơn xin nghỉ phép" → nhận bản nháp trong ≤ 20 giây, đủ cả 2 trang, đúng dấu tiếng Việt.
- [ ] Dòng `Họ và tên: ...................` được gợi ý thành `[Họ và tên]`.
- [ ] Admin sửa bản nháp, nhập metadata, bấm Lưu → template mới xuất hiện trong danh sách, preview đúng, bấm "Dùng mẫu" và điền chỗ trống bình thường.
- [ ] File `.docx` tải về mở được bằng Microsoft Word.
- [ ] Upload file `.exe` đổi tên thành `.pdf` → bị từ chối (400).
- [ ] Upload PDF 11 trang hoặc file 25 MB → bị từ chối với thông báo rõ ràng.
- [ ] Người dùng không phải admin gọi `POST /templates/scan` → 403.
- [ ] Bấm Hủy → thư mục bản nháp bị xóa; bản nháp bị bỏ quên tự xóa sau 24 giờ.
- [ ] Ảnh mờ/trống không có chữ → thông báo "Không nhận dạng được nội dung", không tạo bản nháp rỗng.

## 10. Câu hỏi mở (cần chốt trước khi chia ticket)

1. **Có được gửi bản scan lên dịch vụ cloud không?** Câu trả lời quyết định phương án ở mục 11: có → Azure Document Intelligence Layout (ứng viên thay thế: Claude vision); không → service Python chạy Paddle + VietOCR. Chi tiết so sánh engine ở [ocr-research.vi.md](ocr-research.vi.md).
2. **Bảng biểu**: có cần nhận diện bảng (vd. bảng báo giá) thành bảng Tiptap ngay ở bản này, hay chỉ xuất text thuần?
3. **Lưu file scan gốc** (FR-12): có giữ lại không? Nếu có thì người dùng thường có được xem không?
4. **Ngưỡng độ tin cậy** (FR-08) và giới hạn trang/kích thước (FR-03) có cần cấu hình qua `.env` không?
5. Có cần hỗ trợ **chụp trực tiếp bằng camera** trên điện thoại không, hay chỉ chọn file?
6. Ai cung cấp 10–20 bản scan **thật** để chạy vòng thử cuối cùng trước khi chốt engine?

## 11. Giải pháp đề xuất

Dựa trên [ocr-research.vi.md](ocr-research.vi.md) (benchmark 3 engine local trên 7 template seed, cộng với tài liệu chính thức của các engine cloud).

### 11.1 Kiến trúc

```
Admin upload ─▶ TemplatesController (POST /templates/scan)
                    │
                    ▼
              ScanDraftService ── lưu file tạm, tách PDF thành ảnh trang (FR-05: PDF có sẵn lớp text thì bỏ qua OCR)
                    │
                    ▼
        OcrEngine (interface) ◀── chọn qua OCR_ENGINE trong .env
          ├─ AzureLayoutOcrEngine      (đề xuất chính, nếu được dùng cloud)
          ├─ ClaudeVisionOcrEngine     (ứng viên thay thế, dùng trong vòng thử)
          └─ LocalPaddleVietOcrEngine  (HTTP tới service Python, nếu không được dùng cloud)
                    │  trả về OcrPage[]: các block {kind: title|heading|paragraph|table, text, words[{text, confidence}], bbox}
                    ▼
            OcrPostProcessor (dùng chung, không phụ thuộc engine)
              ├─ nhận diện quốc hiệu/tiêu đề        (FR-06)
              ├─ nhận diện chỗ trống, chịu được nhiễu (FR-07)
              ├─ đánh dấu từ có độ tin cậy thấp      (FR-08)
              └─ dựng HTML (bảng → <table>) + sanitize (FR-11)
                    │
                    ▼
            Bản nháp → màn hình rà soát (Tiptap) → commit → html-to-docx → Template
```

- `OcrEngine` chỉ làm một việc: **ảnh → block có cấu trúc**. Mọi quy tắc nghiệp vụ nằm trong `OcrPostProcessor`, nên test được bằng dữ liệu giả mà không cần gọi engine thật.
- OCR chạy bất đồng bộ (NFR-03): `POST /templates/scan` trả về `draftId` ngay với trạng thái `processing`, frontend poll `GET /templates/scan/:draftId` để lấy tiến độ từng trang. Cách này thay cho response đồng bộ ở mục 8.
- Chi tiết tiến độ (bổ sung 2026-12-07). Bản nháp có thêm các trường không bắt buộc `phase` (`uploading` → `ocr` → `rate_limited` khi engine chờ vì 429 → `building`), `currentBatch` `{from, to}` (các trang của request đang chạy, hai trang mỗi request trên F0), `retryAfterSec` và `phaseStartedAt`. Engine báo một cụm trang khi gửi đi chứ không phải khi xong, nên file 1–2 trang không còn đứng ở 0% tới lúc kết thúc. Frontend (`scan-progress.ts`) ước lượng thanh trong bước hiện tại theo thời gian đã trôi qua (tải lên 0–5%, OCR 5–90% chia theo trang, dựng bản nháp 92–98%; không bao giờ lùi và chỉ đạt 100% khi mở màn duyệt), hiện "Đang nhận dạng trang 1–2/10…" và đếm ngược thời gian chờ giới hạn tốc độ.
- Các lần ghi `meta.json` của một bản nháp được xếp hàng và ghi nguyên tử (ghi file tạm rồi đổi tên): lần lưu tiến độ không được chờ, và hai lần ghi chồng nhau có thể để lại JSON hỏng, rồi bước dọn dẹp khi khởi động sẽ xoá luôn bản nháp.

### 11.2 Lý do chọn engine

| Phương án | Kết luận | Lý do chính |
| --- | --- | --- |
| Azure Document Intelligence – Layout | **Chọn** (nếu được dùng cloud) | Hỗ trợ tiếng Việt in chính thức; trả về bảng, vai trò tiêu đề và độ tin cậy từng từ, khớp thẳng FR-06, FR-08 và bước dựng HTML; không phải vận hành gì; gói F0 đủ cho dev |
| Claude vision (Sonnet 5.5) | Thử song song trong vòng thử | Sinh thẳng HTML có bảng và có thể gợi ý nhãn chỗ trống; khoảng $0,02/trang (ước tính); rủi ro diễn giải lại thay vì chép nguyên văn, không có độ tin cậy từng từ |
| Paddle (tìm vùng chữ) + VietOCR (đọc chữ), self-host | Chọn **chỉ khi** không được dùng cloud | Chính xác nhất trong nhóm local (CER 4,2–4,6%, giữ bảng); nhưng 107–137 giây/trang trên CPU, nặng khoảng 2 GB, hỏng 2 lần khi cài, VietOCR không còn được bảo trì |
| tesseract.js | Không chọn | Tích hợp dễ nhất và nhanh, nhưng mất toàn bộ bảng có viền và tiêu đề lớn |
| DeepDoc, PaddleOCR `lang='vi'` | Loại | Bộ ký tự thiếu phần lớn chữ có dấu tiếng Việt |

### 11.3 Các bước triển khai (gợi ý chia ticket)

1. **Vòng thử engine:** chạy `ocrbench/` trên 10–20 bản scan thật cho Azure Layout và Claude vision, chốt engine theo NFR-02 và chi phí thực tế. *(Bị chặn bởi câu hỏi mở 1 và 6.)*
2. Interface `OcrEngine`, kiểu `OcrPage`/`OcrBlock`, cộng một engine giả (fake) cho test.
3. `OcrPostProcessor` với unit test: quốc hiệu/tiêu đề, chỗ trống chịu nhiễu (dùng các biến thể lỗi thu được từ benchmark), độ tin cậy thấp, bảng → HTML, sanitize.
4. Engine thật đã chốt ở bước 1, kèm cấu hình `.env` và `env.validation.ts`.
5. `ScanDraftService` + API: upload, kiểm tra magic bytes, tách trang PDF, xử lý bất đồng bộ, TTL 24 giờ, commit thành `.docx`, hủy.
6. Frontend: tab "Từ bản scan", màn hình rà soát chia đôi, tô màu chữ có độ tin cậy thấp, đổi tên chỗ trống, chèn chỗ trống.
7. E2E theo tiêu chí nghiệm thu ở mục 9.

## Comments

**2026-12-03 — Đánh giá DeepDoc (RAGFlow) cho câu hỏi mở số 1: không phù hợp.**
- Bộ ký tự của model OCR (`ocr.res` trên HF `InfiniFlow/deepdoc`) có 6622 ký tự, chủ yếu là chữ Hán. Trong 67 chữ cái tiếng Việt có dấu, chỉ 9 chữ có trong bộ này (`á à é è í ì ó ò ú`). Không có `ă â đ ê ô ơ ư` và cũng không có các chữ mang dấu hỏi, ngã, nặng.
- Đo trên 7 template seed: 19,5% số ký tự và 68,2% số từ chứa ít nhất một ký tự mà model không thể trả về. Vậy ít nhất khoảng 2/3 số từ sẽ sai, và đây mới là mức tối thiểu.
- Chỉ nên cân nhắc phần layout/nhận diện bảng của DeepDoc, kết hợp với một engine OCR tiếng Việt khác.

**2026-12-03 — Triển khai bản đầu với Azure Document Intelligence (Layout).**
- Backend: `backend/src/modules/templates/scan/`. Gồm interface `OcrEngine`; `AzureLayoutOcrEngine` gọi REST API `2024-11-30`, chia 2 trang mỗi request theo giới hạn của F0; `azureLayoutToPages`; `buildDraft` (FR-06, FR-07, FR-08); `ScanDraftsService` lưu bản nháp trên đĩa ở `storage/scan-drafts/`, xử lý nền, hết hạn sau 24 giờ; controller `templates/scan` với giới hạn 10 lượt/phút.
- Frontend: tab "Từ bản scan" ở `/templates/new`, chỉ hiện khi backend đã cấu hình OCR.
- Khác với spec:
  - Ảnh gốc hiển thị ngay cạnh bản nháp; riêng PDF mở ở tab mới, chưa render ảnh từng trang.
  - Thumbnail mặc định chỉ có khi file là ảnh.
  - FR-05 do Azure tự xử lý, vì Layout đọc được cả lớp text của PDF số.
  - Bản nháp lưu trên đĩa thay vì collection `scan_drafts`.
  - Chưa làm FR-12 (vẫn là câu hỏi mở 3).
- Chưa kiểm thử với Azure thật (chưa có key). Cần kiểm tra lại: `pageNumber` trả về khi gửi tham số `pages=3-4`, và mã lỗi khi file vượt 4 MB.
