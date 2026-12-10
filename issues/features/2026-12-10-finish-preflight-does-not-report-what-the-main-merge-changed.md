---
title: "finish-preflight does not report which merged-in main paths overlap the branch, or check the dapple pin after the merge"
workstream: unattached
area: bin
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261210-030912
---

After `bin/finish-preflight` merges `main` into the branch, the sheet does not list which of main's changed paths the branch also changed. A finish session with a large main delta checks the overlap by hand. One session checked 1242 paths this way.

The sheet also does not run `bin/dapple-pin-check` after the merge. Only `bin/land` runs it (`bin/land:220`). In one finish, Git rename detection applied two of main's `canvas-loop/` edits onto `dapple/` during the merge. `dapple/` then no longer matched `dapple/UPSTREAM`, and the session found this by hand before `bin/land` refused it.

## Proposal

After the merge, the sheet prints:

- the paths changed on both sides since the merge base, grouped by directory;
- the `bin/dapple-pin-check --rev HEAD --base main` result when the merge changed any path under `dapple/`.

Both are reports. The finish agent decides what to do with them.

## Evidence

- canvas-brushes/20261209T171935Z-landed.md
- canvas-brushes/20261209T172357Z-landed.md
- codex-cold-send/20261209T185105Z-landed.md
- card-focus-space/20261117T141140Z-landed.md
- user-changelog/20261116T192152Z-landed.md
