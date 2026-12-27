---
title: "dapple: drag paths are under-exercised in sketches and examples"
workstream: bug-burn-down
area: dapple
labels: [dapple]
filed-by: agent
discovered-by: Ian
discovered-in: worktree-canvas-brushes — gallery and examples review, 2026-12-09
resolution: superseded
---

**Closed (superseded, 2026-12-26):** Moved to the dapple repository: https://github.com/ianb/dapple/issues/13

Drag handling in sketches breaks more often than other input, and nothing routinely exercises it. Two bugs in one session were found by hand: the Bounce example crashed when a throw left the canvas (a negative ellipse radius stopped the figure, so neither R nor Restart worked), and the Pan and zoom example could not be dragged at all. The developer agrees drags are underdeveloped but has no solution yet.

## Leads

- A drag pass over the examples and gallery: script a press, moves and release on each draggable target with `cli run` events, including drags that leave the canvas, and read the transcript's per-input verdicts.
- When a sketch maps a drag back through an inverse (screen position to model value), check the round trip and say when it is not exact. Glyph's drag planner moved +220 px for a drag it allowed at +250 px, with no warning.
- A stricter default: a drag that ends off-canvas should still deliver its release, and the docs should show the clamp pattern Bounce needed.
