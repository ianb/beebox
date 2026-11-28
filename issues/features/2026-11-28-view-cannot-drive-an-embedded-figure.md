---
title: "A view that embeds a figure cannot set its params or press its triggers"
workstream: unattached
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — moving a map's page controls into a box
---

A view embeds a figure with `<CardRef cardRef="…" params={…} embed />` (`beebox/box-docs/views.md:421`). The params apply when the figure mounts. The view gets no handle on the mounted figure, so it cannot call `setParam` or `trigger` later, and it does not hear param changes.

`mountSketch` already returns these controls to its host (closed issue [canvas-loop-mountsketch-host-params](../closed/features/2026-11-22-canvas-loop-mountsketch-host-params.md)). A box map used them from page script: a key and a list of favourites outside the canvas drove the figure through `setParam`. In the box, that page script has no home, so the controls had to move inside the sketch as `v.buttons` and canvas drawing. That works, but a view could offer richer controls (forms, lists, links to other cards) if it could drive the figure it embeds.

Questions:
- What the view API would be: a ref or callback prop on `CardRef embed` that receives the figure's handle, or a `params` prop that stays live.
- Whether the activity log should record view-driven param changes the same way as the reader's.
