---
title: "A workstreams-app router test for the temp directory fails on main"
workstream: bug-burn-down
area: router
labels: [router, tests]
filed-by: agent
discovered-by: agent
discovered-in: router-port-retry — `pnpm run test:router` in workstreams-app, 2026-11-30
resolution: implemented
---

**Closed (implemented, 2026-12-26):** The test cleared TMPDIR but not TMP and TEMP, which the code reads next. It now clears and restores all three.

It fails on `main` at da58ac9d3. A second test filed here, the dated reminder
for the pre-rename entry paths, went away with those paths on 2026-12-23.

- `workstreams-app/test/router/core.test.ts` — "an OS-default TMPDIR reaches
  the worktree's servers as the dev temp root". Fails in a Claude Code session
  whose `TMPDIR` is already `~/.cache/beebox/tmp`, and also with `TMPDIR`
  unset (`env -u TMPDIR`): the children got `undefined`, `undefined`, and the
  macOS `/var/folders/.../T/` where the test expects the dev temp root twice
  and `/tmp`. Not yet traced; may depend on the environment the test runs in.
