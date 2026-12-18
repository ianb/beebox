---
title: "The app bar refetches status.navStatus about nine times in a burst, about once a minute"
workstream: small-fixes-dec18
area: beebox
labels: [performance]
filed-by: agent
discovered-by: agent
discovered-in: worktree-landmark-menu-slow — while looking for the cause of the slow landmark menu
resolution: implemented
---

**Closed (implemented, 2026-12-18):** The watcher no longer emits file-change for atomic-write temp files and file-lock side files, and AppNav's refresh waits 500 ms to merge a burst. Shown on the test box (one locked state write sent five events); that this was production's once-a-minute source is not confirmed. A runtime-lint fetch-storm report for status.navStatus after the deploy would reopen it.

A production box's client debug log has a runtime-lint `fetch-storm` report
for `status.navStatus` (9 or more starts in 10 s) about once a minute while a
tab is open. The access log shows the same bursts. Fresh tabs show them too.
The storm did not cause the slow landmark menu
([2026-12-01-landmark-menu-loads-a-minute-after-box-restart.md](2026-12-01-landmark-menu-loads-a-minute-after-box-restart.md)).

Lead: `AppNav` (`beebox/src/frontend/src/components/AppNav/nav.tsx`) calls
`useLiveRefresh` on `card-created`, `file-change`, and question events. Its
comment says a burst coalesces to one refresh, but the call passes no
`burstMs`, so each matching event invalidates `status.navStatus` once. A
burst of file-change events (source not yet found; something writes several
files about once a minute) then gives one fetch per event.

Not yet checked: which writes make the burst, and whether `burstMs` alone is
the fix or the writes should not emit `file-change` events.

**2026-12-18:** source not found; left open. What was checked:

- The box watcher (`beebox/src/core/box/file-watcher.ts`) drops paths with a
  dot segment, so `.beebox/` writes (trigger trace, run-ended notes, scheduler
  log) and `_bookkeeping/schedules/.state/` never emit `file-change`. It also
  coalesces repeat writes per `(event, path)`, so a burst of nine means about
  nine distinct paths, or another cause.
- The scheduler daemon runs one pass per box every 60 s
  (`scheduler/core.ts`, `intervalSeconds ?? 60`), the only minute cadence
  found on the server. One pass on the worktree's test1 clone (all schedules
  disabled) wrote no non-dot file, and a 4-minute watch of that box with an
  app tab open saw one burst (below). So the writer depends on
  something production has and test1 lacks: an enabled schedule, connectors,
  or a live chat.
- No default schedule runs every minute (`default-schedules.ts`; the most
  frequent is `*/15`).
- `useLiveRefresh` also refreshes on every socket reconnect, so a connection
  dropped about once a minute (a proxy idle timeout) is a second candidate.
  That would give one refetch per reconnect per hook, though, not nine.

Next step: on the production box, log `file-change` paths (or watch the
box root for non-dot writes) for a few minutes with a tab open. `burstMs`
on the `AppNav` call matches its comment either way, but a 500 ms window
(the value other callers use) does not collapse nine events spread over
10 s, so the event timing decides the window or whether the writes should
emit at all.

**2026-12-18, later:** the 4-minute watch with a tab open did catch one burst.
A `source-review` procedure run updated
`_bookkeeping/connectors/connector-activity.state.json` (`src/connector-activity/core.ts`),
and within 0.1 s the watch saw five distinct non-dot paths: the file, its
`.lock`, `.lock.guard`, and two `.tmp` files. The watcher's per-path coalescing
does not merge them, so one state update sends about five `file-change`
events, and `AppNav` fetches `navStatus` once per event. Not confirmed as the
production minute source, but it is the same shape: several paths at once.
Two small fixes, which can be combined: give `AppNav`'s `useLiveRefresh` a
`burstMs` (the events arrive together, so 500 ms collapses them), or have the
watcher skip lock and temp files from atomic writes.
