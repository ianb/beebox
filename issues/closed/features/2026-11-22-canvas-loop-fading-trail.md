---
title: "canvas-loop: no helper for a fading trail behind a moving point"
workstream: canvas-brushes
area: canvas-loop
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — canvas-loop head-to-head with D3, p5.js and PixiJS (2026-11-22)
resolution: implemented
---

**Closed (implemented, 2026-11-23):** ink and marker brushes take opacityByPressure (plan Track 2).

The head-to-head Fourier explainer draws the path traced by the tip of an epicycle chain, fading with age. The canvas-loop agent wrote "a fading polyline (path segments drawn in opacity bands)" and reported "canvas-loop has no built-in trail or fade helper". `/creature`'s `trail` is a different thing: a chain of links that follow a head. The p5.js and PixiJS builds also wrote their own; the code judge scored the canvas-loop build 2 of 5 partly because it re-evaluated 582 historical positions per frame to draw the trail and plot.

Proposed change: a stroke option or helper that draws a polyline with opacity (and optionally width) ramped along its length, so the author passes the points and gets one draw instead of many bands. Sampling the history stays the author's job.

## Research (2026-11-22): PixiJS `MeshRope`

From the PixiJS survey, `research/pixijs-features/README.md` (drawing row 79, ranked candidate 12): "opacity and width ramped along a stroke", cost S-M. PixiJS lacks it too. `Graphics` has no per-vertex alpha, so the PixiJS Fourier build drew its trail in alpha buckets (`fourier/pixi/src/main.ts:187-200` in the head-to-head builds). `MeshRope` (`points`, `textureScale`, `width`) bends a texture strip of one width along a polyline; a fade would need a gradient texture, and a width ramp is not possible. The form to weigh here is an envelope: the author passes points plus opacity and width ramps, and gets one draw.

PixiJS page: [`MeshRope.ts` source](https://github.com/pixijs/pixijs/blob/dev/src/scene/mesh-simple/MeshRope.ts).
