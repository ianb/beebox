---
title: "canvas-loop: agents spend 1.3–1.5× the tokens of D3, p5.js or PixiJS on the same piece"
workstream: unattached
area: canvas-loop
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — canvas-loop head-to-head with D3, p5.js and PixiJS (2026-11-22)
---

In the head-to-head (`research/canvas-loop-head-to-head/README.md`), canvas-loop builds used 1.3–1.5× the tokens of the other libraries on every piece, including the pieces canvas-loop is meant for (character, painterly scene). Wall time followed tokens on the simple pieces. The other libraries are in the model's training data; canvas-loop's `TEA.md` and helper docs must be read each time.

To find out before changing anything: which docs the canvas-loop agents read and how many tokens that cost (the subagent transcripts of the head-to-head runs hold this), and how much of each build's token gap is reading versus extra check rounds. Then decide whether a short task-indexed entry point (for example, "a game with input and sound: read these three sections") would cut reading without losing the helpers that made the character and dusk builds faster to write well.
