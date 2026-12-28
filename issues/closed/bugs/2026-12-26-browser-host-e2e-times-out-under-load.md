---
title: "The real browser host test fails when many tests run at once"
workstream: bug-burn-down
area: beebox
labels: [tests, flake]
filed-by: agent
discovered-by: agent
discovered-in: worktree-bug-burn-down — two runs of the change-selected tests
resolution: implemented
---

**Closed (implemented, 2026-12-27):** Implemented, 2026-12-27. The cause above was wrong: the test did not hit tap's limit. It waited 10 seconds for the browser's processes to exit, and they did not. The likely cause: on a loaded machine the browser host can take over 5 seconds to stop, is then killed, and left its dashboard and Chrome running. The engine now stops those too. The test freezes a host to check it.

`beebox/test/core/browser/host/start.e2e.test.ts`, "A real browser host starts, serves the
dashboard through the relay, and leaves nothing behind", failed in two runs of
`pnpm test:changed` on 2026-12-26 with about 10,700 checks running and a load average near 20.
Each time it took 32 seconds and reported no failed comparison, so it looks like tap's
30-second limit. It passes when run alone. The code it tests had not changed.
