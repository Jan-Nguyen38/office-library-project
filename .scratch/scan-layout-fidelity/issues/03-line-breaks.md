# 03 – FR-L1 line breaks

Status: ready-for-agent
Type: task
Blocked by: 02
Spec: [../spec.md](../spec.md) §5 FR-L1
Vietnamese translation: [03-line-breaks.vi.md](03-line-breaks.vi.md)

## What
Centred/right-aligned blocks (and title, header, signature blocks) keep their line breaks as `<br>`; body paragraphs are joined as today.

## Done when
- The corpus score rises for the targeted property and no sample's score drops; baseline regenerated in the same commit.
- `npm run typecheck`, `npm run build`, `npm test`, `npm run test:e2e` pass.

## Comments

**2026-12-04 – implemented, awaiting review.**
- `scan/layout-rules.ts` (engine-neutral): `alignOf` (moved from the mapper, same results), `contentRange`, `isWrapped`, `splitMerged`, `keptLines`. `scan/vn-admin.ts`: `isNationalName`/`isMotto` (moved from the post-processor).
- Deviation from the approved plan, with evidence: the ≥ 1.15 line-height split was replaced by "capitals followed by sentence case inside a title/heading block" (see spec FR-L1). The height rule split the national name from the motto on `don-xin-nghi-phep`.
- Corpus vs the previous baseline (no sample lower; baseline rewritten): `lines` now perfect on all 14 seed samples; bao-cao +1 presence +2 align +1 lines +1 size; don-xin +1 presence +1 align +2 lines +1 size; bao-gia, hop-dong, thu-moi +1 lines each; NVQS lines 4 → 6/9.
- Left for later tickets: NVQS "HIỆU TRƯỞNG…" and "Căn cứ…" stay one block with `<br>` (same case-change, but Azure marks it a plain paragraph; bold vs italic is not visible without styleFont); stamp lines inside the signature block (ticket 04); column alignment of the header (ticket 05).
