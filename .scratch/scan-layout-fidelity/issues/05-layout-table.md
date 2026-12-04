# 05 – FR-L2 rows, columns and layout table

Status: ready-for-agent
Type: task
Blocked by: 03, 04
Spec: [../spec.md](../spec.md) §5 FR-L2, §7
Vietnamese translation: [05-layout-table.vi.md](05-layout-table.vi.md)

## What
Group blocks into rows and columns with relative thresholds; emit `<table class="layout">`. Sanitizer allows `class="layout"` on `table`; Tiptap Table gets a `layout` attribute; CSS hides borders; verify Word export has no borders.

## Done when
- The corpus score rises for the targeted property and no sample's score drops; baseline regenerated in the same commit.
- `npm run typecheck`, `npm run build`, `npm test`, `npm run test:e2e` pass.

## Comments

**2026-12-04 – implemented (05a + 05b), awaiting review.**
- 05a: `scan/layout-table.ts` (`withLayoutTables`): rows by 50% vertical overlap, layout rows with a ≥ 2% gap (approved change from 5%) and cells ≤ 60% wide, grids merged by column starts, lone blocks between grid rows join their column. `lineMajorityAlign` in `layout-rules.ts`. Post-processor renders `<table class="layout">` with `colwidth` per cell; alignment and wrapping measured per column; the caps-near-top `<h2>` rule is off inside cells. Backend sanitizer allows only `class="layout"` on tables. Frontend: `LayoutTable` Tiptap extension (attribute + node view) in both editors, borderless CSS, editor-only dashed cell outlines.
- 05b: `jszip` declared as a direct dependency (already installed, 3.10.2; one line in package.json and the lockfile). `common/utils/docx.ts`: `htmlToDocx` writes nil borders for layout tables (scan commit and document Word export now use it); `docxLayoutTables` + `docxToHtml` read them back as `class="layout"`. Older exports and Word templates are unaffected.
- Corpus: NVQS column 0 → 10/12, align 16 → 18/21; seed samples unchanged; no sample lower; baseline rewritten. The 2 remaining column points are the signature block (ticket 06).
- Tests: `layout-table.spec.ts` (9), sanitizer, `docx.spec.ts` (5), docx round trip; e2e: scan → draft → saved .docx → content still a layout table. The e2e "security and limits" group now starts in a fresh minute (the suite had reached the 10 scans/minute cap).
