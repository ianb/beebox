---
title: "canvas-loop --timing does not show which drawing inside a frame or picture costs the time"
workstream: unattached
area: canvas-loop
labels: [canvas-loop, performance]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261122-015955
---

`cli run --timing` adds render counts, work counters, CPU and GPU times, and
new picture versions with their cost (`canvas-loop/README.md`, run options).
Performance work still needs to know which drawing inside a frame, or which
effect inside a picture, makes a redraw expensive. Sessions get that by
writing scratch scripts that patch renderer prototypes to dump per-frame
work.

Evidence (coding-feedback entries):

- `canvas-brushes/20261122T012934Z-plan-reviewed.md` — a plan targeted the
  wrong construct because nothing showed that a wash inside a picture caused
  the redraw cost; asks for a per-drawing cost breakdown for pictures in
  `--timing`.
- `canvas-brushes/20261122T021130Z-implemented.md` — asks for a per-frame
  work dump as a CLI flag, to replace the scratch prototype-patching scripts.
- `canvas-brushes/20261122T011712Z-implemented.md` — the diorama cost was a
  1,000-edge clip, found only after a new counter was added.
