---
title: "canvas-loop animate and sheet infer a failed run from the transcript's Markdown"
workstream: unattached
area: canvas-loop
labels: [headless]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261207-025811
---

The recorder knows a run's errors in memory (`RunResult.errors`,
`canvas-loop/src/headless/recorder/frame-recorder.ts:20`), but the persisted
`transcript.md` carries them only as prose. `src/headless/animation/animate.ts`
and `src/headless/animation/sheet.ts` read that file and find the failure with
a paragraph heuristic. A sketch log such as
`console.log("prefix\n\nframe 5: error in draw: example")` makes `animate`
reject the run and `sheet` treat frame 5 as the failure point. A review fix in
this area also introduced a regression in that detection.

A structured outcome written by the recorder, such as a `- failed: frame N`
header line in `transcript.md` or a `run.json` beside it, would let these
tools read the result instead of parsing prose.

Evidence (coding-feedback entries):

- `canvas-brushes/20261204T203537Z-review-adjudicated.md`
- `canvas-brushes/20261205T222858Z-review-adjudicated.md`
