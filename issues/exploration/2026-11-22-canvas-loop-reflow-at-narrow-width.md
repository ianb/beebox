---
title: "canvas-loop: a sketch has one fixed size, so text and layout scale down instead of reflowing"
workstream: unattached
area: canvas-loop
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — canvas-loop head-to-head with D3, p5.js and PixiJS (2026-11-22)
---

The head-to-head worksheet had to fit a 600 px wide viewport without horizontal overflow. The D3, p5.js and PixiJS builds used HTML for the prose, so their text rewrapped and sections stacked. The canvas-loop build draws at its fixed `canvas` size, so the browser scaled the whole page down: the text and controls got smaller and the line breaks stayed the same. This was the only checklist item a build missed in the experiment, and it put canvas-loop last of four in the blind quality ranking for that piece.

Questions to settle before a plan:
- Should a sketch receive its actual width (a param or `msg`) and lay out for it, with `canvas.width` as the design width? This changes determinism: a headless render would need to name the width.
- Or should prose-heavy pieces use HTML around a canvas-loop figure, and the docs say so?

**Head-to-head confound (2026-11-22).** The canvas-loop agent was pointed at `cli page`, which generates the whole page; the other systems started from an HTML template. `mountSketch` can already put a figure inside a page with HTML prose and inputs, and the figure resizes to its host's width, so the second option above may need only docs and an example (a worksheet page: HTML prose and inputs, canvas-loop diagram, params driven by the inputs) rather than engine work. The boxholder (2026-11-22): "The use of HTML in some of the p5js (like worksheet) was better, but presumably could also have been done with canvas-loop?"
