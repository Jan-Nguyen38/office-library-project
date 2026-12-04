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
