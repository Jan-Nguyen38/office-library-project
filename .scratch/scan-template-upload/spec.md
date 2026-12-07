# Spec: Upload a template from a scanned file

Status: needs-triage

Vietnamese translation: [spec.vi.md](spec.vi.md).

## 1. Context

Today admins can only upload templates as `.docx` (`POST /templates/upload`, 10 MB limit, optional thumbnail). Many real office forms exist only as **scanned paper** (scanned PDFs, JPG/PNG photos), so admins have to retype them in Word before they can upload them.

This feature lets admins upload a scanned file. The system recognises the text (OCR) to produce a draft, the admin reviews/edits it and marks blanks as `[Label]`, then saves it as a `.docx` template like any other.

## 2. Goals / Out of scope

**Goals**
- Turn a scanned form into an editable `.docx` template with at most one manual review pass.
- The resulting template must work with every existing feature: preview, "Use template", fill-in-blanks, Word/HTML export, sharing.

**Out of scope (this version)**
- Pixel-perfect reproduction of the scan's layout (logos, stamps, signatures, complex nested tables).
- Handwriting recognition.
- Bulk upload of many forms at once.
- Uploads by regular (non-admin) users.

## 3. Users

- **Admin**: the only role allowed to upload templates (same permission as the current `POST /templates/upload`, `@Roles('admin')`).

## 4. User stories

1. As an admin, I want to upload a scanned PDF or a photo of a form so I don't have to retype it.
2. As an admin, I want to see the recognised draft **next to** the original image so I can compare and fix errors easily.
3. As an admin, I want dotted `.......` / underscored `_____` lines to be suggested automatically as `[Label]` blanks to save time.
4. As an admin, I want to edit the draft in the familiar editor (Tiptap) before saving.
5. As an admin, I want to cancel at any time without leaving junk files on the server.

## 5. Functional flow

```
[Choose "Upload from scan"] → [Choose file] → [Recognise (OCR)]
      → [Review screen: original image | editable draft]
      → [Enter details: name, category, description, tags, thumbnail]
      → [Save] → build .docx → create Template record
```

1. On the template upload page, the admin picks the **"From scan"** tab/mode (next to the existing "From Word file" mode).
2. The admin chooses one file. The frontend checks format and size before sending.
3. The backend receives the file, runs OCR and returns an **HTML draft** plus a preview image of each page. While waiting, the UI shows progress (processing page x/y).
4. Review screen:
   - Left: the original image of each page (zoom, page navigation).
   - Right: the Tiptap editor with the draft and the usual formatting tools (bold, italic, underline, alignment, tables).
   - Passages with low OCR confidence are **highlighted as warnings** so the admin checks them first.
   - Suggested blanks appear as `[Blank 1]`, `[Blank 2]`… for the admin to rename to meaningful labels (`[Full name]`, `[Date of birth]`…).
   - An "Insert blank" button adds a `[Label]` manually at the cursor.
5. The admin enters metadata (same as the current upload form). The default thumbnail is page 1 of the scan; the admin can replace it.
6. **Save**: the backend converts HTML → `.docx` (using the existing `html-to-docx`), stores it in `public/templates/` and creates the Template record as in the normal upload flow.
7. **Cancel** or leaving the page: the draft and temporary files are deleted (with an "unsaved changes" warning like the existing document editor).

## 6. Functional requirements

| ID | Requirement |
| --- | --- |
| FR-01 | Only admins can access the feature and its APIs. Non-admins get 403. |
| FR-02 | Accepted formats: `.pdf`, `.jpg`/`.jpeg`, `.png`. Check both MIME type and magic bytes, not just the extension. |
| FR-03 | Max 20 MB per file; PDFs max 10 pages. Over the limit → clear error, no processing. |
| FR-04 | OCR supports **Vietnamese with diacritics** (and English). The result keeps paragraph order and line breaks. |
| FR-05 | If the PDF already has a text layer (born-digital, not scanned), use that text instead of OCR. |
| FR-06 | Automatic detection: title (upper case/centred at the top of the page) → centred heading; national motto ("CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM / Độc lập – Tự do – Hạnh phúc") → centred, bold. |
| FR-07 | Automatic blank suggestion: a run of ≥ 4 `.`, `…` or `_` is replaced with `[Blank N]`. If it directly follows a label ending in `:` (e.g. `Full name: ......`), use that label as the suggestion: `[Full name]`. This step must be **robust to OCR noise**: the benchmark shows no engine keeps more than 63% of blanks intact (`[` is often read as `\|`, `/`, `1`; `]` as `J`, `1`), so these variants must be accepted. |
| FR-08 | Mark words/passages with OCR confidence below a threshold (default 70%) for review. These marks are **not** saved in the final `.docx`. |
| FR-09 | Before saving, the draft must contain at least 1 character of content; if it has no `[...]` blank, show a warning (non-blocking). |
| FR-10 | The saved template is a valid `.docx` that opens in Word and goes through `GET /templates/:id/content` (mammoth) without errors. |
| FR-11 | The draft HTML must be sanitised (with `helpers/sanitize.ts`) before conversion to `.docx`. |
| FR-12 | Optionally keep the original scan for later reference (a `sourceScanPath` field on Template). *(To be decided — see section 10.)* |
| FR-13 | Temporary files (page images, OCR results) are deleted after a successful save, when the admin cancels, or automatically after 24 hours. |
| FR-14 | Error handling: corrupt/unreadable file, OCR finds no text, OCR timeout → a clear error message in Vietnamese, with the option to retry or choose another file. |

## 7. Non-functional requirements

| ID | Requirement |
| --- | --- |
| NFR-01 | OCR time: ≤ 10 seconds per A4 page at 300 DPI in the standard environment; the whole request no more than 120 seconds. *(The self-hosted Paddle + VietOCR option measured 107–137 seconds/page on CPU, which fails this without a GPU or ONNX optimisation.)* |
| NFR-02 | Accuracy: CER ≤ 5% (including diacritics) on clear 300 DPI typed scans; bordered tables must not be lost. Measure with `ocrbench/` on a set of real scans before choosing an engine. *(The best local engine reached CER 4.2–4.6% on simulated images.)* |
| NFR-03 | Do not block the NestJS event loop: OCR runs in a separate worker/queue. |
| NFR-04 | Security: an external OCR service must be approved, since form content may include personal data; keys are configured via `.env` and added to `config/env.validation.ts`. Without a key, the "From scan" feature is hidden and the server still starts normally. |
| NFR-07 | Swappable OCR engine: business logic depends only on the `OcrEngine` interface (section 11), not on a provider SDK. |
| NFR-05 | Rate limit: at most 10 OCR runs per minute per admin (reusing `rate-limit.guard.ts`). |
| NFR-06 | The UI works well on screens ≥ 1280px; below that, the original image and the editor stack vertically. |

## 8. Proposed API

**1. Create a draft from a scan**

`POST /templates/scan` — `multipart/form-data`, field `file`. Permission: admin.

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

**2. Save a template from the draft**

`POST /templates/scan/:draftId/commit` — `multipart/form-data`: `name`, `category`, `description?`, `tags?`, `html`, `thumbnail?` (page 1 image if omitted). Returns `{ _id }` like `POST /templates/upload`.

**3. Cancel the draft**

`DELETE /templates/scan/:draftId` — deletes the temporary files.

Drafts are stored temporarily in a `scan_drafts` collection (24h TTL index) or on disk at `tmp/scan-drafts/<draftId>/`, **never** inside `public/`. Page images are served through an endpoint that checks admin permission.

## 9. Acceptance criteria

- [ ] An admin uploads a 2-page scanned PDF of "Đơn xin nghỉ phép" (leave request) → gets a draft within ≤ 20 seconds, with both pages and correct Vietnamese diacritics.
- [ ] The line `Họ và tên: ...................` is suggested as `[Họ và tên]`.
- [ ] The admin edits the draft, enters metadata and clicks Save → the new template appears in the list, previews correctly, and "Use template" plus fill-in-blanks work normally.
- [ ] The downloaded `.docx` opens in Microsoft Word.
- [ ] Uploading an `.exe` renamed to `.pdf` → rejected (400).
- [ ] Uploading an 11-page PDF or a 25 MB file → rejected with a clear message.
- [ ] A non-admin calling `POST /templates/scan` → 403.
- [ ] Clicking Cancel → the draft folder is deleted; a forgotten draft is deleted automatically after 24 hours.
- [ ] A blurry/blank image with no text → message "Không nhận dạng được nội dung" (no content recognised), and no empty draft is created.

## 10. Open questions (to settle before splitting into tickets)

1. **May scans be sent to a cloud service?** The answer decides the option in section 11: yes → Azure Document Intelligence Layout (alternative candidate: Claude vision); no → a Python service running Paddle + VietOCR. Engine comparison in [ocr-research.md](ocr-research.md).
2. **Tables**: should tables (e.g. a price quotation) become Tiptap tables in this version, or plain text only?
3. **Keeping the original scan** (FR-12): keep it or not? If yes, may regular users see it?
4. Should the **confidence threshold** (FR-08) and the page/size limits (FR-03) be configurable via `.env`?
5. Is **direct camera capture** on phones needed, or only file picking?
6. Who provides 10–20 **real** scans for the final trial run before choosing the engine?

## 11. Proposed solution

Based on [ocr-research.md](ocr-research.md) (a benchmark of 3 local engines on the 7 seed templates, plus the official documentation of the cloud engines).

### 11.1 Architecture

```
Admin upload ─▶ TemplatesController (POST /templates/scan)
                    │
                    ▼
              ScanDraftService ── stores temp files, splits PDF into page images (FR-05: skip OCR if the PDF has a text layer)
                    │
                    ▼
        OcrEngine (interface) ◀── chosen via OCR_ENGINE in .env
          ├─ AzureLayoutOcrEngine      (main proposal, if cloud is allowed)
          ├─ ClaudeVisionOcrEngine     (alternative candidate, used in the trial run)
          └─ LocalPaddleVietOcrEngine  (HTTP to a Python service, if cloud is not allowed)
                    │  returns OcrPage[]: blocks {kind: title|heading|paragraph|table, text, words[{text, confidence}], bbox}
                    ▼
            OcrPostProcessor (shared, engine-independent)
              ├─ detect national motto/title         (FR-06)
              ├─ detect blanks, robust to noise      (FR-07)
              ├─ mark low-confidence words           (FR-08)
              └─ build HTML (tables → <table>) + sanitise (FR-11)
                    │
                    ▼
            Draft → review screen (Tiptap) → commit → html-to-docx → Template
```

- `OcrEngine` does one thing only: **image → structured blocks**. All business rules live in `OcrPostProcessor`, so they can be tested with fake data without calling a real engine.
- OCR runs asynchronously (NFR-03): `POST /templates/scan` immediately returns a `draftId` with status `processing`, and the frontend polls `GET /templates/scan/:draftId` for per-page progress. This replaces the synchronous response in section 8.
- Progress detail (added 2026-12-07). The draft also carries optional `phase` (`uploading` → `ocr` → `rate_limited` while the engine waits on a 429 → `building`), `currentBatch` `{from, to}` (the pages of the request in flight, two per request on F0), `retryAfterSec` and `phaseStartedAt`. The engine reports a batch when it is sent, not when it is done, so a 1–2 page file no longer shows 0% until the end. The frontend (`scan-progress.ts`) estimates the bar within the current step from the time spent (uploading 0–5%, OCR 5–90% split by pages, building 92–98%; it never moves back and reaches 100% only by opening the review), shows "Đang nhận dạng trang 1–2/10…" and counts the rate-limit wait down.
- `meta.json` writes of one draft are queued and written atomically (temporary file, then rename): progress saves are not awaited, and two overlapping writes could leave invalid JSON, which the startup sweep would then delete with the draft.

### 11.2 Engine choice

| Option | Verdict | Main reasons |
| --- | --- | --- |
| Azure Document Intelligence – Layout | **Chosen** (if cloud is allowed) | Officially supports printed Vietnamese; returns tables, title roles and per-word confidence, matching FR-06, FR-08 and the HTML build step directly; nothing to operate; the F0 tier is enough for development |
| Claude vision (Sonnet 5.5) | Trial in parallel | Produces HTML with tables directly and can suggest blank labels; about $0.02/page (estimate); risk of paraphrasing instead of transcribing verbatim, no per-word confidence |
| Paddle (text detection) + VietOCR (recognition), self-hosted | Chosen **only if** cloud is not allowed | Most accurate of the local options (CER 4.2–4.6%, keeps tables); but 107–137 seconds/page on CPU, about 2 GB installed, broke twice during installation, VietOCR is no longer maintained |
| tesseract.js | Not chosen | Easiest to integrate and fast, but loses all bordered tables and large titles |
| DeepDoc, PaddleOCR `lang='vi'` | Rejected | Their character sets lack most Vietnamese letters with diacritics |

### 11.3 Implementation steps (suggested tickets)

1. **Engine trial run:** run `ocrbench/` on 10–20 real scans for Azure Layout and Claude vision, and choose the engine by NFR-02 and actual cost. *(Blocked by open questions 1 and 6.)*
2. The `OcrEngine` interface, `OcrPage`/`OcrBlock` types, plus a fake engine for tests.
3. `OcrPostProcessor` with unit tests: national motto/title, noise-robust blanks (using the error variants collected by the benchmark), low confidence, tables → HTML, sanitising.
4. The real engine chosen in step 1, with `.env` and `env.validation.ts` configuration.
5. `ScanDraftService` + API: upload, magic-byte check, PDF page splitting, async processing, 24-hour TTL, commit to `.docx`, cancel.
6. Frontend: "From scan" tab, split review screen, low-confidence highlighting, blank renaming, blank insertion.
7. E2E per the acceptance criteria in section 9.

## Comments

**2026-12-03 — Assessment of DeepDoc (RAGFlow) for open question 1: not suitable.**
- The OCR model's character set (`ocr.res` on HF `InfiniFlow/deepdoc`) has 6,622 characters, mostly Chinese. Of the 67 Vietnamese letters with diacritics, only 9 are present (`á à é è í ì ó ò ú`). It has no `ă â đ ê ô ơ ư`, and none of the letters with hook, tilde or dot-below tones.
- Measured on the 7 seed templates: 19.5% of characters and 68.2% of words contain at least one character the model cannot output. So at least about 2/3 of words would be wrong, and that is only the lower bound.
- Only DeepDoc's layout/table detection is worth considering, combined with a different Vietnamese OCR engine.

**2026-12-03 — First implementation with Azure Document Intelligence (Layout).**
- Backend: `backend/src/modules/templates/scan/`. Includes the `OcrEngine` interface; `AzureLayoutOcrEngine` calling REST API `2024-11-30`, 2 pages per request per the F0 limit; `azureLayoutToPages`; `buildDraft` (FR-06, FR-07, FR-08); `ScanDraftsService` storing drafts on disk in `storage/scan-drafts/`, background processing, 24-hour expiry; the `templates/scan` controller limited to 10 runs per minute.
- Frontend: a "From scan" tab on `/templates/new`, shown only when the backend has OCR configured.
- Differences from the spec:
  - The original image is shown right next to the draft; PDFs open in a new tab, with no per-page image rendering yet.
  - The default thumbnail exists only when the file is an image.
  - FR-05 is handled by Azure itself, since Layout also reads the text layer of born-digital PDFs.
  - Drafts are stored on disk instead of a `scan_drafts` collection.
  - FR-12 is not done (still open question 3).
- Not yet tested against real Azure (no key yet). To verify: the `pageNumber` returned when sending `pages=3-4`, and the error code when a file exceeds 4 MB.
