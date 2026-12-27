---
title: "dapple hit-walk timing test fails under full-suite load"
workstream: bug-burn-down
area: dapple
labels: [flaky-test]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261207-025811
resolution: implemented
---

**Closed (implemented, 2026-12-26):** The timing tests now repeat until one run meets the same budget, so a busy machine no longer fails them. Fixed in ianb/dapple; this repository's copy is at 0c7d0fddac71.

`dapple/test/scene/hit/walk.timing.test.ts` asserts that the median of
21 hit walks over a 2,000-node scene is under 1 ms. It is in the default
`dapple` suite, which `finish-verify` runs whenever preflight selects the
package's tests. Under full-suite or router
load the median went just over the limit (1.056 ms in one run) and the test
failed; run alone it passed at about 0.47 ms. Both reports came from branches
that do not touch `src/scene`.

Options: move absolute-time assertions out of the default suite (a timing
suite run on demand), or compare against a baseline measured in the same
process instead of a fixed 1 ms.

Evidence (coding-feedback entries):

- `canvas-brushes/20261206T184023Z-landed.md`
- `canvas-brushes/20261207T044026Z-landed.md`

**2026-12-26.** Unchanged in the pinned copy, which equals upstream `main` (`9043d74`): the assertion is `test/scene/hit/walk.timing.test.ts:55`. Run alone on a shared machine it passed with a median of 0.875 ms, so the margin is small. Line 100 of the same file has a second 1 ms median assertion (0.003 ms in that run, so it has ample room).
