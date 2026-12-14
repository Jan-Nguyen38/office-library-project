# 02 – Engine-neutral geometry

Status: ready-for-agent
Type: task
Blocked by: 01
Spec: [../spec.md](../spec.md) §6
Vietnamese translation: [02-geometry.vi.md](02-geometry.vi.md)

## What
Add `OcrLine` and `Box` (normalised 0..1, with angle) to `ocr.types.ts`; the Azure mapper reads `pages[].lines`, `unit`, `height` and fills `lines`/`box` on every block. No change to the draft HTML yet (scores stay equal).

## Done when
- The corpus score rises for the targeted property and no sample's score drops; baseline regenerated in the same commit.
- `npm run typecheck`, `npm run build`, `npm test`, `npm run test:e2e` pass.

## Comments

**2026-12-04 – implemented, awaiting review.**
- `ocr.types.ts`: `Box`, `OcrLine`, `OcrTextBlock`/`OcrTableBlock`; `box` and `lines` are **optional** (approved), with type guards `hasGeometry` (text block with box and ≥1 line) and `hasBox`.
- Mapper: reads `pages[].unit/width/height/lines`; boxes normalised to 0..1 (pixel and inch give the same box), angle from the top edge in raw units; lines matched to paragraphs by span; handwriting removed from lines as from paragraphs. Geometry is skipped when a page has no size.
- `azureLayoutToPages` split into helpers (each under 40 lines).
- Verified: draft HTML is byte-identical on all 15 corpus samples, corpus scores unchanged (baseline not rewritten); 13 new tests in `azure-layout.geometry.spec.ts`, including the real NVQS fixture (header columns on opposite halves, stamp "BỘ" at −90°, signature stroke dropped).
