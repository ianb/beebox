---
title: "dapple: cli run cannot write one chosen frame to a chosen file"
workstream: unattached
area: dapple
labels: [dapple]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261210-030912
---

A caller that needs one frame of a sketch as a PNG cannot ask `cli run` for it. `cli run` writes the first and last frames, every `--every N`th frame, and frames with a log or an event, and it writes no PNG for a frame whose pixels match the frame before it (`dapple/src/headless/animation/sheet.ts:55`). So frame N may have no file of its own, and a caller must parse the run's transcript to learn which file holds it.

The gallery site build does this. Its transcript parser first assumed bare frame headings; labeled and "(unchanged)" headings broke the first full build.

## Tension

- An option such as `--frame N --png <file>` writes exactly that frame, unchanged or not, and nothing else. The site build drops its parser.
- The transcript is Markdown read by agents. A program that parses it couples to its headings, which change for agent readability.

The change lands upstream in ianb/dapple, then reaches this repo through `bin/dapple-update`.

## Evidence

- canvas-brushes/20261209T173716Z-plan-reviewed.md
- canvas-brushes/20261209T185527Z-implemented.md
- canvas-brushes/20261209T191135Z-review-adjudicated.md
