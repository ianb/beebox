---
title: "The Chrome that agent-browser uses on the development Mac is nine versions old"
workstream: unattached
area: beebox
labels: [browse, dev-tooling]
filed-by: agent
discovered-by: agent
discovered-in: worktree-bug-burn-down — while moving `browse/` to agent-browser 0.41.2
---

`~/.agent-browser/browsers/` on the development Mac holds one Chrome for
Testing, 150.0.7871.24. On 2026-12-26 the stable release was 159.0.8154.112.
agent-browser 0.41.2 said that the newer release fixes 1042 CVEs.

Pages from outside this repository do open in this Chrome: agents use
`bin/browse` on public sites, and a box on this Mac opens sites in its browser.

## Nothing shows its age now

agent-browser 0.41.2 prints a warning at each browser start.
`bin/browse` turns that warning off (`AGENT_BROWSER_NO_VERSION_CHECK=1`),
because a session must not change the browser that every other session uses.
Nothing replaces the warning. `pnpm run doctor` does not check this Chrome, and
no scheduled job does.

The production server is not affected. Its deploy installs its own Chrome
again when that is more than 7 days old
([provisioning](../../beebox/docs/server/provisioning.md)).

## What `agent-browser install` changes

It downloads the current stable Chrome for Testing into
`~/.agent-browser/browsers/`. The present version takes 346 MB there. The
command was not run. Whether it removes the old version is not known.

That directory is shared by everything on the Mac that uses it:

- `bin/browse` in all worktrees, and the tours and theme checks that use it.
- The browser of each box that runs on this Mac.
- The browser tests `card-shot/run.e2e.test.ts` and `host/start.e2e.test.ts`.
- dapple's `cli perf`, which picks the newest version there. Measurements from
  before and after the change are then from different browsers.

It does not change the Chrome in `/Applications`, or production.

## To do

1. The boxholder chooses a time when no session has a browser open, and runs
   `agent-browser install` with the version that `browse/` pins.
2. Then run the two browser tests, one `bin/browse screenshot` and one tour.
3. Add a check to `pnpm run doctor` that fails when this Chrome is too old, and
   names the command. The `schedules/doctor` job then reports it daily.
   Without this, the browser becomes old again and nothing says so.
