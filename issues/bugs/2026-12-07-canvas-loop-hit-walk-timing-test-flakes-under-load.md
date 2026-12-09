---
title: "canvas-loop hit-walk timing test fails under full-suite load"
workstream: unattached
area: canvas-loop
labels: [flaky-test]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261207-025811
---

`canvas-loop/test/scene/hit/walk.timing.test.ts` asserts that the median of
21 hit walks over a 2,000-node scene is under 1 ms. It is in the default
`canvas-loop` suite, which `finish-verify` runs whenever preflight selects the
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
