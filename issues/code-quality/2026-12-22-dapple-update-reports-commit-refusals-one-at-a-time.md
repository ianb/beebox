---
title: "bin/dapple-update finds each commit-check refusal only by trying to commit"
workstream: unattached
area: dapple
labels: [dapple, commit-guards]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective run-20261222-034147
---

`bin/dapple-update <commit>` copies upstream's tree into `dapple/` and commits
it. The monorepo's pre-commit checks run on that commit. A refusal stops the
update with the copy staged. The agent then fixes the cause upstream or in the
blocklist, discards the copy, and runs the update again, which can meet the next
refusal.

On 2026-12-20 one update took four tries. The causes were blocklist false
positives, a British variable name, and an upstream `CLAUDE.md`. An earlier
update had the same problem (`dapple-migration/20261215T010726Z-implemented.md`).

## Wanted

A mode that runs every pre-commit content check on the candidate tree, reports
all refusals together, and leaves the worktree as it was. The hook stops at the
first check that fails, so the mode must run the checks separately.

The header of `bin/dapple-update.ts` now describes the refusal and the recovery
commands. That makes a retry quicker; it does not reduce the number of retries.

## Evidence (coding-feedback entries)

- `dapple-update-dec20/20261220T163818Z-plan-reviewed.md` asks for a dry run.
- `dapple-update-dec20/20261220T165517Z-implemented.md`: a docs generator test
  failed on a new upstream picture, found only in the last test run. The mode
  could name the Bee Box tests to run next.
