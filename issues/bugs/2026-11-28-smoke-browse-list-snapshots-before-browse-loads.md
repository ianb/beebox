---
title: "Smoke's browse-list step snapshots before the Browse card leaves Loading"
workstream: unattached
area: bin
labels: [smoke, flake]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261128-022101
---

The `browse-list` step in `bin/smoke.ts` opens `/browse` and takes one
snapshot at once. When the Browse card still shows Loading, the step finds no
directory rows and throws `BrowseListEmptyError`. The `card-open` step after
it waits with `wait --fn`; `browse-list` has no wait.

Seen three times in finish runs: it failed twice then passed with no change,
failed on three runs and again with main's `beebox/src` checked out (so it was
not the branch), and failed twice after a cold-start restart while
`--no-restart` passed. One session spent four smoke runs proving the red was
environmental.

Possible remedy: wait until the Browse region holds a directory row (or a
known empty state) before the snapshot, under the step's scaled deadline.

Evidence: `print-viewport/20261127T055013Z-landed.md`,
`chat-persona/20261127T133125Z-landed.md`, and the 2026-11-25 retrospective
watch list.
