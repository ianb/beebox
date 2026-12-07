---
title: "Memory investigations rebuild a scratch watchdog each time"
workstream: unattached
area: bin
labels: [tooling, memory]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261207-025811
---

Two investigations of memory growth, one in `bin/test-graph.ts` and one in
canvas-loop rendering, each wrote scratch scripts to run a command, kill its
process tree above a memory limit, and report peak RSS. Neither was kept. On
a machine that is already swapping, an unguarded run can take the machine
down; a peer session once had to kill such a run.

`beebox/src/cli/commands/figure/guarded-child.ts:83` already samples memory,
refuses or stops a figure child, and records the peak, but only for figure
runs. A general `bin/` driver (run a command, kill the tree above N MB, print
peak RSS) would lower the risk of the next measurement and save the rebuild.

Evidence (coding-feedback entries):

- `test-select-memory/20261205T205543Z-implemented.md`
- `mirrors-cleanup/20261205T083553Z-implemented.md` (the run a peer killed)
- an earlier canvas-loop entry asked for a committed memory driver (retrospective watch list, 2026-12-01)
