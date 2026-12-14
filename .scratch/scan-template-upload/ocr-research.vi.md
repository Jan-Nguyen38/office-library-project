> Bản dịch tiếng Việt của [ocr-research.md](ocr-research.md). Bản tiếng Anh là bản chính: khi sửa, cập nhật cả hai.

# Nghiên cứu engine OCR tiếng Việt cho chức năng upload template từ bản scan

Ngày: 2026-12-03 · Liên quan: [spec.vi.md](spec.vi.md), câu hỏi mở số 1

## TL;DR

- **Không dùng engine nào "để nguyên" được.** Hai engine phổ biến nhất (DeepDoc, PaddleOCR với `lang='vi'`) có bộ ký tự thiếu phần lớn chữ có dấu của tiếng Việt, nên đọc sai từ gốc.
- **Engine chạy local tốt nhất là PaddleOCR (chỉ dùng phần tìm vùng chữ) ghép với VietOCR (phần đọc chữ):** CER khoảng 4–5%, giữ được bảng. Nhưng nó chạy **107–137 giây/trang** trên CPU của máy test, cài nặng (khoảng 2 GB) và hỏng 2 lần khi cài.
- **Tesseract** dễ tích hợp nhất (chạy thẳng trong NestJS, khoảng 1,5 giây/trang) và đọc văn bản thường tốt, nhưng **bỏ sót toàn bộ bảng có kẻ viền và tiêu đề cỡ lớn**.
- **Không engine nào giữ nguyên được quá 63% chỗ trống `[...]`.** Bước nhận diện chỗ trống phải chịu được nhiễu, và admin phải rà soát.
- **Đề xuất:** đặt các engine sau một interface `OcrEngine` dùng chung. Engine chính là dịch vụ cloud có trả về bảng và độ tin cậy từng từ (Azure Document Intelligence – Layout), chọn sau một vòng thử với bản scan thật. Phương án self-host (Paddle + VietOCR) chỉ dùng khi chính sách không cho dữ liệu ra ngoài.

## 1. Phương pháp benchmark

- **Dữ liệu:** 7 template seed của dự án (3.948 ký tự, 943 từ, 139 chỗ trống `[...]`). Mỗi template được render bằng Chrome headless thành ảnh A4 khoảng 240 DPI (bản **clean**), rồi tạo thêm bản **scan** giả lập: thu nhỏ còn 80%, xoay ±0,8–1,2°, làm mờ, nền giấy xám, nhiễu và nén JPEG q=60.
- **Văn bản gốc để so:** lấy từ chính các file `.docx` (mammoth `extractRawText`).
- **Chỉ số:**
  - CER/WER: khoảng cách Levenshtein trên văn bản đã chuẩn hoá NFC và khoảng trắng.
  - `CER_không_dấu`: CER sau khi bỏ dấu. Nếu CER gần bằng `CER_không_dấu` thì lỗi chủ yếu không nằm ở dấu, mà là mất chữ, thiếu bảng hoặc sai thứ tự.
  - Tỷ lệ chỗ trống `[...]` giữ nguyên được.
- **Môi trường:** Windows 11, chỉ CPU, Python 3.12, Node 22. PaddleOCR 3.8 (paddlepaddle 3.3.1), VietOCR `vgg_transformer` (torch 2.15 CPU), tesseract.js (model `vie` mặc định).
- **Script:** [ocrbench/](ocrbench/).

**Hạn chế:** đây là ảnh render từ file Word nên sạch hơn bản scan thật (không có dấu đỏ, chữ ký, giấy nhàu, dòng chấm `.....`). Hãy coi các con số là **giới hạn trên** của độ chính xác. Các engine cloud **không được chạy thử** vì không có API key, chỉ đánh giá qua tài liệu chính thức.

## 2. Kết quả đo

| Engine | Bộ ảnh | CER | WER | CER không dấu | Giữ chỗ trống `[...]` | Giây/trang (CPU) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| **Paddle (tìm vùng chữ) + VietOCR (đọc chữ)** | clean | **4,6%** | **12,9%** | 4,4% | 56% | 137 |
| | scan | **4,2%** | **10,9%** | 4,0% | 63% | 107 |
| PaddleOCR `lang='vi'` | clean | 12,3% | 52,6% | 10,5% | 35% | 113 |
| | scan | 13,5% | 55,1% | 9,8% | 41% | 84 |
| tesseract.js `vie` | clean | 14,0% | 21,8% | 13,4% | 61% | 1,8 |
| | scan | 17,2% | 25,8% | 16,6% | 60% | 1,2 |
| DeepDoc (RAGFlow) | — | không chạy | ≥ 68% (tối thiểu, suy từ bộ ký tự) | — | — | — |

### Đọc kết quả

**Paddle + VietOCR**
- Dấu gần như đúng hết.
- Đọc đủ bảng theo đúng hàng và giữ được tiêu đề lớn.
- Lỗi còn lại chủ yếu là ký hiệu: `[..]` thành `1.1` hoặc `[-..1`, dấu `—` thành `?` vì không có trong bộ ký tự của VietOCR.
- Phần lớn thời gian chạy là của bước tìm vùng chữ, khi đã phải tắt oneDNN (xem mục 3).

**PaddleOCR `lang='vi'`**
- Với `lang='vi'`, PaddleOCR 3.8 **tự chọn model chung `PP-OCRv6_medium_rec`**. Model này **thiếu 44/59 chữ có dấu thanh tiếng Việt**, và thư viện không cảnh báo gì.
- Kết quả là các chữ bị rơi: "Địa chỉ" ra "Đa chi", "Số điện thoại" ra "S din thoi".

**tesseract.js**
- Đọc văn bản thường rất tốt, đúng gần hết dấu.
- Nhưng **bỏ qua cả bảng có kẻ viền và tiêu đề cỡ chữ lớn** ("BẢNG BÁO GIÁ" bị mất), kể cả khi đổi chế độ phân trang (PSM 6).
- Hay đọc `[` thành `|` hoặc `/`, và `]` thành `J`.

**DeepDoc**
- Bộ ký tự `ocr.res` có 6.622 ký tự, chỉ chứa 9/67 chữ có dấu tiếng Việt, và thiếu cả `ă â đ ê ô ơ ư`.
- Trên các template seed, 68,2% số từ chứa ký tự mà model không thể trả về.

## 3. Tích hợp và độ ổn định

| Tiêu chí | tesseract.js | Paddle + VietOCR (self-host) | Azure Doc Intelligence (Layout) | Google Cloud Vision | Claude vision (LLM) |
| --- | --- | --- | --- | --- | --- |
| Tiếng Việt in | Có (`vie`) | Có (VietOCR); Paddle `vi` thiếu dấu | Có, Read và Layout v4.0/v3.1 (chính thức) | Có (`vi`, nhóm được ưu tiên đánh giá) | Có; chưa đo |
| Bảng / bố cục | Mất bảng có viền | Có dòng/hàng; cấu trúc bảng phải tự dựng | Có: bảng (ô, gộp ô), vai trò đoạn (title, heading), xuất markdown + bảng HTML | Không có cấu trúc bảng | Tự sinh HTML có bảng |
| Độ tin cậy từng từ (FR-08) | Có | Có | Có | Có | Không |
| Cách tích hợp với NestJS | Gói npm, chạy ngay trong process (worker riêng) | Phải thêm service Python (FastAPI), deploy và giám sát riêng | REST/SDK JS, gọi HTTP | REST/SDK Node; PDF xử lý bất đồng bộ qua Cloud Storage | SDK `@anthropic-ai/sdk` |
| Dung lượng / phụ thuộc | Model khoảng 10–20 MB | Khoảng 2 GB (paddle + torch + model) | Không | Không | Không |
| Tốc độ | 1–2 giây/trang | 107–137 giây/trang (CPU, không oneDNN); cần GPU hoặc tối ưu | Chưa đo | Chưa đo | Chưa đo |
| Chi phí | 0 | Hạ tầng (CPU/GPU) | Gói F0 miễn phí 500 trang/tháng, tối đa 2 trang/request, 4 MB/file; giá S0: **chưa lấy được** | 1.000 đơn vị đầu miễn phí/tháng; giá DOCUMENT_TEXT_DETECTION **chưa xác minh** | Ước tính khoảng $0,02/trang với Sonnet 5.5 (xem dưới) |
| Dữ liệu ra ngoài | Không | Không | Có | Có (có endpoint EU/US) | Có |
| Ổn định / bảo trì | Bảo trì đều; bản v6 đã sửa lỗi rò rỉ bộ nhớ lâu năm (PR #977); nên dùng lại worker | **Gặp 2 lỗi khi chạy thử:** (1) paddle 3.3.1 lỗi oneDNN trên Windows (`ConvertPirAttribute2RuntimeAttribute not support`), phải tắt mkldnn nên rất chậm; (2) VietOCR import `pkg_resources`, phải ghim `setuptools<81`. VietOCR (pbcquoc) không thấy hoạt động gần đây. | SLA của Azure; API có versioning | SLA của Google | Có thể diễn giải hoặc "sửa" chữ thay vì chép nguyên văn; cần admin rà soát |

**Ước tính chi phí Claude:** mỗi trang A4 khoảng 1,5–3k token ảnh đầu vào và khoảng 1,5k token HTML đầu ra. Với Claude Sonnet 5.5 ($2 / $10 cho mỗi 1 triệu token), một trang vào khoảng $0,02. Đây chỉ là ước tính, cần đo lại bằng `count_tokens` trên ảnh thật.

## 4. Kết luận cho dự án

1. Tách **engine OCR** khỏi phần **xử lý sau OCR** (nhận diện chỗ trống, tiêu đề, dựng HTML). Phần xử lý sau dùng chung cho mọi engine, nên có thể đổi engine mà không phải sửa luồng.
2. Nếu được gửi bản scan ra ngoài (template trống thường không chứa dữ liệu cá nhân): chọn **Azure Document Intelligence – Layout**. Nó là engine duy nhất vừa hỗ trợ tiếng Việt chính thức, vừa trả về bảng, vai trò tiêu đề và độ tin cậy từng từ, khớp thẳng với FR-06, FR-08 và bước dựng HTML. Claude vision là phương án thay thế để so sánh.
3. Nếu **không** được gửi ra ngoài: dùng service Python chạy Paddle (tìm vùng chữ) + VietOCR (đọc chữ). Chấp nhận phải có GPU hoặc tối ưu ONNX để đạt mục tiêu ≤ 10 giây/trang, và phải ghim phiên bản thư viện.
4. **Không dùng** DeepDoc hay PaddleOCR `lang='vi'` cho phần đọc chữ. Không dùng tesseract.js làm engine chính vì mất bảng.
5. **Trước khi chốt:** chạy lại `ocrbench/` trên 10–20 bản scan **thật** (có dòng chấm, dấu đỏ, ảnh chụp điện thoại) cho 2 engine cloud ứng viên.

## Nguồn

- DeepDoc `ocr.res`: https://huggingface.co/InfiniFlow/deepdoc/tree/main
- Azure DI, ngôn ngữ OCR: https://learn.microsoft.com/en-us/azure/ai-services/document-intelligence/language-support/ocr
- Azure DI Layout: https://learn.microsoft.com/en-us/azure/ai-services/document-intelligence/prebuilt/layout
- Azure DI, giới hạn dịch vụ: https://learn.microsoft.com/en-us/azure/ai-services/document-intelligence/service-limits
- Azure DI, giá: https://azure.microsoft.com/en-us/pricing/details/ai-document-intelligence/
- Google Vision, ngôn ngữ: https://docs.cloud.google.com/vision/docs/languages
- Google Vision, PDF/TIFF: https://docs.cloud.google.com/vision/docs/pdf
- PP-OCRv5 đa ngôn ngữ: https://paddlepaddle.github.io/PaddleOCR/main/en/version3.x/algorithm/PP-OCRv5/PP-OCRv5_multi_languages.html
- tesseract.js v6 (sửa lỗi rò rỉ bộ nhớ): https://newreleases.io/project/npm/tesseract.js/release/6.0.0
- Survey nhận dạng văn bản tiếng Việt: https://arxiv.org/html/2506.05061v1
- VieSVTR (baseline VietOCR trên ảnh cảnh/hoá đơn): https://huggingface.co/ngocthua830/viesvtr

## 5. Bổ sung 2026-12-03: đo Azure Document Intelligence (Layout, gói F0)

Chạy trên cùng 14 ảnh của mục 1, qua `AzureLayoutOcrEngine` của dự án.

| Engine | Bộ ảnh | CER (score.py) | WER (score.py) | CER đã chuẩn hoá | WER đã chuẩn hoá | Giây/trang |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| **Azure Layout** | clean | 3,4% | 15,5% | **0,4%** | **2,0%** | 4–5 |
| | scan | 3,3% | 15,5% | **0,3%** | **1,5%** | 4–5 |
| Paddle + VietOCR | scan | 4,2% | 10,9% | 4,2% | 14,9% | 107 |
| tesseract.js | scan | 17,2% | 25,8% | 16,8% | 25,0% | 1,2 |

**Vì sao chuẩn hoá:** cột WER của `score.py` phạt Azure vì những thứ có trên ảnh nhưng không có trong văn bản gốc lấy từ mammoth:
- Ký hiệu gạch đầu dòng `·` và số thứ tự tự động `1.`, `2.` của Word.
- Dấu cách bên trong `[ .. ]`.
- Các từ bị mammoth nối liền qua đoạn, như `NAMĐộc`.

Cột "đã chuẩn hoá" (`score_fair`) bỏ các khác biệt này, áp dụng giống nhau cho mọi engine.

**Kết quả:**
- **Không có lỗi dấu nào.** CER không dấu bằng đúng CER.
- Lỗi OCR thật duy nhất là **5 checkbox ma** (`☐`, `☑`) mọc cạnh các chỗ trống `[....]`.
- Sau bước xử lý sau OCR, **138/138 chỗ trống** được giữ lại; trong văn bản thô của Azure chỉ còn 69%. Lưu ý chỉ số này đếm theo số lượng, không đối chiếu từng vị trí.
- **Gói F0 giới hạn tần suất:** sau 4 tài liệu gửi liên tiếp, Azure trả 429 "retry after 17 seconds". Engine đã được sửa để tự chờ theo `Retry-After` và thử lại tối đa 3 lần.

**Hạn chế:** các ảnh vẫn là ảnh render từ file Word rồi làm nhiễu. Chưa thử với giấy scan thật, ảnh chụp điện thoại, dấu đỏ, chữ ký, hay dòng chấm `......` (các template seed chỉ có chỗ trống dạng `[..]`).

## 6. Bổ sung 2026-12-03: tiêu đề bị Azure gộp vào bảng (quyết định: không tự sửa)

Khi đối chiếu một CV 2 trang (PDF gốc và bản scan giả lập của nó), tiêu đề "WORK EXPERIENCE" nằm ngay dưới bảng kỹ năng bị Azure gộp thành **hàng cuối của bảng**: ô đầu có chữ, ô còn lại rỗng.

Đã kiểm tra trên kết quả thô của Azure (cả 2 bản cho kết quả giống nhau) xem có tín hiệu nào phân biệt được hàng này với một hàng hợp lệ như `TỔNG CỘNG | (trống)` không:
- **`role`:** paragraph trong ô không có nhãn. Azure chỉ gắn `sectionHeading` cho paragraph nằm ngoài bảng.
- **`cell.kind`:** không có (ô thường).
- **`sections`:** paragraph này chỉ nằm trong bảng, không thuộc section nào.
- **Khoảng cách giữa các hàng:** hàng cuối không cách xa hơn các hàng khác.

**Quyết định:** không tự tách. Mọi quy tắc còn lại đều phải đoán theo nội dung chữ (IN HOA, các ô khác rỗng), nên có nguy cơ kéo nhầm hàng tổng cộng ra khỏi bảng báo giá. Đây chính là loại biểu mẫu mà tính năng nhắm tới. Admin tự sửa khi rà soát. Nên xem lại khi có bản scan thật cho thấy lỗi này xảy ra thường xuyên.
