---
title: "bbx figure diff pairs only labeled snapshots, so unlabeled captures of two runs cannot be compared"
workstream: unattached
area: beebox
labels: [dapple]
filed-by: agent
discovered-by: agent
discovered-in: worktree-dapple-migration — comparing figures across two engines
---

`bbx figure diff <before> <after>` matches captures by snapshot label and reports "no snapshot label is in both runs" when a run has none. A run made with `--capture-inputs` holds many unlabeled captures (the first image, one per input), and a figure with no script holds one unlabeled capture.

The December 2026 migration compared 26 figures across two engines. It needed a scratch script that pairs captures by tick (the after image in effect at each before capture's tick) and compares decoded pixels, and that also compares each scripted input's verdict line in the two transcripts. For a figure whose script changed from a timeline to a sequence, ticks no longer exist, and workers paired captures by input order by hand.

`run.json` already records each capture's position and file. A comparison by position, with labels as a second key, would cover both cases; so would a verdict comparison, which found dropped inputs that the pixel comparison could not.
