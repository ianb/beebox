---
title: "Three webapp route test files pass every subtest, then never exit and time out"
workstream: bug-burn-down
area: beebox
labels: [tests]
filed-by: agent
discovered-by: agent
discovered-in: worktree-small-fixes-dec18 — change-selected test run, 2026-12-18
resolution: wontfix
---

**Closed (wontfix, 2026-12-26):** Moot: there is no hang. Tap's timeout cut the file off mid-run on a loaded machine; with a longer timeout it passes and exits. `bulk-upload.test.ts` was removed (815131280).

From `beebox/`, `pnpm exec tap test/webapp/routes/capture.voice.test.ts`
runs every subtest to `ok`, then the process stays alive until tap's timeout
(`not ok 1 - timeout!`, `test count(7) != plan(null)`). Something keeps a
handle open after the last test. It fails the same way on `main` at
`337e78904`.

`test/webapp/routes/browser/exec-route.test.ts` and
`test/webapp/routes/bulk-upload.test.ts` timed out the same way in the same
worktree, both inside `pnpm test:changed` and when run again on their own.
Not checked on `main`. Six other route files that timed out under the full
run passed when run again.

Not investigated: which handle stays open (a server, a timer, a watcher).
`--timeout 120` shortens the wait when reproducing.
