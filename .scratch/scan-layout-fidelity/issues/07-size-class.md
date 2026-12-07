# 07 – FR-L5 relative size class

Status: ready-for-agent
Type: task
Blocked by: 02
Spec: [../spec.md](../spec.md) §5 FR-L5
Vietnamese translation: [07-size-class.vi.md](07-size-class.vi.md)

## What
Classify each block's median line height against the page's body text (smaller/body/larger/largest) and map to `h1`/`h2`; engine roles still win.

## Done when
- The corpus score rises for the targeted property and no sample's score drops; baseline regenerated in the same commit.
- `npm run typecheck`, `npm run build`, `npm test`, `npm run test:e2e` pass.

## Comments

**2026-12-04 (from ticket 03):** raw line box heights are too noisy for FR-L5 as written: same-size lines differ by up to 1.17× on clean renders (capitals with stacked diacritics) and up to 1.68× on skewed scans. Measure the height perpendicular to the text angle (from the polygon's side edges) and compare lines of the same case before applying the 1.15 / 1.4 thresholds; re-check them on the corpus.

**2026-12-04 – implemented (option B), awaiting review.**
- Measured first: against a median of lines of the same case, real titles (1.13–1.36×) and body-size lines (up to 1.18×) overlapped, so the spec's 1.15 threshold would have turned "Điều 2. …" into `<h2>`. Approved thresholds 1.25 / 1.4, no "smaller" class.
- Recorded two synthetic samples (fictional HTML in `scripts/scan-corpus/sources/`, `-scan` variant only, 2 Azure F0 calls): `thong-bao-co-chu-scan` and `quy-che-noi-bo-scan`. On them, two findings changed the design:
  - The median of the capitals was pulled up by the headings themselves when few capitals are at body size (a 17pt chapter heading measured 1.21×). The base is now the **sentence-case** median, against which titles measure 1.17–1.47× and body lines up to 1.16×; capitals fall back to capitals only when a page has fewer than 3 sentence-case lines.
  - Letting "measured body" block the "capitals near the top = title" guess cost `don-xin-nghi-phep-scan` a point: its 16pt title measured 1.13×. "Body" is now only claimed below 1.1×; 1.1–1.25× is unknown and today's rules decide.
- `scan/size-class.ts` (`pageSizeClasses`), used by `blockHtml`: largest → `<h1>`; larger → `<h2>` for an engine heading or a short line in capitals, with no position condition (chapter headings sit mid-page, about 46–48% of the page height on the samples); not in layout-table cells, not right-aligned.
- `render.ts` also renders `sources/*.html` and takes ids; `expected.ts` also writes the sources' expectations, sizes from the inline `font-size`.
- Corpus: `quy-che-noi-bo-scan` size 13 → 15/18 (`QUY CHẾ` `<h1>`, `CHƯƠNG II` `<h2>`), `thong-bao-co-chu-scan` 11 → 13/17 (`KẾ HOẠCH TỔ CHỨC` `<h2>`, `LƯU Ý CHUNG` no longer `<h2>`). The 15 earlier samples are unchanged; no sample lower.
- Still missed: the 20pt `THÔNG BÁO` measures 1.37× (diacritics make the 17pt `KẾ HOẠCH TỔ CHỨC` measure 1.35×), so it is `<h2>`, not `<h1>`; `CHƯƠNG I` is merged by the engine with the subtitle above it (FR-L1 does not split sentence case followed by capitals). Other misses are one-line paragraphs the engine merged into one block, as in the seed samples.
- Tests: `size-class.spec.ts` (9).
- **To re-check with real scans:** the 1.1 / 1.25 / 1.4 thresholds and the 0.93–0.97 ratio of body capitals to the sentence-case median.
