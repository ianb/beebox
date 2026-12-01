---
title: "The app bar refetches status.navStatus about nine times in a burst, about once a minute"
workstream: unattached
area: beebox
labels: [performance]
filed-by: agent
discovered-by: agent
discovered-in: worktree-landmark-menu-slow — while looking for the cause of the slow landmark menu
---

A production box's client debug log has a runtime-lint `fetch-storm` report
for `status.navStatus` (9 or more starts in 10 s) about once a minute while a
tab is open. The access log shows the same bursts. Fresh tabs show them too.
The storm did not cause the slow landmark menu
([2026-12-01-landmark-menu-loads-a-minute-after-box-restart.md](../closed/bugs/2026-12-01-landmark-menu-loads-a-minute-after-box-restart.md)).

Lead: `AppNav` (`beebox/src/frontend/src/components/AppNav/nav.tsx`) calls
`useLiveRefresh` on `card-created`, `file-change`, and question events. Its
comment says a burst coalesces to one refresh, but the call passes no
`burstMs`, so each matching event invalidates `status.navStatus` once. A
burst of file-change events (source not yet found; something writes several
files about once a minute) then gives one fetch per event.

Not yet checked: which writes make the burst, and whether `burstMs` alone is
the fix or the writes should not emit `file-change` events.
