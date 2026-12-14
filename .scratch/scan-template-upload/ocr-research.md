# Research: Vietnamese OCR engines for uploading templates from scans

Date: 2026-12-03 · Related: [spec.md](spec.md), open question 1

Vietnamese translation: [ocr-research.vi.md](ocr-research.vi.md).

## TL;DR

- **No engine can be used "as is".** The two most popular engines (DeepDoc, PaddleOCR with `lang='vi'`) have character sets missing most Vietnamese letters with diacritics, so they misread at the root.
- **The best local engine is PaddleOCR (text detection only) combined with VietOCR (recognition):** CER about 4–5%, keeps tables. But it runs at **107–137 seconds/page** on the test machine's CPU, is heavy to install (about 2 GB) and broke twice during installation.
- **Tesseract** is the easiest to integrate (runs directly in NestJS, about 1.5 seconds/page) and reads plain text well, but **misses every bordered table and large-font title**.
- **No engine keeps more than 63% of `[...]` blanks intact.** Blank detection must be robust to noise, and the admin must review.
- **Recommendation:** put engines behind a shared `OcrEngine` interface. The main engine is a cloud service that returns tables and per-word confidence (Azure Document Intelligence – Layout), chosen after a trial run with real scans. The self-hosted option (Paddle + VietOCR) is only for when policy forbids data leaving the premises.

## 1. Benchmark method

- **Data:** the project's 7 seed templates (3,948 characters, 943 words, 139 `[...]` blanks). Each template was rendered with headless Chrome to an A4 image at about 240 DPI (the **clean** set), then a simulated **scan** set was made: scaled down to 80%, rotated ±0.8–1.2°, blurred, grey paper background, noise and JPEG compression at q=60.
- **Ground truth:** taken from the `.docx` files themselves (mammoth `extractRawText`).
- **Metrics:**
  - CER/WER: Levenshtein distance on text normalised to NFC and whitespace.
  - `CER_no_diacritics`: CER after stripping diacritics. If CER is close to `CER_no_diacritics`, the errors are mostly not diacritics but missing text, lost tables or wrong order.
  - Share of `[...]` blanks kept intact.
- **Environment:** Windows 11, CPU only, Python 3.12, Node 22. PaddleOCR 3.8 (paddlepaddle 3.3.1), VietOCR `vgg_transformer` (torch 2.15 CPU), tesseract.js (default `vie` model).
- **Scripts:** [ocrbench/](ocrbench/).

**Limitations:** these are images rendered from Word files, so they are cleaner than real scans (no red stamps, signatures, crumpled paper or dotted `.....` lines). Treat the numbers as an **upper bound** on accuracy. The cloud engines **were not run** because there were no API keys; they were assessed from official documentation only.

## 2. Results

| Engine | Image set | CER | WER | CER without diacritics | `[...]` blanks kept | Seconds/page (CPU) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| **Paddle (detection) + VietOCR (recognition)** | clean | **4.6%** | **12.9%** | 4.4% | 56% | 137 |
| | scan | **4.2%** | **10.9%** | 4.0% | 63% | 107 |
| PaddleOCR `lang='vi'` | clean | 12.3% | 52.6% | 10.5% | 35% | 113 |
| | scan | 13.5% | 55.1% | 9.8% | 41% | 84 |
| tesseract.js `vie` | clean | 14.0% | 21.8% | 13.4% | 61% | 1.8 |
| | scan | 17.2% | 25.8% | 16.6% | 60% | 1.2 |
| DeepDoc (RAGFlow) | — | not run | ≥ 68% (lower bound, inferred from the character set) | — | — | — |

### Reading the results

**Paddle + VietOCR**
- Diacritics are almost all correct.
- Reads whole tables in the right row order and keeps large titles.
- The remaining errors are mostly symbols: `[..]` becomes `1.1` or `[-..1`, and `—` becomes `?` because it is not in VietOCR's character set.
- Most of the run time is the text detection step, with oneDNN disabled (see section 3).

**PaddleOCR `lang='vi'`**
- With `lang='vi'`, PaddleOCR 3.8 **silently picks the generic `PP-OCRv6_medium_rec` model**. That model **lacks 44 of the 59 Vietnamese letters with tone marks**, and the library gives no warning.
- As a result letters are dropped: "Địa chỉ" becomes "Đa chi", "Số điện thoại" becomes "S din thoi".

**tesseract.js**
- Reads plain text very well, with nearly all diacritics correct.
- But it **skips both bordered tables and large-font titles** ("BẢNG BÁO GIÁ" is lost), even with a different page segmentation mode (PSM 6).
- Often reads `[` as `|` or `/`, and `]` as `J`.

**DeepDoc**
- The `ocr.res` character set has 6,622 characters, contains only 9 of the 67 Vietnamese letters with diacritics, and lacks even `ă â đ ê ô ơ ư`.
- On the seed templates, 68.2% of words contain a character the model cannot output.

## 3. Integration and stability

| Criterion | tesseract.js | Paddle + VietOCR (self-hosted) | Azure Doc Intelligence (Layout) | Google Cloud Vision | Claude vision (LLM) |
| --- | --- | --- | --- | --- | --- |
| Printed Vietnamese | Yes (`vie`) | Yes (VietOCR); Paddle `vi` lacks diacritics | Yes, Read and Layout v4.0/v3.1 (official) | Yes (`vi`, priority evaluation group) | Yes; not measured |
| Tables / layout | Loses bordered tables | Lines/rows; table structure must be built by hand | Yes: tables (cells, merged cells), paragraph roles (title, heading), markdown + HTML table output | No table structure | Generates HTML with tables |
| Per-word confidence (FR-08) | Yes | Yes | Yes | Yes | No |
| NestJS integration | npm package, runs in process (separate worker) | Needs an extra Python service (FastAPI), deployed and monitored separately | REST/JS SDK over HTTP | REST/Node SDK; PDFs processed asynchronously via Cloud Storage | `@anthropic-ai/sdk` SDK |
| Size / dependencies | Model about 10–20 MB | About 2 GB (paddle + torch + models) | None | None | None |
| Speed | 1–2 seconds/page | 107–137 seconds/page (CPU, no oneDNN); needs a GPU or optimisation | Not measured | Not measured | Not measured |
| Cost | 0 | Infrastructure (CPU/GPU) | F0 tier free for 500 pages/month, max 2 pages/request, 4 MB/file; S0 price: **not obtained** | First 1,000 units free per month; DOCUMENT_TEXT_DETECTION price **not verified** | Estimated about $0.02/page with Sonnet 5.5 (see below) |
| Data leaves the premises | No | No | Yes | Yes (EU/US endpoints available) | Yes |
| Stability / maintenance | Actively maintained; v6 fixed a long-standing memory leak (PR #977); reuse the worker | **Hit 2 errors in the trial:** (1) paddle 3.3.1 has a oneDNN bug on Windows (`ConvertPirAttribute2RuntimeAttribute not support`), so mkldnn had to be disabled, making it very slow; (2) VietOCR imports `pkg_resources`, so `setuptools<81` had to be pinned. VietOCR (pbcquoc) shows no recent activity. | Azure SLA; versioned API | Google SLA | May paraphrase or "correct" text instead of transcribing verbatim; needs admin review |

**Claude cost estimate:** each A4 page is about 1.5–3k image input tokens and about 1.5k HTML output tokens. With Claude Sonnet 5.5 ($2 / $10 per million tokens), a page costs about $0.02. This is only an estimate; measure again with `count_tokens` on real images.

## 4. Conclusions for the project

1. Separate the **OCR engine** from the **post-OCR processing** (blank detection, titles, HTML building). Post-processing is shared by every engine, so the engine can be swapped without changing the flow.
2. If scans may be sent out (blank templates usually contain no personal data): choose **Azure Document Intelligence – Layout**. It is the only engine that both officially supports Vietnamese and returns tables, title roles and per-word confidence, matching FR-06, FR-08 and the HTML build step directly. Claude vision is the alternative to compare against.
3. If scans may **not** be sent out: use a Python service running Paddle (detection) + VietOCR (recognition). Accept that it needs a GPU or ONNX optimisation to reach ≤ 10 seconds/page, and that library versions must be pinned.
4. **Do not use** DeepDoc or PaddleOCR `lang='vi'` for recognition. Do not use tesseract.js as the main engine because it loses tables.
5. **Before deciding:** rerun `ocrbench/` on 10–20 **real** scans (with dotted lines, red stamps, phone photos) for the 2 candidate cloud engines.

## Sources

- DeepDoc `ocr.res`: https://huggingface.co/InfiniFlow/deepdoc/tree/main
- Azure DI, OCR languages: https://learn.microsoft.com/en-us/azure/ai-services/document-intelligence/language-support/ocr
- Azure DI Layout: https://learn.microsoft.com/en-us/azure/ai-services/document-intelligence/prebuilt/layout
- Azure DI, service limits: https://learn.microsoft.com/en-us/azure/ai-services/document-intelligence/service-limits
- Azure DI, pricing: https://azure.microsoft.com/en-us/pricing/details/ai-document-intelligence/
- Google Vision, languages: https://docs.cloud.google.com/vision/docs/languages
- Google Vision, PDF/TIFF: https://docs.cloud.google.com/vision/docs/pdf
- PP-OCRv5 multilingual: https://paddlepaddle.github.io/PaddleOCR/main/en/version3.x/algorithm/PP-OCRv5/PP-OCRv5_multi_languages.html
- tesseract.js v6 (memory leak fix): https://newreleases.io/project/npm/tesseract.js/release/6.0.0
- Survey of Vietnamese text recognition: https://arxiv.org/html/2506.05061v1
- VieSVTR (VietOCR baseline on scene/receipt images): https://huggingface.co/ngocthua830/viesvtr

## 5. Addendum 2026-12-03: measuring Azure Document Intelligence (Layout, F0 tier)

Run on the same 14 images as section 1, through the project's `AzureLayoutOcrEngine`.

| Engine | Image set | CER (score.py) | WER (score.py) | Normalised CER | Normalised WER | Seconds/page |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| **Azure Layout** | clean | 3.4% | 15.5% | **0.4%** | **2.0%** | 4–5 |
| | scan | 3.3% | 15.5% | **0.3%** | **1.5%** | 4–5 |
| Paddle + VietOCR | scan | 4.2% | 10.9% | 4.2% | 14.9% | 107 |
| tesseract.js | scan | 17.2% | 25.8% | 16.8% | 25.0% | 1.2 |

**Why normalise:** `score.py`'s WER penalises Azure for things that are on the image but not in the mammoth ground truth:
- Word's bullet symbols `·` and automatic numbering `1.`, `2.`.
- Spaces inside `[ .. ]`.
- Words that mammoth joins across paragraphs, such as `NAMĐộc`.

The "normalised" columns (`score_fair`) remove these differences, applied equally to every engine.

**Results:**
- **No diacritic errors at all.** CER without diacritics equals CER exactly.
- The only real OCR errors are **5 phantom checkboxes** (`☐`, `☑`) appearing next to `[....]` blanks.
- After post-processing, **138/138 blanks** are kept; Azure's raw text keeps only 69%. Note that this counts blanks, it does not match them position by position.
- **The F0 tier is rate limited:** after 4 documents in a row, Azure returns 429 "retry after 17 seconds". The engine now waits per `Retry-After` and retries up to 3 times.

**Limitations:** the images are still Word renders with added noise. Not yet tried with real scanned paper, phone photos, red stamps, signatures or dotted `......` lines (the seed templates only have `[..]` blanks).

## 6. Addendum 2026-12-03: titles merged into tables by Azure (decision: no automatic fix)

Comparing a 2-page CV (the original PDF and its simulated scan), the heading "WORK EXPERIENCE" directly below the skills table was merged by Azure into the **last row of the table**: the first cell has the text, the other cells are empty.

Azure's raw output (identical for both versions) was checked for any signal distinguishing this row from a valid row like `TỔNG CỘNG | (empty)` (TOTAL):
- **`role`:** the paragraph inside the cell has no label. Azure only tags `sectionHeading` on paragraphs outside tables.
- **`cell.kind`:** absent (regular cell).
- **`sections`:** the paragraph is only inside the table, not in any section.
- **Row spacing:** the last row is no farther apart than the other rows.

**Decision:** do not split it automatically. Every remaining rule would have to guess from the text (UPPER CASE, other cells empty), which risks pulling the total row out of a price quotation table. That is exactly the kind of form this feature targets. The admin fixes it during review. Revisit if real scans show this happens often.
