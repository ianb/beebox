---
title: "dapple: a kept picture re-processes its whole drawing when a new part scrolls into view, and param messages in the live page cost a long frame"
workstream: bug-burn-down
area: dapple
filed-by: agent
discovered-by: boxholder
discovered-in: worktree-canvas-brushes — Powderhorn picture-book map, panning jank (2026-11-27)
resolution: superseded
---

**Closed (superseded, 2026-12-26):** Moved to the dapple repository: https://github.com/ianb/dapple/issues/22

The boxholder reported the picture-book map (scratch sketch, exhibit `powderhorn-picture-book-map`) as "definitely jank … when zoomed in especially, and when the park is on screen". Measured in a browser at devicePixelRatio 2, 1512×945, zoomed 2× on the park, while panning: p95 18.1 ms, 11 frames over 20 ms, long animation frames of 90–251 ms.

Two causes sit in dapple (the sketch worked around both; see `scratch/map/NOTES.md` in that worktree, gitignored):

1. **A picture's cost on scroll-in is its whole drawing, not the visible part.** When a new region of a kept picture comes into view at a zoom, the runtime re-processes the picture's entire drawing for that region. A canopy layer of one shape with 1,800 rings showed 300–430 ms of re-drawing per second of panning; a buildings-and-trees picture of about 40,000 calls cost the same way. The sketch worked around it by rasterizing the canopy to an image and splitting buildings and trees into 128-px tile pictures clipped to their squares. A sketch author should not need to know this; either the runtime culls a picture's drawing to the region it is rastering, or the docs say plainly that large pictures should be tiled.
2. **Param messages in the live page cost a long frame roughly every second** during a stream of them (the map sent a `cmd` text param per pan step). Where the time goes was not traced. The map now pans by pointer drag; zoom and its key buttons still go through params.

Related: `issues/closed/features/2026-11-27-dapple-zoom-pan-and-outside-input.md` (wheel and pinch, now being built; a page handle for params), and the tiles discussion in this session (a bigger map needs tiled kept pictures).

Status (2026-11-28): the long frame on param messages did not reproduce after the picture-version lookup, param-panel rebuild skip and freeze skip fixes (`cli perf` tool, `dapple/test/gpu/perf-map`). Open: cause 1, whole-drawing re-processing on scroll-in; plan `beebox/docs/implemented-plans/dapple-zoom-and-tile-cost.md` (draft, not implemented).

Status (2026-11-28, later): cause 1 is resolved for flat pictures (fills, plain strokes, clips, text, images, nested flat pictures). They now draw from kept GPU meshes under the exact transform, so scrolling a new part into view walks no drawing (plan Track 4, on the canvas-brushes branch). On the map every ground, standing and top tile takes that path: no long animation frame in `cli perf`, `+` button input-to-present at most about 40 ms. On the committed benchmark (`steps.json`): no long frame, zoom input-to-present p95 49 ms. Track 1 also stopped a refused nested tile from leaving its parent kept with ink missing. Still open: a picture that needs a raster (brushes, effects, masks, lighting, backdrop-reading blends) stays on the tile path, and each new tile there still walks the whole drawing. The plan's Track 2 (a per-version spatial index for tile lowering) runs only if `cli perf` shows tile-path lowering over 30 ms in a frame; no current sketch does.
