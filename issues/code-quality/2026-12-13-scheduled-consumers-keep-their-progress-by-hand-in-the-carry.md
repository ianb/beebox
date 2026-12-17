---
title: "`bbx source watch` and `bbx source due` each keep their progress in the schedule carry by hand"
workstream: unattached
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261213-032049
labels: [scheduler]
---

A scheduled consumer that reads what another schedule writes needs to record
how far it got. The scheduler keeps that for git: `BBX_SINCE_COMMIT` stays
after a failure (`src/core/schedule/memory.ts`). Nothing equivalent exists for
a log or store. `BBX_SINCE_TIME` is the previous run's time whatever the
outcome.

So each consumer keeps its own progress in `BBX_CARRY_OUT`, with its own rules:

- `src/cli/commands/source/watch.ts` saves a change sequence number; with
  `--each` it moves past each handled line and stops before the first failure.
- `src/cli/commands/source/due.ts` saves the keys of delivered records; the
  keys it writes are pruned to the window so they fit the 4 KB carry.

The scheduler keeps a non-empty carry even when the run fails, and
`src/schemas/scheduled-script/instructions.ts` does not say so. A plan review
first read `BBX_SINCE_TIME` as staying after a failure.

Proposal from the sessions, not a decision: a scheduler-owned per-consumer
position, so a new consumer does not write this handling a third time.

Evidence: web-data-sources/20261210T194615Z-plan-reviewed.md,
web-data-sources/20261210T222924Z-implemented.md (CODING_FEEDBACK entries).

## Update 2026-12-17 (web-data-sources, source-runs-and-readers)

Partly addressed. `watch` and `due` now share one progress module
(`src/core/sources/progress.ts`, `src/cli/commands/source/progress.ts`), and
the scheduled-script instructions now say a carry is kept when a run fails.
The proposal, a scheduler-owned position for any consumer, is not built. A
third consumer would still write its own handling.
