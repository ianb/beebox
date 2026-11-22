---
title: "canvas-loop: sketches rebuild static art every frame, and nothing tells the author"
workstream: unattached
area: canvas-loop
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — canvas-loop head-to-head with D3, p5.js and PixiJS (2026-11-22)
---

In the head-to-head (`research/canvas-loop-head-to-head/README.md`), the code judge (codex gpt-6-sol) scored four of six canvas-loop builds 1–2 of 5 on implementation efficiency. Every build kept `t` in the model, so each `tick` returned a new model and the browser drew every frame (`canvas-loop/TEA.md`: "In a browser, `draw` runs only when the frame's model is a new object, a param changed, or input arrived"). The worksheet re-split and re-measured two fixed paragraphs every frame while idle. The physics builds rebuilt every settled block, including ones below the viewport. Only the dusk build used `v.picture`, and it scored 5 of 5.

The pieces still held 60 fps, so the cost warnings stayed quiet: the waste is cheap per frame and large in total. Authors (agents) do not reach for pictures unless the piece is visibly slow.

Possible changes, needing a decision:
- In development, warn when a sketch's drawing is identical for many frames in a row while the model keeps changing ("draw is rebuilding the same picture; keep time out of the model while idle, or place static art in a picture").
- Warn when a large subtree (many shapes, or wrapped text) is rebuilt every frame with the same inputs, pointing at `v.picture`.
- In TEA.md's animation section, show the idle pattern: stop ticking the clock into the model when nothing moves.
