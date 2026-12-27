---
title: "dapple animate and sheet infer a failed run from the transcript's Markdown"
workstream: bug-burn-down
area: dapple
labels: [headless]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261207-025811
resolution: superseded
---

**Closed (superseded, 2026-12-26):** Moved to the dapple repository: https://github.com/ianb/dapple/issues/8

The recorder knows a run's errors in memory (`RunResult.errors`,
`dapple/src/headless/recorder/tick-recorder.ts`), but the persisted
`transcript.md` carries them only as prose. `src/headless/animation/animate.ts`
and `src/headless/animation/sheet.ts` read that file and find the failure with
a paragraph heuristic. A sketch log such as
`console.log("prefix\n\nframe 5: error in draw: example")` makes `animate`
reject the run and `sheet` treat frame 5 as the failure point. A review fix in
this area also introduced a regression in that detection.

A structured outcome written by the recorder, such as a `- failed: frame N`
header line in `transcript.md` or a `run.json` beside it, would let these
tools read the result instead of parsing prose.

Update 2026-12-21: runs now write `captures.json` with a `complete` flag, and
`animate` and `sheet` read it first (`src/headless/animation/index.ts`). The
prose heuristic remains only in `sheet`'s fallback for runs without that file
(`readRun` in `sheet.ts`). Removing the fallback would close this.

Evidence (coding-feedback entries):

- `canvas-brushes/20261204T203537Z-review-adjudicated.md`
- `canvas-brushes/20261205T222858Z-review-adjudicated.md`
