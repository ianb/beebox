---
title: "layout-check cannot say whether a proposed file would pass before the file exists"
workstream: unattached
area: beebox
labels: [layout-check]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261122-015955
---

`pnpm layout-check` validates files already on disk, and `pnpm lint:changed`
can run it before a commit. `--explain <dir>` prints a directory's existing unit
graph and returns before validation (`beebox/src/dev/layout/check/cli/main.ts:103`);
its "N entries" line is informational. Nothing validates a proposed file and
its imports before the file exists, so a planner cannot tell whether a new
module, index file, re-export, or test name will pass without writing a stub.
One session read "N entries" as a failure and added an `index.ts` re-export
module to reduce it; the hook refused that file. The closed
`code-quality/2026-10-25-layout-check-unit-directory-finding-found-late.md`
covered finding an existing violation late, not a proposed one.

Evidence (coding-feedback entries):

- `plan-skill-asks/20261119T175731Z-review-adjudicated.md` — asks for a mode
  that validates a proposed path with its imports, without a stub file.
- `canvas-brushes/20261121T220206Z-implemented.md` — one `index.ts` re-export
  module and a test named after a module in another directory were refused at
  commit; asks `--explain` to list the rules a proposed file would break.

A possible shape: `--check-proposed <path> [--imports <path>…]` runs the
rules on a virtual file and prints each refusal with the rule name.
