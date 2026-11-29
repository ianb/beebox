---
title: "canvas-loop: a picture drawn across its own origin splits into 4 tiles and its placements stop batching"
workstream: canvas-brushes
area: canvas-loop
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — docs-gap check for the PixiJS survey (2026-11-22)
resolution: implemented
---

**Closed (implemented, 2026-11-23):** Origin-crossing pictures batch on the branch (plan canvas-loop-batching-trail-hit-overlay Track 1). A picture wider than a tile with a big blur can still lose batching; pixels stay correct.

Repeated `v.place` calls of one picture normally go out as one instanced GPU
draw (`canvas-loop/src/gpu/draws.ts:143`). A picture whose drawing crosses x = 0
or y = 0 of its own coordinates is kept as 4 tiles, and its placements do not
batch.

Measured headless with 3000 placements of a dot picture:

| Picture | GPU draws per frame | Encode time |
|---|---|---|
| `circle(4, 4, 3)` (one side of the origin) | 2 | about 4 ms |
| `circle(0, 0, 3)` (centered on the origin) | 11,975 | about 42 ms |

Centering a picture on its origin is the natural way to write a sprite, and the
docs' own stall and boat examples do it. `canvas-loop/docs/draw-pictures.md` now
tells authors to draw a picture placed hundreds of times on one side of its
origin (commit `828f09e7f`). That is a workaround for a renderer quirk. The
fix belongs in the renderer: sort or group tile placements so each tile batches,
or keep an origin-crossing picture as one tile when it is small. Once fixed,
remove the docs rule.

The test sketches were in `canvas-loop/out-gaps/` (gitignored, may be gone).
