---
title: "finish-preflight does not report which merged-in main paths the branch also changed, or check the dapple pin after the merge"
workstream: unattached
area: bin
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261210-030912
---

`bin/finish-preflight` merges `main` into the branch and records the paths the merge brought in (`broughtPaths`, `bin/finish-preflight-merge.ts:282`). The text sheet prints only their count (`bin/finish-preflight.ts:265`). It does not list the paths that both the branch and `main` changed since their merge base. In one finish, main's side of the merge held 1242 paths, and the session checked the overlap by hand.

The sheet also does not run the dapple pin check after the merge. The pre-commit hook runs it for staged `dapple/` changes (`.husky/pre-commit:120`), and `bin/land` runs it before landing (`bin/land:222`). In one finish, Git rename detection applied two of main's `canvas-loop/` edits onto `dapple/` during the merge. `dapple/` then no longer matched `dapple/UPSTREAM`. The session found this before landing, and the branch landed after an upstream push and a re-pin.

## Proposal

After the merge, the sheet prints:

- the paths that both the pre-merge branch tip and the merged `main` revision changed since their merge base, grouped by directory. A same-path match does not catch an edit carried across a rename.
- the result of `node --import tsx bin/dapple-pin-check.ts --rev HEAD --base main` when `broughtPaths` holds a path under `dapple/`.

Both are reports. The finish agent decides what to do with them.

## Evidence

- canvas-brushes/20261209T171935Z-landed.md and canvas-brushes/20261209T172357Z-landed.md (two checkpoints of one finish)
- codex-cold-send/20261209T185105Z-landed.md
- user-changelog/20261116T192152Z-landed.md
