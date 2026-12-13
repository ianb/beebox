---
title: "`bbx source watch` and `bbx source due` each keep a log position in the schedule carry by hand"
workstream: unattached
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261213-032049
labels: [scheduler]
---

A scheduled consumer that reads what another schedule writes needs a position
that moves only when it succeeds. The scheduler gives git that position
(`BBX_SINCE_COMMIT` stays after a failure), but nothing equivalent for a log or
store. `BBX_SINCE_TIME` is the previous run's time on every outcome
(`src/core/schedule/memory.ts`, `src/core/schedule/state.ts`).

So `src/cli/commands/source/watch.ts` keeps a change sequence number in
`BBX_CARRY_OUT`, and `src/cli/commands/source/due.ts` keeps delivered keys
there, each with its own rules for the 4 KB limit and for what a failed run
leaves. A non-empty carry is kept even when the run fails, which is not stated
in `src/schemas/scheduled-script/instructions.ts`.

The plan review and implementation of the web data sources work both asked for
a scheduler-owned per-consumer cursor that advances only on success. The first
draft of that plan also read the since-time as if it stayed after a failure.

Evidence: web-data-sources/20261210T194615Z-plan-reviewed.md,
web-data-sources/20261210T222924Z-implemented.md.
