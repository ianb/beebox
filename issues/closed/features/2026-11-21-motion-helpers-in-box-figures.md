---
title: "Let box figures use canvas-loop's motion helpers"
workstream: canvas-brushes
area: beebox
design: ../../../beebox/docs/plans/canvas-loop-motion.md
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — canvas-loop gained pure motion helpers importable as values from @ianbicking/canvas-loop/motion
resolution: implemented
---

**Closed (implemented, 2026-11-21):** Resolved on worktree-canvas-brushes: box figures bundle and typecheck @ianbicking/canvas-loop helper subpaths; release smoke (box tsc step) passes. No divergence.

canvas-loop sketches may now import pure helpers in seconds (spans, waves, walks, springs, easing) from `@ianbicking/canvas-loop/motion` (`canvas-loop/TEA.md`, "Motion helpers"). Box figures cannot: the figure bundler (`beebox/src/webapp/views/compiler/compile.ts`, `bundleView`, both browser and node targets) has no mapping for the name, and a packed install ships no canvas-loop source (`beebox/tsconfig.declarations.canvas-loop.json` builds declarations for the root export only). So the figure check refuses the import (`motion: false` in `beebox/src/core/figure-sketch-check.ts`), which keeps it from passing a figure that then fails to build.

Supporting it needs a decision on how the engine ships the helpers: bundle `canvas-loop/src/exports/motion.ts` into the engine and map the name in `bundleView` for both targets, and add `motion.ts` to the declaration build so the packed check can resolve it. Then drop `motion: false` and tell the box agent's figure instructions about the helpers. The box agent writes figures in frames today; seconds on the tick (`msg.t`) already reach box figures.
