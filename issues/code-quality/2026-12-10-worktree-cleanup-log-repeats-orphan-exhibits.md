---
title: "Worktree cleanup log repeats the same orphan-exhibit lines on every run"
workstream: canvas-brushes
area: bin
labels: []
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — disk tidy after the dapple split
---

`~/.cache/beebox/worktree-cleanup.log` held 114,387 `orphan exhibits (manual
cull only): …` lines on 2026-12-10. Each teardown or sweep lists every
exhibit directory whose worktree is gone, and the list does not change
between runs, so the same few dozen lines repeat thousands of times and bury
the decisions the log exists to record ("Diagnostic for the recurring
'worktrees don't get cleaned up' problem", `bin/lib/worktree-teardown.sh:51`).

Fix direction: log the orphan-exhibit count, or each orphan only when it is
first seen.
