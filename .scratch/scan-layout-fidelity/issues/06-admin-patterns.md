# 06 – FR-L3 administrative document patterns

Status: ready-for-agent
Type: task
Blocked by: 05
Spec: [../spec.md](../spec.md) §5 FR-L3
Vietnamese translation: [06-admin-patterns.vi.md](06-admin-patterns.vi.md)

## What
When the national name is found: agency/national-name header as a two-column layout row; signature block (`TL.`, `KT.`, `Q.`, `TM.`, capitalised titles) in the right column, centred. National name and motto stay bold.

## Done when
- The corpus score rises for the targeted property and no sample's score drops; baseline regenerated in the same commit.
- `npm run typecheck`, `npm run build`, `npm test`, `npm run test:e2e` pass.

## Comments

**2026-12-04 – implemented, awaiting review.**
- `scan/vn-admin-layout.ts`: `withSignatureTable` (runs before FR-L2) and `withCentredHeader`; `isSignatureTitle` in `vn-admin.ts`. Layout table cells now hold several blocks and an optional imposed alignment (`LayoutCell`).
- Found while testing and fixed: a signature block close to the right margin was split by FR-L1 (widest line "right", others "left"), leaving "TL. …" outside the table. FR-L1 now also requires the line centres to be more than 10% of the width apart; FR-L3 keeps title blocks stacked right above the last title together.
- Corpus: NVQS column 10 → 12/12, align 18 → 20/21; seed samples unchanged; no sample lower; baseline rewritten.
- Tests: `vn-admin-layout.spec.ts` (10), one FR-L1 regression test; the FR-L2 e2e now expects the centred header row.
- **To re-check with more real scans:** the 40% (signature in the right part) and 30% (body text) thresholds and the "Nơi nhận" rule are measured on NVQS only (which has no "Nơi nhận") plus unit tests. Re-measure as soon as real official letters or decisions with "Nơi nhận" are in `test/fixtures/scan/`.
