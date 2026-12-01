---
title: "canvas-loop: each module loader copies the sketch module's export names, so a new export touches every loader"
workstream: unattached
area: canvas-loop
labels: [refactor]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261201-022325
---

A sketch module's exports are read in several places, each with its own list
of known names: `src/headless/tea-load.ts`, `src/browser/coerce-module.ts`,
the playground registry (`src/browser/app/registry.ts`), and the React figure
(`src/react/SketchFigure/figure/view.tsx`).

Adding the `stillImages` export took wiring through four loaders and pushed
one track well over its line budget. An earlier plan review in the same
workstream named the same rebuild in the box figure factory. Both asked for one
constructor that every loader calls, so a new export is added once and the type
checker finds the callers.

Evidence: `canvas-brushes/20261121T235301Z-plan-reviewed.md`,
`canvas-brushes/20261130T072850Z-implemented.md`.
