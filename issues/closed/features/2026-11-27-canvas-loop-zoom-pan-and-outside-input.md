---
title: "canvas-loop: no wheel/pinch messages and no page handle to set params or send triggers, so zoom/pan and outside data need DOM hacks"
workstream: canvas-brushes
area: canvas-loop
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — Powderhorn picture-book map, round 9 (2026-11-27)
resolution: implemented
---

**Closed (implemented, 2026-11-28):** Resolved 2026-11-28 on the canvas-brushes branch: wheel and pinch messages, the page handle (setParam, trigger), and zoom without re-raster for flat pictures (GPU meshes, plan canvas-loop-zoom-and-tile-cost). The aria-label gap was not real. Tile-path re-raster stays in canvas-loop-large-picture-pan-cost; fullscreen in box-fullscreen-container.

Needs a design pass with the boxholder before any plan.

The Powderhorn picture-book map (scratch sketch, exhibit `powderhorn-picture-book-map`) needed pinch-to-zoom, scroll-to-pan, zoom presets and a fullscreen button. The boxholder asked for "pinch to zoom (with scroll wheel being for panning)" and for the fullscreen button "directly in the interactive".

Gaps found:
- `Msg` (`canvas-loop/docs/start.md`, "Messages") has no wheel or pinch event. Trackpad pinch arrives in a browser as a ctrl+wheel event and touch pinch as two pointers; neither reaches `update`.
- The live page keeps no handle for calling `setParam` or sending a `trigger` from page script. The map's exhibit script found the hidden `camera` param's input in the param panel by its label text and dispatched an `input` event. That depends on panel markup.
- The param panel's text inputs have no `aria-label` (seen while doing the above). Correction (2026-11-28): not so. Each panel input sits inside a `<label>` row with the param's label (`canvas-loop/src/browser/controls.ts` `row`; the React `ParamControls` does the same), and inputs placed by `v.control` get `aria-label` (`controls.ts` `bareInput`). An accessibility snapshot names them, for example `textbox "Answer"`.
- A sketch cannot ask for fullscreen; the exhibit page script does it from an HTML button over the canvas. This is part of the HTML-layer question in `issues/features/2026-11-24-figure-html-layer-around-canvas.md` and the fullscreen container in `issues/features/2026-11-24-box-fullscreen-container.md`.
- Outside data (for example live bus positions) has no way into a running sketch except the same param hack.

Workaround in use: page script → hidden param "zoom cx cy" → the sketch draws its plate under a camera transform, re-rastering kept pictures per zoom step (about 1 s headless per step).

Questions:
- whether wheel/pinch become `Msg` variants (recorded in events files like other input), or a built-in camera that the runtime owns;
- a supported page-side handle (`figure.setParam`, `figure.trigger`) and how replay records what it sent;
- whether a re-raster on zoom can be avoided or made incremental.

Status (2026-11-27): wheel and pinch `Msg` variants are done (see `beebox/docs/plans/canvas-loop-wheel-and-pinch.md`). The page handle is done: on a `cli page` page, `document.querySelector(".cl-figure").figure` holds `setParam` and `trigger`, and a bubbling `cl-figure-ready` event carries it; accepted calls record as `param` and `trigger` events, which an events file replays (`canvas-loop/docs/embed-html.md`, "Controls from a live page's script"; `beebox/docs/implemented-plans/canvas-loop-page-handle.md`). The map's `pagejs/` scripts can switch to it. Still open: the param-panel `aria-label`s, fullscreen from the sketch, and the re-raster on zoom.

Status (2026-11-28, later): the panel inputs were already labelled (correction above). The re-raster on zoom is avoided for flat pictures: they draw from kept GPU meshes under the exact transform (`beebox/docs/plans/canvas-loop-zoom-and-tile-cost.md`, Track 4); every ground, standing and top tile of the map takes that path, and the map's `+` button input-to-present went from 277 ms to under 45 ms. Pictures that need a raster (brushes, effects, masks, lighting) still re-raster per zoom step; [canvas-loop-large-picture-pan-cost](../../features/2026-11-27-canvas-loop-large-picture-pan-cost.md) keeps that. Fullscreen belongs to the box container ([box-fullscreen-container](../../features/2026-11-24-box-fullscreen-container.md)), not to the sketch.
