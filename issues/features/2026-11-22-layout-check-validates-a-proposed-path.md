---
title: "layout-check cannot say whether a proposed file would pass before the file exists"
workstream: unattached
area: beebox
labels: [layout-check]
filed-by: agent
discovered-in: worktree-retrospective — retrospective 20261122-015955
---

`pnpm layout-check --explain <dir>` prints a directory's unit graph
(`beebox/src/dev/layout/check/cli/main.ts`). It does not validate. A planner
or implementer who wants to know whether a new module, index file, re-export,
or test name is allowed learns it only when the pre-commit hook refuses the
commit. Sessions read the "N entries" line as a failure and add an index file
to reduce it; the hook then refuses the index file.

Evidence (coding-feedback entries):

- `plan-skill-asks/20261119T175731Z-review-adjudicated.md` — asks for a mode
  that validates a proposed path with its imports, without a stub file.
- `canvas-brushes/20261121T220206Z-implemented.md` — an index file, a
  re-export module, and a test named after a module in another directory were
  refused at commit; asks `--explain` to list the rules a proposed file
  would break.

A possible shape: `--check-proposed <path> [--imports <path>…]` runs the
rules on a virtual file and prints each refusal with the rule name.
