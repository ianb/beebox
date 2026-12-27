---
title: "A box's own tsc should resolve dapple's helper modules in shared code"
workstream: canvas-brushes
area: beebox
design: ../../../beebox/docs/implemented-plans/dapple-sketch-helpers.md
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — box figures gained value imports from @ianb/dapple/motion, /random, /geometry, /color and /creature
resolution: implemented
---

**Closed (implemented, 2026-11-21):** Resolved on worktree-canvas-brushes: box figures bundle and typecheck @ianb/dapple helper subpaths; release smoke (box tsc step) passes. No divergence.

A box figure may import dapple's helper modules as values (`box-docs/card-figure.md`), in its entry and in shared box code it imports (`src/lib/…`). The figure check (`beebox/src/core/figure-sketch-check.ts`) and the figure bundler (`beebox/src/webapp/views/compiler/dapple-helpers.ts`) both map the names, and `bbx figure run --lib` checks shared code the same way. A box's ordinary `pnpm exec tsc` does not: the box tsconfig extends `beebox/tsconfig.base.json`, whose `paths` map only `@/*`, so a `src/lib` file that imports `@ianb/dapple/geometry` fails the box-wide type check while the figure that uses it passes and runs.

The fix is likely a `paths` entry per helper in `tsconfig.base.json` pointing into the installed engine's shipped declarations (`node_modules/beebox/dist/dapple/src/exports/<name>`), plus the root `@ianb/dapple` types, and a smoke step that runs the box `tsc` after the helper figure is in place (`beebox/src/scripts/smoke-external-box.ts`).
