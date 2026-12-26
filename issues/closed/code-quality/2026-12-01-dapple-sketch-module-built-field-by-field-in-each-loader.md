---
title: "dapple: three module loaders copy the sketch module's export names, so a new export touches each"
workstream: bug-burn-down
area: dapple
labels: [refactor]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261201-022325
resolution: superseded
---

**Closed (superseded, 2026-12-26):** Moved to the dapple repository: https://github.com/ianb/dapple/issues/6

A sketch module's exports are copied field by field in three places, each with
its own list of known names: `src/headless/tea-load.ts`,
`src/browser/coerce-module.ts`, and the React figure
(`src/react/SketchFigure/figure/view.tsx`). The playground registry passes the
namespace object through `asPlaygroundModule` unchanged.

The session that added the `stills` export (and the `stillImages` mount
option) reports wiring it through four module loaders, which pushed one track
well over its line budget. An earlier plan review in the same workstream named
the same rebuild in the box figure factory. Both asked for one constructor that
every loader calls, so a new export is added once and the type checker finds
the callers.

Evidence: `canvas-brushes/20261121T235301Z-plan-reviewed.md`,
`canvas-brushes/20261130T072850Z-implemented.md`.
