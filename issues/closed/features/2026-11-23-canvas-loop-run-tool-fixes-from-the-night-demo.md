---
title: "canvas-loop: three run-tool fixes from the night demo (dotting warning, faint-mark position, zoom crop names)"
workstream: canvas-brushes
area: canvas-loop
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — moved out of the oil paint plan (2026-11-23)
resolution: implemented
---

**Closed (implemented, 2026-11-23):** abff3f39d, d116ee889, review fixes f7787e491 and 487cae006. Accepted residuals: reused drawings can report the other copy's position; dotting ignores clips; same-rectangle zooms at different scales share a file name.

Three small `cli` problems came up while repainting the night demo. They were in the oil paint plan (`beebox/docs/implemented-plans/canvas-loop-oil-paint-effects.md`) and the boxholder moved them out of it as one follow-up.

1. **Dotting warning.** A sketch that paints with marks shorter than about 1.5 of their width reads as dots, not strokes, and nothing tells the agent. `research/aibrush/monotony-experiment.md` ("Recommendation" 1) proposes a once-per-run warning when at least 30% of a frame's brushed marks (and at least 30 marks) are dots and they cover at least 2% of the canvas. Count coverage by 4 px cells touched, so stacked marks count once. The experiment found it silent on every real piece; re-run it on the night demo before fixing the threshold.
2. **Faint-mark position.** The faint-mark warning (`canvas-loop/src/headless/scene/faint.ts:44`) names the call, the picture and the sketch line, but not where the mark is. Finding one off-canvas overlay in the demo took a bisection by hand. Add the mark's center in its picture's coordinates. Peaks are one per node (`canvas-loop/src/gpu/peaks.ts`), so check whether the node's transform is at hand there first.
3. **Zoom crop names.** `cli zoom` names each crop by its index (`canvas-loop/src/headless/cli/main.ts:108`, `` `${basename(file, ".png")}-crop${index + 1}.png` ``), so a second call overwrites `crop1.png`. Name each crop by its rectangle instead, for example `-crop-<x>,<y>,<w>,<h>.png`.
