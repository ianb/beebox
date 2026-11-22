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

## Measurements (2026-11-22)

`cli run --timing --ratio 2` on scratch copies of the builds, M2 Pro:
- Worksheet: `tick` always returns a new model (`sketch-tea.ts:139–147`), so an idle page costs a full frame: `draw` 13 ms (headless), CPU lower 1.2 ms, encode 0.9 ms, GPU 1.0 ms. With the two paragraphs in one picture, `draw` fell to 7.7 ms, pixels identical. Text widths are already cached (`canvas-loop/src/core/text/measure.ts:56`), so the saving is in building and checking text nodes, not in measuring.
- Character: the sun's glow ran 5 effect passes every frame; as a picture, GPU p50 fell from 2.49 to 1.38 ms, pixels identical.

TEA.md now has a short "Performance" section with these rules.

A renderer-side candidate for the idle cost: WebGPU render bundles. When a frame lowers to the same draw sequence as the last one, replay the recorded bundle instead of lowering and encoding again. This removes the CPU lower and encode time, not the sketch's `draw` time or the GPU work. An unchanged frame could also skip the GPU entirely if the drawing compares equal, which needs a cheap drawing comparison first.
