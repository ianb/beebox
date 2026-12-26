---
title: "dapple produced docs are assembled by hand, with no automated prose fidelity check"
workstream: bug-burn-down
area: dapple
labels: [docs, tooling]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261207-025811
resolution: superseded
---

**Closed (superseded, 2026-12-26):** Moved to the dapple repository: https://github.com/ianb/dapple/issues/7

`dapple/facts/PRODUCE.md` has an agent write `start.md` and each
`docs/<name>.md` from the facts files. Most topic text is the facts' `text`
used verbatim, yet sessions write a throwaway script for that step each
time. `dapple/test/docs/facts.test.ts` checks that published
identifiers appear in the produced docs and fails when `start.md` passes its
cap, but a prose change that keeps every identifier passes, and a passing run
does not report how much of the 15,000-character budget is left, so sessions
trimmed index lines by hand over several rounds.

A committed producer for the verbatim part, with a check that verbatim facts
appear unchanged and a remaining-budget line, would make both steps one
command.

Evidence (coding-feedback entries):

- `canvas-brushes/20261204T202146Z-implemented.md`
- `canvas-brushes/20261205T221613Z-implemented.md`
- `canvas-brushes/20261206T184023Z-landed.md`
