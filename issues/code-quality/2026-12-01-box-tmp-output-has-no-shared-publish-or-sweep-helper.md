---
title: "Commands that write output under a box's _tmp/ have no shared create-only publish or link-safe sweep helper"
workstream: unattached
area: beebox
labels: [refactor]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261201-022325
---

`bbx figure run --out` reserves an empty target under `_tmp/`, writes into a
sibling staging folder, and publishes with one rename
(`src/cli/commands/figure/out-path.ts`). Housekeeping's `_tmp/` sweep has its
own per-area rules (`src/core/housekeeping.ts`). Only the `_tmp/figure-stills/`
branch checks for a linked directory with `lstat`; a linked `_tmp/browser/` is
followed, and its stale files are deleted in the link's target.

One workstream reports that the cross-model review of `--out` found four defects in its
cleanup paths (deletion of kept output through the managed tree, staging
races, long names). It also reports that a later review found a housekeeping fix made the
sweep follow a symbolic link to a cache root. Both sessions asked for a shared
helper: one to reserve, stage, and publish create-only output under `_tmp/`, and
one to sweep a cache directory by entry age without following links, each with
tested cleanup.

[box-layout.md](../../beebox/docs/box-layout.md#_tmp--scratch) now states the
rules. This issue is for the helpers.

Evidence: `canvas-brushes/20261130T070945Z-implemented.md`,
`canvas-brushes/20261130T071927Z-review-adjudicated.md`,
`canvas-brushes/20261130T075939Z-review-adjudicated.md`.
