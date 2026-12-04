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
