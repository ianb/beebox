---
title: "canvas-loop produced docs are assembled by hand, with no drift check against the facts"
workstream: unattached
area: canvas-loop
labels: [docs, tooling]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261207-025811
---

`canvas-loop/facts/PRODUCE.md` has an agent write `start.md` and each
`docs/<name>.md` from the facts files. Most topic text is the facts' `text`
used verbatim, yet sessions write a throwaway script for that step each
time. Only the facts tests check the result, so finish cannot verify drift
between the facts and the produced docs mechanically. `start.md`'s
15,000-character cap also has no tool that reports the remaining budget, so
sessions trimmed index lines by hand over several rounds.

A committed producer for the verbatim part, and a check that the produced
docs match the facts, would make both steps one command.

Evidence (coding-feedback entries):

- `canvas-brushes/20261204T202146Z-implemented.md`
- `canvas-brushes/20261205T221613Z-implemented.md`
- `canvas-brushes/20261206T184023Z-landed.md`
