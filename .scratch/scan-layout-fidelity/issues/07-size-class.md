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
