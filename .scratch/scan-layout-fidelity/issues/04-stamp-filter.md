# 04 – FR-L4 stamp text filter

Status: ready-for-agent
Type: task
Blocked by: 02
Spec: [../spec.md](../spec.md) §5 FR-L4, §7
Vietnamese translation: [04-stamp-filter.vi.md](04-stamp-filter.vi.md)

## What
Drop rotated lines and overlapping lines of a different height; list dropped text in a new additive `droppedText` field of the scan draft result, shown on the review screen.

## Done when
- The corpus score rises for the targeted property and no sample's score drops; baseline regenerated in the same commit.
- `npm run typecheck`, `npm run build`, `npm test`, `npm run test:e2e` pass.

## Comments

**2026-12-04 (from ticket 01 measurements on the NVQS fixture):** body lines are ~29 px high; stamp lines are 18–21 px and sit inside the signature block. Only "BỘ" is rotated (−90°); "XÂY" is at −1.2° and barely overlaps "TL. HIỆU TRƯỞNG", so rule (a) alone misses it and rule (b)'s 30% overlap may too. Expect to tune FR-L4 against the corpus (e.g. small height relative to the page median, combined with being inside a cluster of small lines), keeping principle 2 (relative thresholds) and principle 4 (no sample may get worse).
