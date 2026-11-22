---
title: "canvas-loop: styled text runs cannot wrap, so a paragraph with emphasis is hand-wrapped"
workstream: unattached
area: canvas-loop
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — canvas-loop head-to-head with D3, p5.js and PixiJS (2026-11-22)
---

Text runs (bold, italic, colour within one text) are one line: `canvas-loop/TEA.md` "Runs are one line" and "A `w` box aligns the line inside it and does not wrap". The head-to-head worksheet asked for a wrapped explanation with emphasised quantities. The canvas-loop agent wrote its own word-by-word wrapper over runs; the D3, p5 and PixiJS agents used HTML. The code judge listed the wrapper as machinery the library lacks.

Proposed change: let runs wrap at word breaks inside a `w` box, the way plain strings do, keeping the existing `textBounds` result shape (`lines`, `overflow`). Sub- and superscript runs stay unbreakable.
