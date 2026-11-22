---
title: "canvas-loop: a lit group could shade a placed picture's kept raster instead of redrawing it"
workstream: unattached
area: canvas-loop
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — performance triage of the thimble-quay piece (2026-11-22)
---

A picture placed inside a lit group is replayed inline every time the light changes, because lighting reads the group's material layers (`canvas-loop/src/gpu/lower.ts`, the lit-placement bypass of picture tiling). In the thimble-quay piece, clicking a lamp re-lights the town and redraws the whole town picture: a one-off stall of about 30 ms GPU and 55 ms CPU at ratio 2 (`scratch/warn-triage/` data from the triage run, if still present).

Possible change: keep the placed picture's raster (its colour and material layers) and run only the shading pass over the kept layers when lights change. Needs a decision on whether material layers can be kept per version like colour tiles, and how that interacts with the 32 MB idle and 256 MB total raster budgets (`canvas-loop/src/gpu/rasters.ts`). The cost warning already reports the stall.
