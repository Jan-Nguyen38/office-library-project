# 08 – (Later, opt-in) Blanks from a filled form

Status: ready-for-human
Type: task
Blocked by: 05, 06, 07
Spec: [../spec.md](../spec.md) §2 D3
Vietnamese translation: [08-filled-form-blanks.vi.md](08-filled-form-blanks.vi.md)

## What
Behind an upload option that is off by default: turn `Label: value` pairs and dates of a completed form into blanks. Starts only once tickets 2–7 are stable.

## Done when
- The corpus score rises for the targeted property and no sample's score drops; baseline regenerated in the same commit.
- `npm run typecheck`, `npm run build`, `npm test`, `npm run test:e2e` pass.

## Comments
