---
title: "dapple: tile lowering churns the JavaScript heap (686 MB as left on the Powderhorn map against 195 MB for a PixiJS version)"
workstream: dapple-migration
area: dapple
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — Powderhorn map comparison with a PixiJS reimplementation, and the mesh spike (2026-11-28)
resolution: implemented
---

**Closed (implemented, 2026-12-14):** Resolved by the dapple 539c9ebb pin (36a26a8d7 branch): stills and the tile lowering path are removed upstream, so the churn described no longer exists. Not re-measured.

After a `cli perf` run on the Powderhorn picture-book map (a private scratch sketch), the page's JavaScript heap held 686 MB. A PixiJS reimplementation of the same map held 195 MB after the same run. The mesh-spike agent traced most of the difference to allocation churn while lowering raster tiles: on the committed benchmark, the heap as left was 322 MB on the tile path and 77 MB on the spike's mesh path, and about 22 MB after a forced collection on both. So the memory is garbage that has not been collected yet, not retained data.

The heap figure matters because a page with a large heap collects longer and more often, and a phone has less room.

## Measured now (2026-11-28, mesh renderer in the branch)

`cli perf test/gpu/perf-map/sketch-tea.ts`, headless Chrome, 1512×945 at dpr 2, 3 runs, medians:

| Script | Heap used as left | After a forced collection | Long frames |
|---|---|---|---|
| `steps.json` (one 36,000-call standing picture) | 63.8 MB | 25.1 MB | 0 |
| `steps-tiled.json` (the same art in tile pictures) | 96.1 MB | 38.4 MB | 0 |

Renderer held after run 1, `steps.json`: mesh buffers 41 MB (and 41 MB of CPU arrays), MSAA band targets 57 MB, textures 38 MB, no kept tiles. `steps-tiled.json`: mesh buffers 88 MB, 805 chunks.

The map was not measured again here. Its pictures now take the mesh path, so its heap is expected to fall in the same way.

## What remains

The churn is in tile lowering (`dapple/src/gpu/lower.ts`, `place-pictures.ts`), which still runs for every picture that needs a raster: brushes, effects, masks, lighting, backdrop-reading blends. A brushed map would show the old figure. Open questions:

- where the tile lowering allocates per call (per-item objects, arrays per tile, typed arrays not pooled), measured with `cli perf --trace` on a sketch whose large picture is brushed;
- whether the mesh path's 41 MB of CPU arrays should stay after upload (`MeshCache` keeps the CPU parts with the GPU parts, `beebox/docs/implemented-plans/dapple-zoom-and-tile-cost.md`, "Kept and freed").

Related: [dapple-large-picture-pan-cost](../../features/2026-11-27-dapple-large-picture-pan-cost.md) (the time cost of the same tile walk).
