---
title: "No shared fake clock for frontend timer tests"
workstream: unattached
area: beebox
labels: [testing]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261204-024949
---

`beebox/docs/testing/check.md` recommends a fixed clock (line 169) and gives
`eventually` and `act` for waits and DOM updates, but it names no helper or
recipe that advances a timer. Some suites define their own clock (for
example `beebox/src/frontend/test/lib/persist-scheduler.test.ts`); there is no
shared one. Two CODING_FEEDBACK entries asked for one.

- The tRPC retry link (`beebox/src/frontend/src/lib/trpc/transient.ts`) waits
  a delay per step, and computes each step's deadline from `performance.now()`
  (line 341). The suite
  `beebox/src/frontend/test/lib/trpc/transient.box-recovery.test.ts` runs on
  real timers with overridden delays: ten minutes where the timer must not
  fire, 300 ms or 10 ms where it must. The session reported that a query
  aborted while parked on a timer never settled, which cost it a test-harness
  round.
- A dom-harness component test needed a component timer to fire. The session
  reported that it polled outside `act` and React warned.

Possible fix: one fake-clock helper under `beebox/src/frontend/test/` that
replaces `setTimeout`, `clearTimeout`, and `performance.now` for the test's
duration, plus a line in `beebox/docs/testing/check.md` that names it. A seam
that injects the clock into the module is the alternative; decide which before
building. Search the frontend tests for an existing helper first.

Evidence (CODING_FEEDBACK entries):

- `landmark-menu-slow/20261201T183159Z-review-adjudicated.md`
- a retrospective watch-list item from 2026-11-04 (dom-harness component timer)
