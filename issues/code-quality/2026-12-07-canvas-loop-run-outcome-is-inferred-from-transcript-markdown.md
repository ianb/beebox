---
title: "canvas-loop animate and sheet infer a failed run from the transcript's Markdown"
workstream: unattached
area: canvas-loop
labels: [headless]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261207-025811
---

A headless run's `transcript.md` is the only record of whether the run
failed and at which frame. `src/headless/animation/animate.ts` and
`src/headless/animation/sheet.ts` find the failure with a paragraph
heuristic over the rendered Markdown. A quoted log line can fool it, and a
review fix in this area introduced a regression in that detection.

A structured outcome written by the recorder, such as a `- failed: frame N`
header line in `transcript.md` or a `run.json` beside it, would let these
tools read the result instead of parsing prose.

Evidence (coding-feedback entries):

- `canvas-brushes/20261204T203537Z-review-adjudicated.md`
- `canvas-brushes/20261205T222858Z-review-adjudicated.md`
