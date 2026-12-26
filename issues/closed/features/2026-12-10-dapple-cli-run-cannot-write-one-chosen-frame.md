---
title: "dapple: cli run cannot write one chosen frame to a chosen file"
workstream: bug-burn-down
area: dapple
labels: [dapple]
needs: [decision]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261210-030912
resolution: superseded
---

**Closed (superseded, 2026-12-26):** Moved to the dapple repository: https://github.com/ianb/dapple/issues/24

A caller that wants frame N of a sketch as one PNG file cannot ask `cli run` for it. `cli run` has no frame or output-file option; `--out` names a directory (`dapple/src/headless/cli/main.ts:185`). The recorder captures the first and last frames, every `--every N`th frame, and frames with a non-quiet log, event, or snapshot (`dapple/src/headless/recorder/tick-recorder.ts`). A captured frame whose pixels match the previous capture reuses that capture's PNG. So frame N can have no file of its own.

The gallery site build finds the frame's file by parsing the run transcript. Its first parser assumed bare frame headings; labeled and "(unchanged)" headings broke the first full build.

## What exists

- `teaRun()` (exported from `dapple/src/exports/headless.ts`) returns structured `captures` with frame numbers and file names, including reused images (`tick-recorder.ts`). A TypeScript caller can use it without the transcript.
- `cli sheet <run-dir> --frames N --out file.png` writes a labeled sheet, not a bare frame.

## Tension

An export option on `cli run` (for example, frame N to one file) could remove the gallery's transcript parser. The flag names, and whether that mode still writes a transcript, are a decision for the dapple owner. The alternative is to move the gallery build to `teaRun()`.

The change lands upstream in ianb/dapple, then reaches this repo through `bin/dapple-update`.

## Evidence

- canvas-brushes/20261209T173716Z-plan-reviewed.md
- canvas-brushes/20261209T185527Z-implemented.md
- canvas-brushes/20261209T191135Z-review-adjudicated.md
