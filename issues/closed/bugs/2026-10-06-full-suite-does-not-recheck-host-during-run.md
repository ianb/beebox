---
title: "The full suite does not re-check the host during a run and cannot stop as deferred"
workstream: bug-burn-down
area: monorepo
labels: [full-suite, schedules, host-load]
filed-by: agent
discovered-by: agent
discovered-in: worktree-test-suite-health — splitting the mid-run abort out of the swap-gate fix
priority: normal
resolution: wontfix
---

**Closed (wontfix, 2026-12-26):** Five of 621 logged runs were withheld for load, none since 2026-09-15. The cost is unused machine time at night.

`schedules/full-suite/run.ts` checks the host once, in `waitForQuietHost`,
before it creates the checkout. A host that thrashes after the run starts
(another worktree's suite, an agent burst) is only noticed at the end, when
`batchSlowdown` marks the run untrusted and its verdicts are withheld. The run
has by then spent its whole duration on results nobody can use.

The start gate and a machine-wide full-run lock were fixed in
[the swap-exhausted gate issue](2026-09-25-full-suite-starts-with-swap-exhausted.md).
That fix is a one-time check by design; mid-run abort was left out of scope.

## What to decide

- Where the check lives: `runTier` runs `pnpm … tap` through
  `bin/test-ledger.ts`, so a poller in `run.ts` has to signal the tap process
  group (`terminateChild` in `bin/child-signals.ts` already does this for the
  wrapper's own signals) and let the wrapper release its slot and lock.
- Which signals count: the same ones as `hostBlockers` (memory pressure at
  warn or above, pageout rate), with some
  hysteresis so one noisy 5-second sample does not kill a 30-minute run.
- What a stopped run reports: the existing `deferred` condition with the
  partial results discarded (no verdicts, no `markComplete`), so the same
  pinned commit is retried on the next tick.

## Note 2026-12-26

Still open: `schedules/full-suite/run.ts` calls `waitForQuietHost` once, before
the checkout. The suite now runs only between 2:00 and 6:00 local
(`NIGHT_WINDOW`, `078899d0b`), so another load during a run is less likely, and
a stopped run has only that night's remaining ticks to try again. A full run
also holds a machine-wide lock, so a second full suite cannot be the cause.

## Note 2026-12-26, second pass

Not worth a fix. Of 621 logged runs, 5 had their results withheld because the
host was slow, the last on 2026-09-15, before the start check was corrected.
None since. The cost of such a run is unused machine time at night; no wrong
verdict is reported, and the next night's run tests the same code.
