---
title: "canvas-loop: ControlOverlay setup is copied in three hosts"
workstream: unattached
area: canvas-loop
labels: [refactor]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261201-022325
---

`ControlOverlay` is created and synced in `src/browser/mount.ts`,
`src/browser/app/playground.ts` and `src/react/SketchFigure/figure/view.tsx`.
Each host repeats the same glue: sync when the overlay is placed, then sync
again when the sketch is ready.

The session that added it reported that two of four review findings came from
the copies drifting (sound unlock, and resetting the shown set). It asked for one
helper in `controls.ts` that owns the glue.

Evidence: `canvas-brushes/20261128T171232Z-implemented.md`,
`canvas-brushes/20261128T171632Z-review-adjudicated.md`.
