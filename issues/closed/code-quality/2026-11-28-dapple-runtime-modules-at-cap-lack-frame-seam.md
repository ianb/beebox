---
title: "dapple runtime modules at the line cap have no seam for frame outputs or per-frame hooks"
workstream: bug-burn-down
area: dapple
labels: [refactor]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261128-022101
resolution: superseded
---

**Closed (superseded, 2026-12-26):** Moved to the dapple repository: https://github.com/ianb/dapple/issues/4

`src/browser/runtime/engine.ts`, `src/scene/recorder/view.ts`,
`src/browser/mount.ts` and `src/headless/tea-runtime/runner.ts` sit within a
few lines of the 300-line `max-lines` cap (counting non-blank, non-comment
lines); the two `scene/surface.ts` files have more room. Two features in one workstream each spent rounds on churn unrelated to
the feature:

- A new frame output (HTML layer, beside controls and cursor) had to touch
  four capped files; the fixes moved unrelated code out (arrow properties,
  `coerceModule`, `roundRect` math), and the layout check then refused the
  small helper files that resulted.
- A performance probe went through three rewrites to fit inline
  instrumentation under the line and complexity caps; one-line wrappers
  allocate closures even when the probe is off.

Asked for: a frame-outputs module that the recorder, both surfaces and the
runtimes share, and a per-frame hook object the runtime calls at loop, fold,
draw and present, so a probe is a plug-in. These are proposals; each would need
checking against the next output or probe.

Evidence: `canvas-brushes/20261128T050752Z-implemented.md`,
`canvas-brushes/20261128T070110Z-implemented.md`,
`canvas-brushes/20261128T072339Z-review-adjudicated.md`.
