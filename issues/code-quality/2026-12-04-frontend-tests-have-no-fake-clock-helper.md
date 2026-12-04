---
title: "Frontend tests have no fake-clock helper for timer-driven code"
workstream: unattached
area: beebox
labels: [testing]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261204-024949
---

Frontend code that waits on `setTimeout` or `performance.now()` has no shared
fake clock in tests. Two sessions asked for one.

- The tRPC retry link (`beebox/src/frontend/src/lib/trpc/transient.ts`) waits a
  delay per step and measures a step deadline on `performance.now()`. Its tests
  (`transient.box-recovery.test.ts`) run shortened delays instead of the real
  schedule. A query aborted while parked on a timer never settled, which cost a
  test-harness round.
- A dom-harness component test needed a component timer to fire.
  `beebox/docs/testing/check.md` forbids fixed sleeps but gives no pattern, so
  the test polled outside `act` and React warned.

Possible fix: one fake-clock helper under `beebox/src/frontend/test/` that replaces
`setTimeout`, `clearTimeout`, and `performance.now` for the test's duration,
plus a line in `docs/testing/check.md` that names it. A seam that injects the
clock into the module is the alternative; decide which before building.

Evidence (CODING_FEEDBACK entries):

- `landmark-menu-slow/20261201T183159Z-review-adjudicated.md`
- watch list item from 2026-11-04 (dom-harness component timer)
