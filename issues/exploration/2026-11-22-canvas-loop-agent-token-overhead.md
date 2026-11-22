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

## Measurements (2026-11-22, from the build agents' transcripts)

Text tool results that entered each agent's context (bytes ÷ 4; images excluded):

| Build | Tool-result text | From canvas-loop docs and source | Turns | Images viewed |
|---|---|---|---|---|
| worksheet canvas-loop | 24k | 13k | 61 | 16 |
| worksheet canvas-loop in HTML | 20k | 12k | 67 | 25 |
| physics canvas-loop (run 1) | 32k | 8k | 136 | — |
| worksheet D3 / p5 / PixiJS | 4–6k | 0 (≤1k of library types) | 34–38 | 11–15 |

- Every canvas-loop agent read `TEA.md` whole first (`cat TEA.md`: 61 KB, about 15k tokens), then grepped and re-read sections, then read `src/browser/*` for what the docs did not say (tab order, figure CSS, page shell). The other agents read no library docs at all.
- That reading is roughly half the token gap on the worksheet (about 13k of 45k). The rest is more turns (61–67 against 34–38): headless render rounds, their transcripts, and more checking.
- The narrow `dev-cl-shader` knowledge audit answered from 2 files in 11k context, so targeted reading works when the agent knows which section it needs.

## Ideas

1. **A short entry point instead of the whole of `TEA.md`.** A page of about 2–3k tokens: the TEA contract, the ten most used calls with signatures, and a "for X, read section Y" table (text and inputs, sound, creatures, paint, pictures and performance). Tell agents not to read `TEA.md` whole. Test: rerun one build and compare tokens.
2. **Answer the questions agents went to the source for.** Each source read is a docs gap: tab order (filed), figure CSS and focus ring, how a page drives a figure (filed). Fixing them removes those reads.
3. **Start from the nearest example.** Agents that copy a close example sketch read less prose. The entry point could map piece types to examples (`answer-box`, `creature`, `pendulum`, watercolour pieces).
4. **Fewer, cheaper check rounds.** `cli run` could write one contact sheet of the requested snapshots instead of separate frames, and keep its transcript to warnings and handled input by default.

The first is the cheapest test: write the entry point, rerun the worksheet and one painterly piece with fresh agents, and compare against these numbers.
