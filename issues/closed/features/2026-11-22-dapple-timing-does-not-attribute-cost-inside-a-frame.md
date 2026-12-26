---
title: "dapple --timing does not break a picture's redraw cost down by what is inside it, or dump one frame's work"
workstream: bug-burn-down
area: dapple
labels: [dapple, performance]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261122-015955
resolution: superseded
---

**Closed (superseded, 2026-12-26):** Moved to the dapple repository: https://github.com/ianb/dapple/issues/20

`cli run --timing` adds render counts, work counters, CPU and GPU times, and
new picture versions with their cost, and names the drawings that did the
most work (`dapple/docs/perf.md`). It does not say which effect inside
a picture makes its redraw expensive, and it has no full per-frame work dump. Sessions get that by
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
