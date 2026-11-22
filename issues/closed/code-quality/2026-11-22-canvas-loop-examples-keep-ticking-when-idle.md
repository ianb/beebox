---
title: "canvas-loop: six gallery examples keep changing the model after they go still"
workstream: canvas-brushes
area: canvas-loop
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — same-drawing warning (2026-11-22)
resolution: implemented
---

**Closed (implemented, 2026-11-22):** Fixed by the canvas-loop dev diagnostics plan (commits a480574e1, e1ac6b2f7): the six examples plus night-room and scale no longer tick when idle.

Run past their scripted events (`cli run src/examples/<name>-tea.ts --events … --frames 600`), six examples trip the new idle warning ("`draw` ran 60 times in a row for a new model or params and returned the same drawing each time"): bounce (frames 111–170), images (68–127), lamps (108–167), scale (132–191), shader (121–180) and sound (97–156). `examples:check` stays clean because its runs end before 60 idle redraws.

The patterns are the ones TEA.md "Performance" tells authors to avoid, so the examples teach them:
- `images` and `lamps` store `t` or `frame` from every `tick` (`return { ...model, t: msg.t }`).
- `scale` eases `tilt` by `* 0.15` without snapping, so it never arrives.
- `bounce` keeps applying `fall` to a ball at rest.

A fix per example: return the same model from `tick` when nothing moves (snap eases; keep a start frame instead of the current one). Each change should leave the example's scripted frames pixel-identical, which `examples:check` determinism and a frame diff can confirm.
