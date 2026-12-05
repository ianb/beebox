---
title: "Selected tests pass but test-ledger bookkeeping times out"
workstream: test-select-memory
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: worktree-theme-check-gate — validating composer material changes
resolution: implemented
---

**Closed (implemented, 2026-12-05):** Bookkeeping measured 2026-12-05: changed paths ~95 ms, tree hash ~110 ms, graph ~2 s cold / ~130 ms warm after the graph memory fix. The only step that could pass 60 s was the old multi-gigabyte graph rebuild after the suite; the original log is gone, so that link is inferred. A timeout now names the running step and says the test result stands, and no record is written after the deadline. Remaining: the deadline does not stop the work itself (pre-existing).

`pnpm test:changed` selected 23 frontend files and passed all 189 assertions
in about 32 seconds. Afterward it printed:

```text
test-ledger: not recorded (LedgerTimeoutError: ledger bookkeeping exceeded 60000ms)
```

The test result is available in TAP output but does not reach the test ledger.
Local evidence: `scratch/ambient-theme/tests.log`. This workstream does not
change the selector or ledger. The source graph selection was also slow, but
its relationship to this timeout is unverified.

Inspect the bookkeeping timeout in `bin/test-ledger.ts` and its child process
and lock waits before changing the budget. Preserve the passing assertion
result while making the missing record actionable.
