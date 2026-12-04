# Spec: Giữ bố cục cho mẫu tạo từ bản scan

Status: ready-for-agent

Bản tiếng Anh: [spec.md](spec.md).

Spec này nối tiếp [scan-template-upload/spec.vi.md](../scan-template-upload/spec.vi.md), vốn đã loại "tái tạo bố cục chính xác từng pixel" ra khỏi phạm vi. Spec này cũng không nhắm tới chính xác từng pixel. Mục tiêu là **cấu trúc** của bản nháp (cột, xuống dòng, căn lề, nhấn mạnh, cỡ chữ tương đối) đủ giống bản scan để admin chỉ phải sửa chữ, không phải sửa bố cục.

## 1. Bối cảnh

Một bản scan thật, `Giấy tạm hoãn NVQS.png` (giấy chứng nhận của trường đại học để tạm hoãn nghĩa vụ quân sự, trình bày theo Nghị định 30/2020), cho ra bản nháp đúng chữ nhưng sai bố cục:

| Trong bản scan | Trong bản nháp | Nguyên nhân trong code |
|---|---|---|
| Phần đầu giấy 2 cột: cơ quan (trái) / quốc hiệu và tiêu ngữ (phải) | Hai đoạn chồng lên nhau; khối cơ quan căn trái hết khổ giấy | `azureLayoutToPages` chỉ giữ thứ tự đọc và bỏ toạ độ; căn lề được đo theo cả trang, không theo cột |
| Khối nhiều dòng ("GIẤY CHỨNG NHẬN SINH VIÊN / ĐỂ ĐƯỢC TẠM HOÃN…") | Các dòng bị nối thành một | `cleanText` đổi mọi `\n` thành dấu cách |
| Dòng đậm "HIỆU TRƯỞNG…" rồi dòng nghiêng "Căn cứ…" | Một đoạn thường | Azure trả về chung một paragraph; không đọc kiểu chữ |
| Thông tin xếp 2 cột (Sinh viên / Mã số sinh viên…) | Một cột | Lưới không kẻ viền không được nhận là bảng |
| Khối ký tên ở góc dưới bên phải, căn giữa trong cột | `<h3>` căn trái, lẫn chữ của con dấu đỏ ("XÂY", "BỘ", "ĐẠI HỌC GIAO THÔNG…") | Chỉ lọc chữ viết tay, không lọc chữ con dấu |
| Tiêu đề ≈ 15–16pt, phần đầu giấy ≈ 12–13pt, thân bài 13pt | Cỡ chữ cố định theo CSS `.paper` (p 13pt, h2 14pt, h3 13pt) | Azure không trả cỡ chữ; sanitizer xoá `font-size`; Tiptap không có mark cỡ chữ |

Các sửa đổi phải đúng với **các bản scan sau này nói chung**, không chỉ với file này. Bộ dữ liệu đánh giá và các nguyên tắc dưới đây có mục đích chống "học vẹt" (overfitting).

## 2. Mục tiêu / Ngoài phạm vi

**Mục tiêu**
- G1. Một bộ công cụ đánh giá đo được: tập kết quả OCR đã ghi lại, cấu trúc mong đợi gán nhãn tay, và điểm cho từng mẫu, chạy cùng `npm test`.
- G2. Giữ xuống dòng trong khối căn giữa hoặc căn phải (phần đầu giấy, tiêu đề, khối ký tên).
- G3. Dựng lại các khối nằm cạnh nhau (phần đầu giấy 2 cột, lưới thông tin 2 cột, khối ký tên) thành bảng bố cục không viền.
- G4. Bỏ chữ của con dấu không thuộc nội dung mẫu.
- G5. Phân loại cỡ chữ của từng khối so với chữ thân bài của trang (nhỏ hơn / thân bài / lớn hơn / lớn nhất) và chuyển sang các thẻ đang có.

**Đã quyết định (2026-12-04, xem mục 10)**
- D1. **Không làm:** không dùng add-on trả phí của Azure (`styleFont`). Chữ đậm chỉ đến từ quy tắc văn bản hành chính (quốc hiệu và tiêu ngữ in đậm, như hiện tại); định dạng khác để admin tự chỉnh trong Tiptap Editor.
- D2. **Không làm:** không đoán cỡ chữ chính xác. Phân loại cỡ chữ tương đối (G5) là đủ.
- D3. **Hoãn lại:** biến giá trị đã điền của giấy đã điền thành chỗ trống (`Sinh viên: Nguyễn…` → `Sinh viên: [Sinh viên]`) làm sau cùng, dưới dạng tuỳ chọn bật/tắt, khi phần bố cục đã ổn định (ticket 8).

**Ngoài phạm vi**
- Logo, hình ảnh, con dấu và chữ ký dưới dạng ảnh.
- Bảng lồng nhau, trang bị xoay, văn bản chạy nhiều cột (kiểu báo).
- Cỡ chữ tuyệt đối tính bằng point (chỉ phân loại tương đối, xem G5).
- Đổi engine OCR.

## 3. Nguyên tắc (chống học vẹt)

1. **Hình học trước, luật theo loại văn bản sau.** Luật chung chỉ dùng toạ độ mà file nào cũng có (polygon của từng dòng, kích thước trang). Luật riêng cho văn bản hành chính Việt Nam (phần đầu giấy và khối ký tên theo Nghị định 30) chỉ chạy khi tìm thấy dấu hiệu nhận biết (quốc hiệu, chức danh ký "TL./KT./Q. …") và không bao giờ thay đổi văn bản khác.
2. **Chỉ dùng ngưỡng tương đối.** Mọi ngưỡng là tỉ lệ so với chiều rộng vùng nội dung của trang hoặc chiều cao dòng trung vị của trang. Không dùng hằng số pixel hay inch, vì bản scan có độ phân giải bất kỳ và ảnh chụp điện thoại thường bị cắt mép.
3. **Không chắc thì giữ như hiện tại.** Chỉ xuất bảng bố cục khi bằng chứng rõ ràng (mục 5, FR-L2). Bố cục sai còn tệ hơn bố cục phẳng.
4. **Một luật chỉ được giữ nếu tăng tổng điểm của bộ mẫu mà không làm mẫu nào tệ đi** (mục 4.4).
5. **Không phụ thuộc engine.** Thông tin hình học mới nằm trong kiểu dữ liệu trung lập `OcrPage`/`OcrBlock` (NFR-07 của spec gốc); `buildDraft` không bao giờ đọc kiểu dữ liệu của Azure.

## 4. Bộ mẫu và công cụ đánh giá

### 4.1 Các mẫu

| Nguồn | Số mẫu | Ghi chú |
|---|---|---|
| Giấy chứng nhận NVQS (scan thật) | 1 | Phần đầu giấy và lưới thông tin 2 cột, con dấu, chữ ký, chữ nghiêng. Có dữ liệu cá nhân, xem mục 9 |
| Mẫu gốc của `ocrbench`, bản render sạch | 7 | `backend/public/templates/*.docx` render ra ảnh PNG khổ A4 (cách làm trong [ocr-research.vi.md](../scan-template-upload/ocr-research.vi.md)) |
| Mẫu gốc của `ocrbench`, bản "scan" làm xấu | 7 | Cùng ảnh trên, qua `ocrbench/degrade.py` (nghiêng, mờ, nhiễu, nén JPEG) |

Tổng 15 mẫu (một mẫu gốc có thể dài 2 trang), chỉ gọi OCR một lần (nằm gọn trong hạn mức miễn phí F0). Sau này thêm bản scan thật cũng làm theo cách đó; thêm mẫu không được cần sửa code.

Bước render không cần package mới và không cần thư viện Python:
- `backend/scripts/scan-corpus/render.ts` điều khiển Chrome đã cài sẵn qua DevTools protocol (`WebSocket` có sẵn trong Node), dàn HTML của mẫu (từ `docxToHtml`) lên các trang A4 với style `.paper` của editor, rồi chụp từng trang ở khoảng 240 DPI.
- Bản "scan" được tạo ngay trong trang đó bằng canvas, với các thông số của `ocrbench/degrade.py` (thu nhỏ 80%, xoay ±0.8–1.2°, làm mờ, nền giấy xám, nhiễu, JPEG q=60) và một seed ngẫu nhiên cố định, nên render lại vẫn ra cùng kết quả.
- Các trang của mỗi mẫu được ghép thành một PDF chỉ chứa ảnh bằng `pdf-lib` (đã có trong dependency), giống một bản scan nhiều trang thật.
- File làm việc nằm trong thư mục `backend/storage/scan-corpus/` đã bị git bỏ qua.

### 4.2 Ghi kết quả OCR

- Một script chỉ dùng khi phát triển, `backend/scripts/scan-corpus/record.ts`, gửi từng file mẫu tới `AzureLayoutOcrEngine` đang cấu hình và lưu nguyên `analyzeResult` **thô** của mỗi request. Script này không bao giờ chạy trong test hay CI.
- Fixture nằm ở `backend/test/fixtures/scan/<id>/analyze.json`, dạng `{ "chunks": [{ "firstPage": 1, "result": <analyzeResult> }, …] }` (mỗi request một chunk; gói F0 đọc 2 trang mỗi request). Ảnh gốc **không** được commit (ảnh render từ mẫu gốc có thể tạo lại; ảnh NVQS là dữ liệu cá nhân).
- Để phát lại các chunk đúng như production, phần tính lệch số trang của engine được tách thành một hàm thuần được export (`pagesFromChunks`), dùng chung cho `recognize()` và test; lời gọi một request trở thành phương thức public `analyzeRange()`. Hành vi không đổi.
- Interface `AzureAnalyzeResult` của mapper có thêm các trường mà luật mới cần đọc: `pages[].unit`, `pages[].height`, `pages[].lines[]` (`content`, `polygon`, `spans`).

### 4.3 Cấu trúc mong đợi

Mỗi mẫu có một file `expected.json`: danh sách khối theo thứ tự, mỗi khối nhận diện bằng một đoạn chữ ngắn (anchor), chỉ ghi các thuộc tính cần chấm điểm. Với các mẫu gốc, file này được **sinh tự động** từ chính HTML của mẫu (`docxToHtml`), nên phản ánh văn bản gốc chứ không phải kết quả hiện tại. Với bản scan thật, file được viết tay:

```json
{
  "blocks": [
    { "anchor": "BỘ XÂY DỰNG", "row": "header", "column": 1, "align": "center", "lines": 3 },
    { "anchor": "CỘNG HÒA XÃ HỘI", "row": "header", "column": 2, "align": "center", "lines": 2 },
    { "anchor": "GIẤY CHỨNG NHẬN SINH VIÊN", "align": "center", "lines": 2, "size": "largest" },
    { "anchor": "Sinh viên:", "row": "student", "column": 1 },
    { "anchor": "Mã số sinh viên:", "row": "student", "column": 2 },
    { "anchor": "TL. HIỆU TRƯỞNG", "row": "signature", "column": 2, "align": "center" }
  ],
  "absent": [
    { "block": "ĐẠI HỌC GIAO THÔNG VẬN TẢI THÀNH PHỐ HỒ CHÍ MINH" },
    { "contains": "XÂY TL." },
    { "contains": "BỘ TS." }
  ]
}
```

- Thuộc tính không ghi cho một khối thì không chấm.
- `row` là nhãn, không phải số thứ tự: các khối cùng nhãn phải nằm trên cùng một hàng của bảng bố cục, ở đúng `column`.
- `absent` liệt kê nhiễu không được xuất hiện (chữ con dấu). `block` khớp toàn bộ chữ của một khối; `contains` khớp một đoạn chữ ở bất kỳ đâu trong bản nháp.
- Giá trị mong đợi sinh tự động cho mẫu gốc: `align` lấy từ `text-align` của đoạn, `lines` = số `<br>` + 1, `size` lấy từ CSS khi render so với chữ thân bài 13pt (`h1` 16pt → `larger`, `h2`/`h3`/`p` → `body`). Ô trong bảng chỉ được chấm có mặt hay không.
- Trong bản nháp, loại cỡ chữ được đọc ngược từ thẻ: `h1` → `largest`, `h2` → `larger`, còn lại → `body`.

### 4.4 Chấm điểm

- Một bộ test Jest (`ocr-layout.corpus.spec.ts`) chạy `azureLayoutToPages` + `buildDraft` trên từng fixture, phân tích HTML, và chấm từng thuộc tính mong đợi là đúng/sai: **hàng/cột**, **căn lề**, **số dòng**, **loại cỡ chữ**, **không có nhiễu**, **có mặt** (tìm thấy anchor hay không), cùng với CER của chữ (dùng lại cách chuẩn hoá của `ocrbench/score.py`). Chữ tham chiếu để tính CER là chữ của chính mẫu với mẫu gốc, và file `gt.txt` viết tay, đã ẩn danh với bản scan thật.
- Điểm được so với một baseline đã commit, `test/fixtures/scan/baseline.json`. Bộ test **thất bại nếu điểm của bất kỳ mẫu nào giảm**; khi điểm tăng thì tạo lại baseline trong cùng commit (`npm run scan:baseline`).
- Commit đầu tiên ghi kết quả của code hiện tại làm baseline, để mỗi luật sau này đều thấy rõ tác dụng.

## 5. Yêu cầu chức năng

- **FR-L1. Xuống dòng** (cài đặt trong `scan/layout-rules.ts`, ticket 03). Ranh giới dòng lấy từ `pages[].lines`, ghép với paragraph theo span. Chỉ áp dụng cho khối có toạ độ và có chữ của các dòng ghép lại khớp với chữ của khối; nếu không, giữ kết quả như hiện tại.
  - **Tách khối bị gộp trước.** Engine đôi khi gộp hai đoạn (tiêu đề với phụ đề, đề mục với dòng ngày tháng căn phải). Một khối mới bắt đầu giữa hai dòng khi (a) căn lề của chúng khác nhau (cả hai đều xác định được; dòng rộng quá 85% vùng nội dung thì không xác định căn lề) và tâm ngang của chúng lệch nhau quá 10% chiều rộng vùng nội dung (bổ sung ở ticket 06: khối ký tên gần lề phải có dòng rộng nhất bị coi là "căn phải", các dòng khác "căn trái", dù cùng một tâm), hoặc (b) trong khối được đánh dấu `title`/`heading`, một dòng IN HOA được nối tiếp bằng một dòng không in hoa. Quốc hiệu và tiêu ngữ không bao giờ bị tách rời. Các phần sau phần đầu trở thành đoạn thường; căn lề của chúng được đo trên chính các dòng của chúng.
  - **Rồi mới ngắt hoặc nối dòng.** Một khối là *đoạn tự xuống dòng* khi mọi dòng thẳng mép trái (±2% chiều rộng vùng nội dung) và mọi dòng trừ dòng cuối chạm tới trong khoảng 15% so với mép phải vùng nội dung; khối này được nối dòng như hiện tại. Mọi khối nhiều dòng khác giữ các dòng bằng `<br>`.
  - Quốc hiệu và tiêu ngữ trong cùng một khối được xuất thành `<strong>…</strong><br><strong><u>…</u></strong>`, giống các mẫu gốc.
  - Vùng nội dung tính cả bảng (không tính bảng thì một tiêu đề căn giữa có thể là dòng rộng nhất và bị coi là căn phải).
  - **Không dùng chiều cao dòng** (bản nháp đầu được duyệt tách khi tỉ lệ chiều cao ≥ 1,15). Đo trên corpus: các dòng cùng cỡ chữ chênh nhau tới 1,17 lần trên bản render sạch (chữ hoa có dấu chồng so với chữ thường), và tới 1,68 lần trên bản scan nghiêng (khung bao theo trục của một dòng nghiêng cao lên theo độ dài dòng), trùng với khoảng chênh của tiêu đề 16pt trên chữ 13pt (1,17–1,25 lần). Luật chiều cao đã tách nhầm quốc hiệu khỏi tiêu ngữ ở `don-xin-nghi-phep`.
- **FR-L2. Hàng và cột** (cài đặt trong `scan/layout-table.ts`, ticket 05; chạy sau FR-L4 và bước tách khối của FR-L1).
  - Các khối được gom thành một hàng khi phần chiều cao của chúng chồng lên nhau ít nhất 50% chiều cao của khối thấp hơn.
  - Một hàng chỉ thành bảng bố cục khi có từ 2 khối trở lên, cách nhau một khoảng ngang ít nhất **2%** chiều rộng vùng nội dung (ngưỡng 5% của bản nháp đầu bỏ sót phần đầu giấy NVQS, vốn có hai cột cách nhau 2,8%; Azure chỉ trả về hai paragraph trên cùng một dòng khi giữa chúng có khoảng trống thấy được), và không khối nào rộng quá 60% chiều rộng đó.
  - Các hàng liền nhau có cùng điểm bắt đầu cột (±5% chiều rộng nội dung) được gộp vào một bảng bố cục (lưới thông tin). Một khối đứng riêng nằm giữa hai hàng của bảng được đưa vào bảng khi nó nằm gọn trong một cột (các ô còn lại để trống); khối đứng riêng sau hàng cuối thì không.
  - Bảng được đặt ở vị trí của khối đầu tiên của nó theo thứ tự đọc. Phạm vi mỗi cột chạy từ điểm bắt đầu của cột đó tới điểm bắt đầu của cột kế tiếp (cột đầu tính từ mép trái vùng nội dung, cột cuối tới mép phải).
  - Căn lề của một khối trong bảng bố cục được đo theo cột của nó, không theo cả trang; việc nhận biết đoạn tự xuống dòng (FR-L1) cũng vậy.
  - Khối có các dòng giữ riêng (FR-L1) lấy căn lề mà đa số các dòng của nó có; dòng rộng hết khổ không tính. Áp dụng cả trên trang lẫn trong ô.
  - Trong ô bảng, luật "dòng IN HOA ở đầu trang chưa có tiêu đề là đề mục lớn" không áp dụng: các cột phần đầu giấy (tên cơ quan, chức danh ký) không bao giờ là tiêu đề văn bản.
- **FR-L3. Mẫu văn bản hành chính** (cài đặt trong `scan/vn-admin-layout.ts`, ticket 06; chỉ khi trang có quốc hiệu; chạy trước FR-L2).
  - Phần đầu giấy: bảng 2 cột do FR-L2 dựng; mọi ô của hàng chứa quốc hiệu được căn giữa.
  - Khối ký tên: khối cuối cùng ở phần phải vùng nội dung (mép trái ≥ 40% chiều rộng) có dòng đầu là chức danh ký (`TL.`, `KT.`, `Q.`, `TM.`, `TUQ.` theo sau là chữ in hoa, hoặc một dòng IN HOA không phải quốc hiệu hay tiêu ngữ), cùng các khối chức danh nằm ngay trên nó (`KT. GIÁM ĐỐC` trên `PHÓ GIÁM ĐỐC`) và mọi khối ở phần phải nằm dưới chúng. Khối này phải nằm cuối trang (không có khối hay bảng nào khác bên dưới mép trên của nó) và có phần thân bài phía trên (một khối bắt đầu trong khoảng 30% chiều rộng tính từ mép trái). Nó được đưa vào cột phải của một bảng bố cục 1 hàng, căn giữa; ranh giới cột là điểm giữa vùng nội dung, hoặc mép trái của khối ký tên nếu mép đó lệch về bên trái hơn.
  - Nơi nhận: các khối ở phần trái nằm ngang tầm khối ký tên ("Nơi nhận: …") được đưa vào cột trái, giữ căn lề riêng; nếu không có thì ô trái để trống.
  - **Cần kiểm lại:** ngưỡng 40% / 30% và luật "Nơi nhận" lấy từ một bản scan thật (NVQS, không có "Nơi nhận") và unit test; cần đo lại khi bổ sung công văn, quyết định thật vào corpus.
- **FR-L4. Chữ con dấu** (cài đặt trong `dropStampLines` của `scan/layout-rules.ts`, ticket 04; chạy trước FR-L1). Chỉ xét các dòng thuộc khối chữ có toạ độ và có chữ của các dòng ghép lại khớp với chữ của khối (ô trong bảng không bao giờ bị đụng). Chiều cao là `OcrLine.height`, đo vuông góc với hướng chữ từ hai cạnh bên của polygon, nên độ nghiêng của trang không làm nó cao lên. Bỏ một dòng khi
  - (a) dòng nghiêng lệch quá 10° so với góc chủ đạo của trang (trung vị góc các dòng), hoặc
  - (b) chiều cao của dòng nhỏ hơn 0,78 × trung vị chiều cao dòng của trang **và** dòng nằm trong một cụm: đè lên khung của một dòng cỡ thường, hoặc có một dòng nhỏ khác cùng chung một phần chiều ngang và cách nó chưa tới một chiều cao dòng trung vị.
  - Số đo trên corpus: dòng chữ con dấu 0,62–0,72 (chữ ở mép con dấu nghiêng −90°); dòng ngắn hợp lệ trong bảng thấp nhất 0,72, ngoài bảng từ 0,84 trở lên; độ nghiêng hợp lệ ≤ 1,2°. Điều kiện cụm bảo vệ các dòng nhỏ đứng riêng (số trang, chú thích). Luật trong bản nháp đầu (chồng lấn ≥ 30% và chênh chiều cao 25%) sẽ bỏ sót chữ "XÂY" (nghiêng −1,2°, gần như không chồng lấn).
  - Khối mất các dòng bị bỏ (chữ được ghép lại từ các dòng còn lại, căn lề được đo lại) hoặc biến mất khi không còn dòng nào. Chữ bị bỏ được liệt kê trong kết quả nháp (`droppedText`, theo thứ tự đọc) và hiển thị ở màn hình duyệt; không bao giờ mất âm thầm.
- **FR-L5. Loại cỡ chữ tương đối.** Chiều cao dòng trung vị của mỗi khối được so với chiều cao dòng trung vị của thân bài trên trang: `< 0.9` nhỏ hơn, `0.9–1.15` thân bài, `1.15–1.4` lớn hơn, `> 1.4` lớn nhất. `largest` → `<h1>`, `larger` → `<h2>`, còn lại theo luật hiện tại. Nếu engine trả về vai trò `title`/`sectionHeading` thì vai trò đó vẫn được ưu tiên khi chọn thẻ. **Ghi chú từ ticket 03:** chiều cao khung bao thô quá nhiễu cho các ngưỡng này (xem FR-L1); ticket 07 phải đo một chiều cao ổn định hơn trước (vuông góc với góc nghiêng của chữ, so giữa các dòng cùng kiểu hoa/thường) rồi kiểm tra lại ngưỡng trên corpus.

## 6. Thay đổi mô hình dữ liệu (không phụ thuộc engine)

```ts
interface OcrLine { text: string; box: Box }            // box: chuẩn hoá 0..1 theo chiều rộng/cao trang
interface Box { x0: number; y0: number; x1: number; y1: number; angle: number }

type OcrBlock =
  | { kind: 'title' | 'heading' | 'paragraph'; text: string; align: BlockAlign; lines: OcrLine[]; box: Box }
  | { kind: 'table'; rows: number; cols: number; cells: OcrTableCell[]; box: Box };
```

Toạ độ được chuẩn hoá theo trang để các luật sau này không phụ thuộc độ phân giải (nguyên tắc 2). `align` được giữ để tương thích; các luật mới tính căn lề từ `box`.

## 7. Thay đổi HTML và editor

Bảng bố cục là một `<table>` bình thường được đánh dấu là bố cục để hiển thị không viền:

- `buildDraft` xuất `<table class="layout">` với độ rộng cột đặt bằng `colwidth` (px, trên chiều rộng chữ 605 px của trang A4) ở từng ô, đúng thứ Tiptap đọc; ô trống chứa `<p></p>`.
- Sanitizer của backend: `allowedClasses: { table: ['layout'] }` (mọi class khác, và class trên mọi thẻ khác, đều bị xoá). DOMPurify ở frontend vốn đã giữ class.
- Tiptap (`frontend/src/components/layout-table.ts`): extension Table có thêm attribute `layout`, đọc từ và ghi ra `class="layout"`, cùng một node view gắn class lên bảng nó vẽ (`TableView` mặc định không chép attribute nào). Cả hai editor đều dùng. Không thêm package.
- CSS: `.paper table.layout td, .paper table.layout th { border: none; padding: 0 4px; vertical-align: top; }`; chỉ trong editor có thêm viền nét đứt nhạt để thấy các ô (bỏ khi in).
- **Vòng lưu–đọc Word (ticket 05b).** `html-to-docx` không ghi được bảng không viền (`border: 0` vẫn sinh viền ô kiểu single), và mammoth bỏ viền khi đọc vào. `common/utils/docx.ts`, dùng `jszip` (đã duyệt làm dependency trực tiếp; vốn đã được cài qua mammoth và html-to-docx):
  - `htmlToDocx` (dùng khi lưu mẫu từ scan và khi xuất Word tài liệu) đặt viền bảng và viền ô của mỗi bảng bố cục thành `w:val="nil"`, là bảng không viền chuẩn của Word, ghép bảng HTML với bảng Word theo thứ tự trong văn bản; khi không khớp một-một (bảng lồng nhau), giữ cách xuất thường.
  - `docxLayoutTables` cho biết bảng Word nào có toàn bộ viền là nil; `docxToHtml` gắn `class="layout"` cho các bảng đó. Bảng không có viền tường minh (bản xuất cũ, mẫu Word) vẫn là bảng thường.
- `<br>` trong `<p>` đã được sanitizer cho phép và Tiptap hỗ trợ (HardBreak).
- Response API: thêm `droppedText: string[]` vào kết quả nháp scan (chỉ thêm; các trường hiện có giữ nguyên).

## 8. Tiêu chí nghiệm thu

1. Bộ test đánh giá chạy trong `npm test` mà không cần mạng, và baseline từ code hiện tại được commit trước tiên.
2. Mẫu NVQS: phần đầu giấy 2 cột, tiêu đề 2 dòng, lưới thông tin 2 cột, khối ký tên ở cột phải, không có chữ con dấu nào trong `absent`.
3. Không mẫu gốc nào (bản sạch hay bản làm xấu) có điểm thấp hơn baseline ở bất kỳ thuộc tính nào; CER của chữ không tăng.
4. Bảng bố cục đi qua trọn vòng: bản nháp → editor → lưu thành `.docx` → xem trước, không hiện viền.
5. Các test unit và e2e hiện có của `scan/` vẫn pass, trừ các test đang kiểm tra HTML phẳng kiểu cũ; những test đó được sửa trong cùng commit và ghi rõ lý do.

## 9. Quyền riêng tư

Bản scan NVQS chứa họ tên, mã số, ngày sinh và nơi thường trú của một sinh viên thật.
- Ảnh không bao giờ được commit (vẫn nằm trong thư mục `storage/` đã bị git bỏ qua).
- Trước khi commit `analyze.json` của ảnh này, script ghi kết quả thay các giá trị cá nhân bằng giá trị giả **cùng độ dài** (để offset span của Azure vẫn đúng), dùng một bảng thay thế lưu ngoài repo.
- Quy tắc này áp dụng cho mọi bản scan thật được thêm sau này.

## 10. Quyết định (2026-12-04)

1. **D1 – `styleFont`: không làm.** Không dùng add-on trả phí của Azure. Định dạng chỉ đến từ cách miễn phí: quy tắc văn bản hành chính (quốc hiệu và tiêu ngữ in đậm) và admin tự chỉnh trong Tiptap.
2. **D2 – cỡ chữ chính xác: không làm.** Phân loại cỡ chữ tương đối (FR-L5) là đủ.
3. **D3 – chỗ trống từ giấy đã điền: hoãn** đến cuối, dưới dạng tuỳ chọn bật/tắt khi bố cục đã ổn định (ticket 8).
4. **Thêm bản scan thật: đồng ý.** Ticket 1 hoàn thành với 15 mẫu chuẩn; sau đó nhóm bổ sung 5–10 bản scan thật vào `test/fixtures/scan/`.

## 11. Ticket

Các file trong [issues/](issues/).

1. Bộ công cụ đánh giá: script render và ghi kết quả OCR, ẩn danh hoá, `expected.json` cho 15 mẫu, bộ test chấm điểm, baseline từ code hiện tại.
2. Hình học không phụ thuộc engine: `OcrLine`/`Box` trong `ocr.types.ts`, mapper đọc `lines`/`unit`/`height`.
3. FR-L1 xuống dòng.
4. FR-L4 lọc chữ con dấu + `droppedText`.
5. FR-L2 hàng/cột + bảng bố cục (backend, sanitizer, Tiptap, CSS, kiểm tra xuất Word).
6. FR-L3 mẫu văn bản hành chính.
7. FR-L5 loại cỡ chữ tương đối.
8. (Làm sau, tuỳ chọn) D3 chỗ trống từ giấy đã điền.

Các ticket 3–8 đều cập nhật baseline và không được làm giảm điểm của mẫu nào.

## Comments
