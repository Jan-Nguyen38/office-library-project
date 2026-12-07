# 01 – Corpus harness and baseline

Status: resolved
Type: task
Spec: [../spec.md](../spec.md) §4, §9
Vietnamese translation: [01-corpus-harness.vi.md](01-corpus-harness.vi.md)

## What
- `docxToHtml` moved out of `TemplatesService` into `templates/docx-to-html.ts` (behaviour unchanged) so scripts can reuse it.
- `scripts/scan-corpus/render.ts`: seed templates → A4 page images (clean + degraded) → image-only PDFs, via Chrome DevTools protocol and `pdf-lib`. Output in the git-ignored `storage/scan-corpus/`.
- Engine: public `analyzeRange()` and pure `pagesFromChunks()`; `recognize()` uses both (no behaviour change).
- `scripts/scan-corpus/record.ts`: sends each sample to Azure, applies the same-length anonymisation map (kept in `storage/scan-corpus/`), writes `test/fixtures/scan/<id>/analyze.json`.
- `expected.json`: generated for the 14 seed samples from `docxToHtml`; hand-written for NVQS, plus its anonymised `gt.txt`.
- `ocr-layout.corpus.spec.ts` + `baseline.json` + `npm run scan:baseline`.

## Done when
- `npm test` runs the corpus suite offline and passes against the committed baseline from today's code.
- No personal data from the NVQS scan in any committed file.
- `npm run typecheck`, `npm run build`, `npm test`, `npm run test:e2e` pass.

## Comments

**2026-12-04 – done (approved).** 15 fixtures recorded (14 seed renders, 1 page each; NVQS anonymised and verified: replaying the fixture gives exactly the app's earlier draft after the same substitutions). Baseline: seed samples already score high (they guard against regressions); NVQS scores presence 20/21, align 16/21, lines 4/9, size 7/8, column 0/12, absent 0/3, CER 0.0706.
