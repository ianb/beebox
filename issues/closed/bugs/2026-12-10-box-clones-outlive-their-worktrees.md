---
title: "Worktree box clones outlive their worktrees"
workstream: bug-burn-down
area: bin
labels: []
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — disk tidy after the dapple split
resolution: implemented
---

**Closed (implemented, 2026-12-26):** A box server that outlived the stop recreated `test1/.beebox` after the clone was trashed. `bin/workstreams sweep` now names each box folder with no worktree and deletes none; the cause itself, a server that outlives its hub by minutes, remains. The original 84 directories were gone, so their cause is inferred from three later ones.

On 2026-12-10, `~/src/box-worktrees/` held 84 box clones whose worktree no
longer existed under `~/src/beebox-worktrees/` (about 1.5 GB together; no
running process used any). They included
finished workstreams (`main-green`, `vocab-sweep`, `test-oracles`) and
agent worktrees (`agent-a4b281b6803c25a1a` and seven others).

The teardown claims it removed them. `~/.cache/beebox/worktree-cleanup.log`
has, for `main-green`:

```
2026-11-15T20:13:53Z pid=37139 SessionEnd done: cleaned branch=worktree-main-green name=main-green (box+worktree trashed, branch deleted)
```

yet `~/src/box-worktrees/main-green/` was still there on 2026-12-10. The
summary line is printed whatever happened to the box: the box step
(`bin/lib/worktree-teardown.sh:459-464`) moves the clone only if
`$WT_BOX_ROOT/$name` exists at that moment and logs `trashed …` only then, so
the per-step lines, not the summary, say whether a clone was trashed.

Two explanations to check: the clone was absent at teardown and recreated
later by something that clones on demand (a router wake or a test run that
re-clones a worktree's box), or the agent worktrees (`agent-*`) are removed by
a path that never runs the satellite teardown.

Fix direction: make the summary report what the box step did, and have
`bin/workstreams sweep` (which already reports orphan exhibits) report or
trash box clones with no matching worktree.
