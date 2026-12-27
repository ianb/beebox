---
title: "dapple: an unchanged frame is lowered and encoded again (render-bundle replay)"
workstream: bug-burn-down
area: dapple
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — dapple head-to-head with D3, p5.js and PixiJS (2026-11-22)
resolution: superseded
---

**Closed (superseded, 2026-12-26):** Moved to the dapple repository: https://github.com/ianb/dapple/issues/17

In the head-to-head (`research/dapple-head-to-head/README.md`), the code judge (codex gpt-6-sol) scored four of six dapple builds 1–2 of 5 on implementation efficiency. Every build kept `t` in the model, so each `tick` returned a new model and the browser drew every frame (`dapple/TEA.md`: "In a browser, `draw` runs only when the frame's model is a new object, a param changed, or input arrived"). The worksheet re-split and re-measured two fixed paragraphs every frame while idle. The physics builds rebuilt every settled block, including ones below the viewport. Only the dusk build used `v.picture`, and it scored 5 of 5.

The pieces still held 60 fps, so the cost warnings stayed quiet: the waste is cheap per frame and large in total. Authors (agents) do not reach for pictures unless the piece is visibly slow.

The first two proposals are done (plan `beebox/docs/implemented-plans/dapple-idle-redraw-warning.md`): runs and development figures now warn when `draw` returns the same drawing for 60 redraws from new models or params, and when 400 or more nodes, glyphs and points stay the same for 60 redraws while the rest changes (`dapple/src/scene/same-drawing/watch.ts`). The Performance section of `dapple/docs/perf.md` covers the idle pattern.

What remains is the renderer-side candidate below.

## Measurements (2026-11-22)

`cli run --timing --ratio 2` on scratch copies of the builds, M2 Pro:
- Worksheet: `tick` always returns a new model (`sketch-tea.ts:139–147`), so an idle page costs a full frame: `draw` 13 ms (headless), CPU lower 1.2 ms, encode 0.9 ms, GPU 1.0 ms. With the two paragraphs in one picture, `draw` fell to 7.7 ms, pixels identical. Text widths are already cached (`dapple/src/core/text/measure.ts:56`), so the saving is in building and checking text nodes, not in measuring.
- Character: the sun's glow ran 5 effect passes every frame; as a picture, GPU p50 fell from 2.49 to 1.38 ms, pixels identical.

`dapple/docs/perf.md` has a "Performance" section with these rules.

A renderer-side candidate for the idle cost: WebGPU render bundles. When a frame lowers to the same draw sequence as the last one, replay the recorded bundle instead of lowering and encoding again. This removes the CPU lower and encode time, not the sketch's `draw` time or the GPU work. An unchanged frame could also skip the GPU entirely if the drawing compares equal, which needs a cheap drawing comparison first. The same-drawing watch compares scenes with `sameData` at about 0.05–0.5 ms a frame (measured 2026-11-22), a starting point; it runs only in development and headless runs today.
