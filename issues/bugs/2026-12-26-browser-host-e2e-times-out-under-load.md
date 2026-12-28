---
title: "The real browser host test fails when many tests run at once"
workstream: bug-burn-down
area: beebox
labels: [tests, flake]
filed-by: agent
discovered-by: agent
discovered-in: worktree-bug-burn-down — two runs of the change-selected tests
---

`beebox/test/core/browser/host/start.e2e.test.ts`, "A real browser host starts, serves the
dashboard through the relay, and leaves nothing behind", failed in two runs of
`pnpm test:changed` on 2026-12-26 with about 10,700 checks running and a load average near 20.
Each time it took 32 seconds and reported no failed comparison, so it looks like tap's
30-second limit. It passes when run alone. The code it tests had not changed.
