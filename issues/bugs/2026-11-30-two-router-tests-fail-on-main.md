---
title: "Two workstreams-app router tests fail on main"
workstream: unattached
area: router
labels: [router, tests]
filed-by: agent
discovered-by: agent
discovered-in: router-port-retry — `pnpm run test:router` in workstreams-app, 2026-11-30
---

Both fail on `main` at da58ac9d3 as well as on the router-port-retry branch:

- `workstreams-app/test/router/core/backend-entry.test.ts` — "pre-rename
  backend-entry fallbacks must be retired after 2026-11-15". A dated reminder
  that has come due: the pre-rename path fallbacks in
  `workstreams-app/src/router/core/backend-entry.ts` are still there.
- `workstreams-app/test/router/core.test.ts` — "an OS-default TMPDIR reaches
  the worktree's servers as the dev temp root". Fails in a Claude Code session
  whose `TMPDIR` is already `~/.cache/beebox/tmp`, and also with `TMPDIR`
  unset (`env -u TMPDIR`): the children got `undefined`, `undefined`, and the
  macOS `/var/folders/.../T/` where the test expects the dev temp root twice
  and `/tmp`. Not yet traced; may depend on the environment the test runs in.
