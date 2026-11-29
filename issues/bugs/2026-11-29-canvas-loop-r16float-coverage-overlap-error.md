---
title: "canvas-loop coverage is wrong where many edges overlap one pixel on adapters without float32-blendable"
workstream: unattached
area: canvas-loop
labels: [rendering]
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — plan canvas-loop-memory, Track 4 (2026-11-29)
---

The coverage atlas adds each edge's signed area into an `r32float` page (`canvas-loop/src/gpu/atlas.ts:1-4`). On an adapter without the `float32-blendable` feature, device setup falls back to `r16float` (`canvas-loop/src/device/browser.ts:47`).

`r16float` loses precision on the signed intermediate sums. The final clamp `min(|area|, 1)` does not bound these sums. Measured with `canvas-loop/test/gpu/atlas.format.gpu.test.ts`, which forces both formats on one capable adapter:

- With about 16 opposing windings in one pixel, the result goes outside the existing tolerance.
- At 64 windings, 55% of flat pixels are within tolerance (the test requires 99%), and the largest error is 174/255.

Ordinary fixture goldens pass in both formats. The error shows only on heavy self-overlap: many-times-wound paths, and stacked shapes drawn directly on the canvas.

## Possible directions

- On those adapters, accumulate in `rg16float` as a two-part (hi/lo) sum, or split heavy pieces across pages.
- Or detect pieces with high winding counts and draw them through the mesh path, which does not use the atlas.
