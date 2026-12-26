---
title: "dapple coverage is wrong where many edges overlap one pixel on adapters without float32-blendable"
workstream: bug-burn-down
area: dapple
labels: [rendering]
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — plan dapple-memory, Track 4 (2026-11-29)
resolution: implemented
---

**Closed (implemented, 2026-12-26):** Adapters without `float32-blendable` now sum coverage in an `rgba16float` page as four digits, which never rounds while at most 255 edges reach a pixel. Deeper overlaps can still leave visible ink, but in fewer of the tested cases than before. Coverage pages there take 8 bytes a pixel instead of 2. Fixed in ianb/dapple; this repository's copy is at 0c7d0fddac71.

The coverage atlas adds each edge's signed area into an `r32float` page (`dapple/src/gpu/atlas.ts:1-4`). On an adapter without the `float32-blendable` feature, device setup falls back to `r16float` (`dapple/src/device/browser.ts:47`).

`r16float` loses precision on the signed intermediate sums. The final clamp `min(|area|, 1)` does not bound these sums. Measured with `dapple/test/gpu/atlas.format.gpu.test.ts`, which forces both formats on one capable adapter:

- With about 16 opposing windings in one pixel, the result goes outside the existing tolerance.
- At 64 windings, 55% of flat pixels are within tolerance (the test requires 99%), and the largest error is 174/255.

Ordinary fixture goldens pass in both formats. The error shows only on heavy self-overlap: many-times-wound paths, and stacked shapes drawn directly on the canvas.

## Possible directions

- On those adapters, accumulate in `rg16float` as a two-part (hi/lo) sum, or split heavy pieces across pages.
- Or detect pieces with high winding counts and draw them through the mesh path, which does not use the atlas.
