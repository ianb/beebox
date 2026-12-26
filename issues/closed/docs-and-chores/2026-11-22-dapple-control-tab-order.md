---
title: "dapple: document the tab order of v.control inputs"
workstream: bug-burn-down
area: dapple
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — dapple head-to-head with D3, p5.js and PixiJS (2026-11-22)
resolution: superseded
---

**Closed (superseded, 2026-12-26):** Moved to the dapple repository: https://github.com/ianb/dapple/issues/9

The head-to-head worksheet required a sensible tab order through the answer field and the Check and Hint buttons. The dapple agent found in the source, not the docs, that the order follows the order of `v.control` calls in `draw`. `dapple/docs/input-params.md`, which covers `d.control`, does not mention focus or tab order. The live page's own navigation link and the canvas element also come before the first control.

Proposed change: one sentence where `input-params.md` describes `d.control` ("Tab moves through the inputs in the order `draw` places them"), and a check of whether the canvas should be a tab stop before the controls.
