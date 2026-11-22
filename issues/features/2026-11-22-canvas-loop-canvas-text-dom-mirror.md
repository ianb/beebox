---
title: "canvas-loop: canvas-drawn text has no DOM equivalent for screen readers or selection"
workstream: unattached
area: canvas-loop
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — canvas-loop head-to-head, worksheet (2026-11-22)
---

canvas-loop draws its own text so that headless renders match the browser. The cost: text drawn with `v.text` is invisible to screen readers and cannot be selected or found. In the head-to-head, the code judge flagged the all-canvas worksheet: "the sketch paints the problem and feedback without exposing equivalent readable text or live feedback". The D3, p5.js and PixiJS builds used HTML for that text.

Possible change: in the browser, mirror the frame's text drawings into a visually hidden DOM layer beside the canvas, in drawing order, with an `aria-live` region for text a sketch marks as feedback. Headless renders are unchanged. Needs a decision on what to mirror (all text, or only text the sketch marks) and how to keep it from re-announcing every frame.

Related guidance (boxholder, 2026-11-22: "the rule is fine, though it's more contextual"): where the host page has its own prose (a box card's markdown, an HTML page around `mountSketch`), prose and feedback belong there and canvas text is for labels; the mirror covers what remains on the canvas.
