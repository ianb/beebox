---
title: "dapple: a sketch cannot rasterize a static picture into an image and reuse it, and the image budget is too small for pre-rendered layers"
workstream: bug-burn-down
area: dapple
labels: [production, dapple, resources]
filed-by: agent
discovered-by: agent
discovered-in: production box field report (2026-11-29)
resolution: superseded
---

**Closed (superseded, 2026-12-26):** Moved to the dapple repository: https://github.com/ianb/dapple/issues/23

A large map figure on a production box draws still layers that never change. There is no runtime way to rasterize such a picture into an image and place it again. Forcing tiles to stay as kept images used more memory than drawing them as vectors (1.10 GB against 0.93 GB in the box agent's measurement).

The box worked around this by pre-rendering the still layers with `bbx figure run` and stitching WebP files (about 2.3 MB), then declaring them as figure images. Figure images have two limits, both in `IMAGE_LIMITS` at `dapple/src/scene/images/preload.ts:40`: 4,000,000 bytes of files in all, and 32 MiB of decoded RGBA in all (2048 px a side). The figure schema text says "At most 4 MB a file and in all, 2048 px a side" (`beebox/src/schemas/figure.ts:170`); it does not mention the decoded limit. Only the most zoomed-out level fits. Closer zoom levels need more pixels than the budget allows.

## Tension

Two ways to meet the need, and they differ in cost:

- A `rasterize(picture)` primitive that renders a picture once into a kept image and returns it for `place`. It removes the pre-render and stitch step and the file budget, but the image still costs decoded GPU memory, which the box measured as the problem.
- A larger or per-zoom image budget. It keeps the current declared-file model, but raises the memory a figure can hold and the bytes a card stores.

Related: [a placed picture's kept raster and lit groups](2026-11-22-dapple-lit-group-shades-cached-picture.md) and [large picture pan cost](2026-11-27-dapple-large-picture-pan-cost.md). Design context: [dapple images plan](../../../beebox/docs/implemented-plans/dapple-images.md) and [dapple memory plan](../../../beebox/docs/implemented-plans/dapple-memory.md).

## Partly resolved (2026-11-30)

Phase 1 of the [dapple stills plan](../../../beebox/docs/unimplemented-plans/dapple-tiles.md) landed: a sketch declares parts that never move as stills, the host builds them once into WebP images (`bbx figure stills <card>`), and the browser shows an opaque bottom still under the canvas. This issue stays open for what Phase 2 owes:

- ~~Browser memory does not fall at scale 4 (the image still costs decoded memory).~~ Addressed 2026-11-30: tiled levels landed (the [Phase 2 subplan](../../../beebox/docs/unimplemented-plans/dapple-tiles-phase2.subplan.md)); the plan's experiment measured about 270 to 70 MB of image memory on the map. Phone, windowed desktop Chrome and drift-grid registration checks with tiles are still manual and open.
- ~~For one frame after a resize, the image and the canvas can be misregistered.~~ Fixed 2026-11-30 (`24d392f5c`): the image follows the canvas's stretch in the same frame.
- The image fingerprint covers every imported file, so any edit invalidates it. The boxholder decided this stays a browser console warning; no narrowing planned now.

