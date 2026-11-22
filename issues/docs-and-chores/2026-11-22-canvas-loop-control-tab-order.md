---
title: "canvas-loop: document the tab order of v.control inputs"
workstream: unattached
area: canvas-loop
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — canvas-loop head-to-head with D3, p5.js and PixiJS (2026-11-22)
---

The head-to-head worksheet required a sensible tab order through the answer field and the Check and Hint buttons. The canvas-loop agent found in the source, not the docs, that the order follows the order of `v.control` calls in `draw`. `canvas-loop/TEA.md` "Inputs over the canvas" does not mention focus or tab order. The live page's own navigation link and the canvas element also come before the first control.

Proposed change: one sentence in "Inputs over the canvas" ("Tab moves through the inputs in the order `draw` places them"), and a check of whether the canvas should be a tab stop before the controls.
