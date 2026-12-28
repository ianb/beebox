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

**Closed (implemented, 2026-12-27):** Decided by the boxholder, 2026-12-27: yes. The test is listed in beebox/test/careful.txt and runs alone in the full run.

`beebox/test/core/browser/host/start.e2e.test.ts`, "A real browser host starts, serves the
dashboard through the relay, and leaves nothing behind", failed in two runs of
`pnpm test:changed` on 2026-12-26 with about 10,700 checks running and a load average near 20.
Each time it took 32 seconds and reported no failed comparison, so it looks like tap's
30-second limit. It passes when run alone. The code it tests had not changed.

## 2026-12-27: one cause fixed, one left

The first two failures were not tap's limit. The test waited 10 seconds for the
browser's processes to exit after a stop, and they did not. The likely cause: on
a loaded machine the browser host can take over 5 seconds to stop, is then
killed, and left its dashboard and Chrome running. The engine now stops those
too, and the test freezes a host to check it.

A third loaded run (load average near 20) then failed differently: after the
page reader ran, the box browser's page had no title, and the login was missing
from there on. That fits its Chrome having crashed or been restarted under load
before it saved the cookie; the cause was not confirmed. The test passes alone.

**Question for the boxholder.** Should this test run only by itself? The list in
`beebox/test/careful.txt` holds tests that run alone, in the full run, and not
with every change. Moving it there ends the false failures; a real break of the
box browser would then show at night and not at once. Leaving it means a false
failure in some loaded runs. Lean: move it.
