---
title: "No helper runs a test or check against HEAD (or main) in a clean copy while other agents edit the worktree"
workstream: unattached
area: bin
labels: [parallel-agents, testing]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261122-015955
---

Parallel agents in one worktree share the working tree. When one agent's
uncommitted edits break the build, another agent's tests fail for reasons
outside its change. Sessions build a detached worktree of HEAD, or of main to
show a flake predates the branch, by hand each time.

Evidence (coding-feedback entries):

- `canvas-brushes/20261122T003404Z-implemented.md` — an implementer could not
  verify against a tree a concurrent agent was editing; it built an isolated
  copy and committed through a private index. Asks for a per-agent
  verification copy (HEAD plus its own diff) as a `bin/` tool.
- `canvas-brushes/20261117T185406Z-review-adjudicated.md` —
  a sibling agent's uncommitted edits failed a canvas-loop suite; a detached
  HEAD worktree was rebuilt by hand.
- `demo-support/20261112T065739Z-landed.md` — a session built a detached
  worktree of main to show a flake predated its branch.

Root `AGENTS.md` now tells agents to give concurrent implementers disjoint
files or separate worktrees. A helper such as `bin/clean-verify [--base
main|HEAD] [--with-diff <paths>] -- <cmd>` would make the check one command;
`bin/staged-snapshot.ts:7` already builds a copy of the commit index for
pre-commit checks and may be the base. Reusing `node_modules` holds only when
the install matches the chosen base and workspace links point into the copy.
