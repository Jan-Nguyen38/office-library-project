# Spec: Layout fidelity for scanned templates

Status: ready-for-agent

Vietnamese translation: [spec.vi.md](spec.vi.md).

Builds on [scan-template-upload/spec.md](../scan-template-upload/spec.md), which put "pixel-perfect layout" out of scope. This spec does not aim for pixel-perfect output either. It aims for the **structure** of the draft (columns, line breaks, alignment, emphasis, relative text size) to match the scan closely enough that the admin only fixes text, not layout.

## 1. Context

A real scan, `Giấy tạm hoãn NVQS.png` (a university certificate for deferring military service, laid out per Decree 30/2020), produced a draft whose text is correct but whose layout is not:

| In the scan | In the draft | Cause in the code |
|---|---|---|
| Two-column header: agency (left) / national name + motto (right) | Two stacked paragraphs; the agency block is left-aligned across the full page | `azureLayoutToPages` keeps reading order only and drops coordinates; alignment is measured against the whole page, not the column |
| Multi-line blocks ("GIẤY CHỨNG NHẬN SINH VIÊN / ĐỂ ĐƯỢC TẠM HOÃN…") | Lines joined into one | `cleanText` turns every `\n` into a space |
| Bold "HIỆU TRƯỞNG…" line followed by an italic "Căn cứ…" line | One plain paragraph | Azure returns them as one paragraph; no font style is read |
| Fields in two columns (Sinh viên / Mã số sinh viên…) | One column | A borderless grid is not detected as a table |
| Signature block at the bottom right, centred in its column | Left-aligned `<h3>`, mixed with text from the red stamp ("XÂY", "BỘ", "ĐẠI HỌC GIAO THÔNG…") | Only handwriting is filtered, not stamp text |
| Title ≈ 15–16pt, header ≈ 12–13pt, body 13pt | Fixed `.paper` CSS sizes (p 13pt, h2 14pt, h3 13pt) | Azure returns no font size; the sanitizer strips `font-size`; Tiptap has no font-size mark |

The fixes must hold for **future scans in general**, not only for this file. The evaluation corpus and the principles below exist to prevent overfitting.

## 2. Goals / Out of scope

**Goals**
- G1. A measurable evaluation harness: a corpus of recorded OCR results with hand-labelled expected structure, and a score per sample, run as part of `npm test`.
- G2. Keep line breaks inside centred/right-aligned blocks (headers, titles, signature blocks).
- G3. Reproduce side-by-side blocks (two-column header, two-column field grids, signature block) as a borderless layout table.
- G4. Drop stamp/seal text that is not part of the form.
- G5. Classify each block's text size relative to the page's body text (smaller / body / larger / largest) and map it to existing tags.

**Decided (2026-12-04, see section 10)**
- D1. **Rejected:** no paid Azure add-on (`styleFont`). Bold comes only from administrative document rules (national name and motto in bold, as today); any other formatting is left to the admin in the Tiptap editor.
- D2. **Rejected:** no exact font sizes. The relative size class (G5) is enough.
- D3. **Deferred:** turning filled-in values of a completed form into blanks (`Sinh viên: Nguyễn…` → `Sinh viên: [Sinh viên]`) comes last, as an opt-in option, once the layout work is stable (ticket 8).

**Out of scope**
- Logos, images, stamps and signatures as images.
- Nested tables, rotated pages, multi-column running text (newspaper style).
- Absolute font sizes in points (only relative size classes, see G5).
- Changing the OCR engine.

## 3. Principles (anti-overfitting rules)

1. **Geometry first, document-type rules second.** Generic rules use only coordinates returned for every file (line polygons, page size). Rules specific to Vietnamese administrative documents (Decree 30 header and signature block) trigger only when their anchor is found (national name, "TL./KT./Q. …" signature titles) and never change other documents.
2. **Relative thresholds only.** Every threshold is a ratio of the page's content-box width or of the page's median line height. No pixel or inch constants, because scans come at any resolution and phone photos are cropped.
3. **When unsure, fall back to today's output.** A layout table is emitted only when the evidence is clear (section 5, FR-L2). A wrong layout is worse than a flat one.
4. **A rule is kept only if it improves the corpus total without making any sample worse** (section 4.4).
5. **Engine-neutral.** New geometry goes into the engine-neutral `OcrPage`/`OcrBlock` types (spec NFR-07 of the parent spec); `buildDraft` never reads Azure types.

## 4. Evaluation corpus and harness

### 4.1 Samples

| Source | Samples | Notes |
|---|---|---|
| NVQS certificate (real scan) | 1 | Two-column header and field grid, stamp, signature, italics. Contains personal data, see section 9 |
| `ocrbench` seed templates, clean render | 7 | `backend/public/templates/*.docx` rendered to A4 PNG (method in [ocr-research.md](../scan-template-upload/ocr-research.md)) |
| `ocrbench` seed templates, degraded "scan" | 7 | Same images through `ocrbench/degrade.py` (skew, blur, noise, JPEG) |

Total 15 samples (a seed template may span 2 pages), captured once (well inside the free F0 quota). More real scans are added later the same way; the harness must not need code changes to add a sample.

**Synthetic sources (ticket 07).** Cases the seed templates do not cover are written as fictional HTML in `backend/scripts/scan-corpus/sources/<id>.html` (committed). `render.ts` renders them like a seed template, and `expected.ts` takes their expected size from the inline `font-size` (20pt and up → largest, 16pt and up → larger, against the 13pt body). Only the `-scan` variant is recorded, one Azure call per page. Two sources so far, for FR-L5: `thong-bao-co-chu` (20pt title, 17pt heading mid-page) and `quy-che-noi-bo` (22pt title, 17pt chapter headings, bold article lines at body size). `render.ts` takes ids as arguments to render only those.

Rendering needs no new package and no Python libraries:
- `backend/scripts/scan-corpus/render.ts` drives the installed Chrome through the DevTools protocol (Node's built-in `WebSocket`), lays the template HTML from `docxToHtml` out on A4 pages with the editor's `.paper` styles, and screenshots each page at about 240 DPI.
- The "scan" variant is made in the same page with a canvas, with the parameters of `ocrbench/degrade.py` (80% scale, ±0.8–1.2° rotation, blur, grey paper, noise, JPEG q=60) and a fixed random seed, so renders are reproducible.
- The pages of each sample are combined into an image-only PDF with `pdf-lib` (already a dependency), like a real multi-page scan.
- Work files go to the git-ignored `backend/storage/scan-corpus/`.

### 4.2 Recording

- A dev-only script, `backend/scripts/scan-corpus/record.ts`, sends each sample file to the configured `AzureLayoutOcrEngine` and saves the **raw** `analyzeResult` of every request. It never runs in tests or CI.
- Fixtures live in `backend/test/fixtures/scan/<id>/analyze.json` as `{ "chunks": [{ "firstPage": 1, "result": <analyzeResult> }, …] }` (one chunk per request; F0 reads 2 pages per request). Source images are **not** committed (seed renders can be regenerated; the NVQS image is personal data).
- To replay chunks exactly as production does, the engine's page-offset logic moves into a pure exported function (`pagesFromChunks`) used by both `recognize()` and the tests, and the single-request call becomes a public `analyzeRange()`. Behaviour is unchanged.
- The mapper interface `AzureAnalyzeResult` gains the fields the new rules read: `pages[].unit`, `pages[].height`, `pages[].lines[]` (`content`, `polygon`, `spans`).

### 4.3 Expected structure

Each sample has an `expected.json`: an ordered list of blocks identified by a short text anchor, with only the properties being scored. For the seed templates it is **generated** from the template's own HTML (`docxToHtml`), so it reflects the source document, not today's output. For real scans it is written by hand:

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

- Properties not listed for a block are not scored.
- `row` is a label, not a number: blocks with the same label must land in the same layout-table row, at the given `column`.
- `absent` lists noise that must not appear (stamp text). `block` matches a whole block's text; `contains` matches a substring anywhere in the draft.
- Generated seed expectations: `align` from the paragraph's `text-align`, `lines` = number of `<br>` + 1, `size` from the render CSS relative to the 13pt body (`h1` 16pt → `larger`, `h2`/`h3`/`p` → `body`). Table cells are scored for presence only.
- In the draft, the size class is read back from the tag: `h1` → `largest`, `h2` → `larger`, anything else → `body`.

### 4.4 Scoring

- A Jest suite (`ocr-layout.corpus.spec.ts`) runs `azureLayoutToPages` + `buildDraft` on every fixture, parses the HTML, and scores each expected property as hit/miss: **row/column**, **align**, **line count**, **size class**, **absent noise**, **presence** (the anchor is found at all), plus text CER (reusing the normalisation of `ocrbench/score.py`). The CER reference is the template's own text for seeds and a hand-written, anonymised `gt.txt` for real scans.
- Scores are compared with a committed baseline, `test/fixtures/scan/baseline.json`. The suite **fails if any sample's score drops**; improvements are accepted by regenerating the baseline in the same commit (`npm run scan:baseline`).
- The first commit records today's output as the baseline, so every later rule shows its effect.

## 5. Functional requirements

- **FR-L1. Line breaks** (implemented in `scan/layout-rules.ts`, ticket 03). Line boundaries come from `pages[].lines`, matched to paragraphs by span. Applies only to blocks with geometry whose line texts spell the block's text; otherwise today's output is kept.
  - **Split merged blocks first.** The engine sometimes merges two paragraphs (a title and its subtitle, a heading and a right-aligned date). A new block starts between two lines when (a) their alignments differ (both determinable; a line wider than 85% of the content has no alignment) and their horizontal centres are more than 10% of the content width apart (added in ticket 06: a signature block near the right margin reads "right" for its widest line and "left" for the others while sharing one centre), or (b) in a block marked `title`/`heading`, a line in capitals is followed by one that is not. The national name and the motto are never split apart. Parts after the first become paragraphs; their alignment is measured on their own lines.
  - **Then break or join.** A block is a *wrapped paragraph* when all its lines share the left edge (±2% of the content width) and every line but the last reaches within 15% of the content's right edge; it is joined as today. Any other multi-line block keeps its lines as `<br>`.
  - National name and motto in one block render as `<strong>…</strong><br><strong><u>…</u></strong>`, like the source templates.
  - The content box includes tables (without them a centred title could be the widest text and look right-aligned).
  - **Line height is not used** (the approved first draft split at a ≥ 1.15 height ratio). Measured on the corpus: same-size lines differ by up to 1.17× on clean renders (capitals with stacked diacritics vs lower case), and up to 1.68× on skewed scans (the axis-aligned box of a tilted line grows with its width), which overlaps a 16pt title over 13pt text (1.17–1.25×). The height rule split the national name from the motto in `don-xin-nghi-phep`.
- **FR-L2. Rows and columns** (implemented in `scan/layout-table.ts`, ticket 05; runs after FR-L4 and the FR-L1 split).
  - Blocks are grouped into rows when their vertical extents overlap by at least 50% of the smaller block's height.
  - A row becomes a layout table only when it has 2 or more blocks separated by a horizontal gap of at least **2%** of the content width (the first draft's 5% missed the NVQS header, whose columns are 2.8% apart; Azure only returns two paragraphs on one line when a visible gap separates them), and none of its blocks spans more than 60% of that width.
  - Consecutive rows with the same column starts (±5% of the content width) are merged into one layout table (field grids). A lone block between two rows of a table joins it when it fits inside one column (its other cells stay empty); a lone block after the last row does not.
  - The table is placed where its first block was in reading order. Column ranges run from each column's start to the next one (the first from the content's left edge, the last to its right edge).
  - Alignment of a block inside a layout table is measured against its column, not the page; wrapping (FR-L1) too.
  - A block whose lines stay apart (FR-L1) takes the alignment most of its lines have; full-width lines abstain. This applies on the page as well as in cells.
  - Inside a cell, the "capitals near the top of a page without a title" heading rule does not apply: header columns (agency name, signature title) are never the document title.
- **FR-L3. Administrative document patterns** (implemented in `scan/vn-admin-layout.ts`, ticket 06; only when the national name is found on the page; runs before FR-L2).
  - Header: the two-column table itself comes from FR-L2; every cell of the row holding the national name is centred.
  - Signature block: the last block in the right part of the content (left edge ≥ 40% of the width) whose first line is a signing title (`TL.`, `KT.`, `Q.`, `TM.`, `TUQ.` followed by capitals, or a line in capitals other than the national name and motto), together with title blocks right above it (`KT. GIÁM ĐỐC` over `PHÓ GIÁM ĐỐC`) and every right-part block below them. It must end the page (no other block or table below its top) and have body text above it (a block starting within 30% of the width). It goes into the right column of a one-row layout table, centred; the columns split at the middle of the content, or at the signature's left edge when that is further left.
  - Recipients: left-part blocks level with the signature block ("Nơi nhận: …") go into the left column, in their own alignment; otherwise the left cell is empty.
  - **To re-check:** the 40% / 30% thresholds and the recipients rule come from one real scan (NVQS, no "Nơi nhận") and unit tests; re-measure them when real official letters and decisions are added to the corpus.
- **FR-L4. Stamp text** (implemented in `scan/layout-rules.ts` `dropStampLines`, ticket 04; runs before FR-L1). Considers only lines of text blocks with geometry whose lines spell the block's text (table cells are never touched). Heights are `OcrLine.height`, measured across the text direction from the polygon's side edges, so page skew does not inflate them. Drop a line when either
  - (a) it is tilted more than 10° from the page's dominant angle (median of line angles), or
  - (b) its height is below 0.78 × the page's median line height **and** it is in a cluster: it overlaps a normal-size line's box, or another small line shares some width with it and sits less than one median line height away.
  - Measured on the corpus: stamp lines 0.62–0.72 (edge text at −90°); short valid lines inside tables down to 0.72, outside tables 0.84 and up; valid tilt ≤ 1.2°. The cluster condition protects lone small lines (page numbers, footnotes). The first draft's rule (≥ 30% overlap and 25% height difference) would have missed "XÂY" (−1.2°, barely overlapping).
  - A block loses its dropped lines (text rebuilt from the remaining lines, alignment re-measured) or disappears when none remain. Dropped text is listed in the draft result (`droppedText`, in reading order) and shown on the review screen; it is never silently lost.
- **FR-L5. Relative size class (as built, ticket 07).** `size-class.ts`, `pageSizeClasses(blocks)` per page after FR-L4.
  - Height: `OcrLine.height`, measured from the polygon's side edges, i.e. across the text direction (ticket 04), so skew does not inflate it.
  - Base: the median height of the page's **sentence-case** lines (at least 3). Body text is mostly sentence case, so this is the body size even on a page with many headings; a median of the capitals was pulled up by the headings themselves (a 17pt chapter heading measured 1.21×). Body-size capitals measure 0.93–0.97× of it. With fewer than 3 sentence-case lines, capitals are compared with capitals.
  - Block ratio = median of its lines' ratios. `≥ 1.4` largest, `≥ 1.25` larger, `< 1.1` body, and between 1.1 and 1.25 **unknown** (null). Also null: no geometry, an unmeasured line, fewer than 4 letters (a handwriting stroke read as "w" measured 3.5×), the national name and motto.
  - Measured on the corpus against that base: titles and headings set larger are 1.17–1.47×, body-size lines reach 1.16× ("Điều 2. …" in bold). A 16pt title in capitals measured 1.13× on a degraded scan, hence the unknown zone.
  - Tags, in `blockHtml`, outside layout-table cells and never for right-aligned text: largest → `<h1>`; larger → `<h2>` for an engine `title`/`sectionHeading` or a short line in capitals (≤ 60 characters), wherever it sits on the page (chapter headings sit mid-page). A block measured body is not guessed to be the title from its capitals ("LƯU Ý CHUNG" stays `<h3>`). Otherwise today's rules. Engine roles still keep a block a heading; the size can only raise its level.
  - Not done: a "smaller" class (footnotes, captions). There is no tag for it and the corpus does not score it; add it when there is a real need.
  - **Known limit.** Capitals with stacked or underdot diacritics ("KẾ HOẠCH") measure up to ~15% taller than capitals without, so a 17pt and a 20pt heading in capitals can measure the same (1.35× and 1.37× on `thong-bao-co-chu-scan`): a 20pt title in capitals may come out as `<h2>`. Only a much larger title (22pt, 1.47×) reaches `<h1>`.
  - **To re-check** when real scans are added: the 1.1 / 1.25 / 1.4 thresholds and the 0.93–0.97 ratio of body capitals.

## 6. Data model changes (engine-neutral)

```ts
interface OcrLine { text: string; box: Box }            // box: normalised 0..1 of page width/height
interface Box { x0: number; y0: number; x1: number; y1: number; angle: number }

type OcrBlock =
  | { kind: 'title' | 'heading' | 'paragraph'; text: string; align: BlockAlign; lines: OcrLine[]; box: Box }
  | { kind: 'table'; rows: number; cols: number; cells: OcrTableCell[]; box: Box };
```

Coordinates are normalised to the page so later rules are resolution-independent (principle 2). `align` stays for compatibility; the new rules compute it from `box`.

## 7. HTML and editor contract changes

The layout table is a normal `<table>` marked as layout so it renders without borders:

- `buildDraft` emits `<table class="layout">` with the column widths as `colwidth` (px, of the 605 px text width of the A4 page) on each cell, which is what Tiptap reads; empty cells hold `<p></p>`.
- Backend sanitizer: `allowedClasses: { table: ['layout'] }` (any other class, and the class on any other tag, is removed). The frontend's DOMPurify keeps classes already.
- Tiptap (`frontend/src/components/layout-table.ts`): the Table extension gets a `layout` attribute read from/written to `class="layout"`, and a node view that sets the class on the table it draws (the default `TableView` copies no attribute). Used by both editors. No new package.
- CSS: `.paper table.layout td, .paper table.layout th { border: none; padding: 0 4px; vertical-align: top; }`; inside the editor only, a faint dashed outline shows the cells (removed in print).
- **Word round trip (ticket 05b).** `html-to-docx` cannot write a borderless table (`border: 0` still gives single cell borders), and mammoth drops borders on import. `common/utils/docx.ts`, using `jszip` (approved as a direct dependency; already installed through mammoth and html-to-docx):
  - `htmlToDocx` (used by the scan commit and the document Word export) sets the table and cell borders of each layout table to `w:val="nil"`, Word's standard borderless table, matching HTML and Word tables by document order; when they don't line up one-to-one (nested tables), the plain export is kept.
  - `docxLayoutTables` reports which Word tables have all-nil borders; `docxToHtml` gives those tables `class="layout"`. Tables without explicit borders (older exports, Word templates) stay ordinary tables.
- `<br>` inside `<p>` is already allowed and supported by Tiptap (HardBreak).
- API response: `droppedText: string[]` is added to the scan draft result (additive; existing fields unchanged).

## 8. Acceptance criteria

1. The corpus suite runs in `npm test` with no network access, and the baseline from today's code is committed first.
2. NVQS sample: header in 2 columns, title on 2 lines, field grid in 2 columns, signature block in the right column, no stamp words from `absent`.
3. No seed sample (clean or degraded) scores lower than its baseline on any property; text CER does not rise.
4. A layout table survives a full round trip: draft → editor → save as `.docx` → preview, without visible borders.
5. Existing unit and e2e tests for `scan/` pass unchanged, except tests that assert the old flattened HTML, which are updated in the same commit with the reason stated.

## 9. Privacy

The NVQS scan contains a real student's name, ID number, date of birth and residence.
- The image is never committed (it stays in the git-ignored `storage/`).
- Before committing its `analyze.json`, the recording script replaces personal values with fake values **of the same length** (so Azure's span offsets stay valid), using a substitution map kept outside the repo.
- The same rule applies to any real scan added later.

## 10. Decisions (2026-12-04)

1. **D1 – `styleFont`: rejected.** No paid Azure add-on. Formatting comes only from free means: administrative document rules (bold national name and motto) and the admin's own edits in Tiptap.
2. **D2 – exact font sizes: rejected.** The relative size class (FR-L5) is enough.
3. **D3 – blanks from a filled form: deferred** to the end, as an opt-in option once layout is stable (ticket 8).
4. **More real scans: agreed.** Ticket 1 ships with the 15 standard samples; the team then adds 5–10 real scans to `test/fixtures/scan/`.

## 11. Tickets

Files in [issues/](issues/).

1. Corpus harness: render and recording scripts, anonymisation, `expected.json` for 15 samples, scoring suite, baseline from today's code.
2. Engine-neutral geometry: `OcrLine`/`Box` in `ocr.types.ts`, mapper reads `lines`/`unit`/`height`.
3. FR-L1 line breaks.
4. FR-L4 stamp text filter + `droppedText`.
5. FR-L2 rows/columns + layout table (backend, sanitizer, Tiptap, CSS, Word export check).
6. FR-L3 administrative document patterns.
7. FR-L5 relative size class.
8. (Later, opt-in) D3 blanks from a filled form.

Tickets 3–8 each update the baseline and must not lower any sample's score.

## Comments
