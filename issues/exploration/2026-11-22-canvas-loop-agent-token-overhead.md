---
title: "canvas-loop: agents make more requests and process more tokens than with D3, p5.js or PixiJS on the same piece"
workstream: unattached
area: canvas-loop
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — canvas-loop head-to-head with D3, p5.js and PixiJS (2026-11-22)
---

In the head-to-head (`research/canvas-loop-head-to-head/README.md`), canvas-loop builds ended with 1.3–1.5× the context of the other libraries on every piece (physics run 1: 2.1×), including the pieces canvas-loop is meant for (character, painterly scene). They processed 1.4–2.7× the tokens and made 1.1–2.1× the model requests (physics run 1 excluded; it lost rounds to harness defects). Wall time followed on the simple pieces. The first version of this issue called the final context size "tokens" and counted transcript lines as "turns"; both are corrected below. The other libraries are in the model's training data; canvas-loop's `TEA.md` and helper docs must be read each time.

To find out before changing anything: which docs the canvas-loop agents read and how many tokens that cost (the subagent transcripts of the head-to-head runs hold this), and how much of each build's token gap is reading versus extra check rounds. Then decide whether a short task-indexed entry point (for example, "a game with input and sound: read these three sections") would cut reading without losing the helpers that made the character and dusk builds faster to write well.

## Measurements (2026-11-22, from the build agents' transcripts)

Model requests (distinct `message.id`) and tokens processed (input, cache write, cache read and output, summed over requests) for every build; the context column is the size of the last request, which the head-to-head's `results/process.tsv` reported as "tokens":

| Build | Requests | Processed | Final context |
|---|---|---|---|
| worksheet canvas-loop | 34 | 3.26M | 131k |
| worksheet canvas-loop in HTML | 28 | 2.24M | 109k |
| physics canvas-loop run 1 | 74 | 9.01M | 176k |
| physics canvas-loop run 2 | 28 | 2.53M | 120k |
| fourier canvas-loop | 25 | 1.82M | 93k |
| character canvas-loop | 30 | 2.78M | 123k |
| dusk canvas-loop | 30 | 3.26M | 142k |
| worksheet D3 / p5 / PixiJS | 20 / 17 / 20 | 1.38M / 1.11M / 1.31M | 87k / 87k / 81k |
| fourier D3 / p5 / PixiJS | 12 / 10 / 14 | 0.67M / 0.54M / 0.81M | 67k / 63k / 70k |
| physics (run 1) D3 / p5 / PixiJS | 17 / 16 / 26 | 1.17M / 1.06M / 1.89M | 86k / 80k / 90k |
| physics run 2 D3 | 19 | 1.29M | 84k |
| character p5 / PixiJS | 20 / 23 | 1.40M / 1.58M | 85k / 86k |
| dusk p5 / PixiJS | 24 / 31 | 2.06M / 2.68M | 110k / 109k |

Cache reads are 90–98% of tokens processed: each request pays again for everything earlier in the context, so a doc read in request 3 is paid for in every later request. Canvas-loop's ratio to the mean of the other libraries, per piece, in requests · processed · final context: worksheet 1.8 · 2.6 · 1.5, fourier 2.1 · 2.7 · 1.4, physics run 2 1.5 · 2.0 · 1.4, character 1.4 · 1.9 · 1.4, dusk 1.1 · 1.4 · 1.3.

Text tool results that entered each agent's context (bytes ÷ 4; images excluded). These figures come from the first pass and were not recomputed:

| Build | Tool-result text | From canvas-loop docs and source | Requests | Images viewed |
|---|---|---|---|---|
| worksheet canvas-loop | 24k | 13k | 34 requests | 16 |
| worksheet canvas-loop in HTML | 20k | 12k | 28 requests | 25 |
| physics canvas-loop (run 1) | 32k | 8k | 74 requests | — |
| worksheet D3 / p5 / PixiJS | 4–6k | 0 (≤1k of library types) | 20 / 17 / 20 requests | 11–15 |

- Every canvas-loop agent ran `cat TEA.md` first (61 KB, about 15k tokens). Claude Code cut that output to a 2 KB preview and saved the rest to a file, so no agent saw the whole file in one read. Five of the seven canvas-loop builds then read the saved copy with `Read` (physics runs 1 and 2, fourier, character, dusk); the first worksheet build read sections with `grep` and `sed`, and the HTML worksheet build also used `grep` and `sed` (its `cat` output showed no preview in a quick check; not examined further). Agents then read `src/browser/*` for what the docs did not say (tab order, figure CSS, page shell). The other agents read no library docs at all.
- The reading is about 13k tokens of the worksheet build's 131k final context, but it is paid for again on every later request. The rest of the gap is more requests (34 for the worksheet against 17–20): headless render rounds, their transcripts, and more checking. How much of the 3.26M versus 1.1–1.4M processed gap is the docs, and how much the extra requests, has not been separated.
- The narrow `dev-cl-shader` knowledge audit answered from 2 files in 11k context, so targeted reading works when the agent knows which section it needs.

## Ideas

1. **A short entry point instead of the whole of `TEA.md`.** A page of about 2–3k tokens: the TEA contract, the ten most used calls with signatures, and a "for X, read section Y" table (text and inputs, sound, creatures, paint, pictures and performance). Tell agents not to read `TEA.md` whole. Test: rerun one build and compare tokens.
2. **Answer the questions agents went to the source for.** Each source read is a docs gap: tab order (filed), figure CSS and focus ring, how a page drives a figure (filed). Fixing them removes those reads.
3. **Start from the nearest example.** Agents that copy a close example sketch read less prose. The entry point could map piece types to examples (`answer-box`, `creature`, `pendulum`, watercolour pieces).
4. **Fewer, cheaper check rounds.** `cli run` could write one contact sheet of the requested snapshots instead of separate frames, and keep its transcript to warnings and handled input by default.

The first is the cheapest test: write the entry point, rerun the worksheet and one painterly piece with fresh agents, and compare against these numbers.

## Outcome (2026-11-22)

Idea 1 was tested and shipped through [canvas-loop-doc-staging](../../beebox/docs/implemented-plans/canvas-loop-doc-staging.md). TEA.md and BRUSHES.md are retired. A sketch agent reads `canvas-loop/docs/start.md` whole: the contract, the core rules (including three performance rules) and an index line per topic file that says what the file holds. It then opens the topic files it needs from `canvas-loop/docs/`. The docs are produced from the facts base in `canvas-loop/facts/`. Box agents get the same files as `canvas-loop.md` and `canvas-loop-<topic>.md`.

On 17 builds of two briefs (plan, "Results (A–E)"), the fair-cut means were 1.27M (A) and 0.90M (D) processed tokens on the worksheet, and 2.52M (A) and 2.64M (D) on the music box. Two runs per cell is thin: no stage beat another on both briefs, and the plan records each comparison as inconclusive or consistent. Every produced file is under 24,000 characters, so no read is cut to a 2 KB preview. `start.md` was read whole in 8 of 8 D and E builds. Of the 23 topic files, 9 were never opened, perf, draw-pictures and contract among them, so the shipped start file carries the perf rules and says when to open those files.

Idea 2 is partly done: the gap facts found by source searches (key focus, the clip shape, motion signatures, root types, gradient stops) are published. Ideas 3 and 4 are not done.
