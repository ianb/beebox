---
title: "Smoke's browse-list step snapshots before the Browse card leaves Loading"
workstream: mirrors-cleanup
area: bin
labels: [smoke, flake]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261128-022101
resolution: implemented
---

**Closed (implemented, 2026-12-05):** 4fb67533f: data-bbx-loading now counts pending lazy chunk loads (page-work.ts); fix is in the marker, not a wait in bin/smoke.

The `browse-list` step in `bin/smoke.ts` opens `/browse` and takes one
snapshot at once. When the Browse card still shows Loading, the step finds no
directory rows and throws `BrowseListEmptyError`. The `card-open` step after
it waits with `wait --fn`; `browse-list` has no wait.

Seen three times in finish runs: it failed twice then passed with no change,
failed on three runs and again with main's `beebox/src` checked out, and failed twice after a cold-start restart while
`--no-restart` passed. One session spent four smoke runs on it.

Possible remedy: wait until the Browse region holds a directory row before
the snapshot, under the step's scaled deadline.

Evidence: `print-viewport/20261127T055013Z-landed.md`,
`chat-persona/20261127T133125Z-landed.md`, and the 2026-11-25 retrospective
watch list.

2026-12-01 (retrospective 20261201-022325): seen again. `bin/smoke` failed twice
at "browse lists the box's real content" while machine load was above 200 and
passed on the third run; the diff touched no browse code
(`mute-speech/20261201T063747Z-landed.md`, as reported). That session asked
`bin/finish-verify` to print the load average beside a red smoke, to help tell
a load-related red from a real one.
