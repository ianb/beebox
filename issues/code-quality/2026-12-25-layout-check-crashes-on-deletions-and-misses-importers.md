---
title: "layout-check asks for file moves in rounds instead of naming each final place"
workstream: unattached
area: beebox
labels: [layout-check]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective run-20261225-035154
---

Three faults made file removals and moves take extra rounds.

- **An unstaged deletion crashes it.** `gitListFiles`
  (`beebox/src/dev/layout/scan/package/files.ts:44`) lists `--cached` paths, so
  a source or test file deleted but not staged is still listed. The scan then opens it and
  exits with `ENOENT` and a stack trace. Two workers in one checkout could not
  both run the check.
- **Importers in another package do not count.** Each package root is scanned
  alone, and `moduleImportersOf` (`beebox/src/dev/layout/check/rules/units.ts:44`)
  reads that scan only. `beebox/src/shared/human-bytes.ts` was reported as a
  helper of its one backend importer while frontend files also import it. A
  shared helper was moved on this advice while files in `schedules/` and
  `site/` imported it; other checks found those one at a time.
- **Moves came in rounds.** It reports every current finding, but after several
  deletions each move created the next one, for three rounds. One entry asks it
  to print a file's final destination.

Possible direction: drop listed paths that do not exist on disk; count importers
across every root, plus `bin/`, `schedules/` and `site/`. Until then, the "move
it there" message could say to run `git grep` for the file name over the whole
repository first. Related: [validate a proposed path](../features/2026-11-22-layout-check-validates-a-proposed-path.md).

Evidence (coding-feedback entries):

- `code-accounting-survey/20261224T010745Z-review-adjudicated.md`: the crash and
  the three rounds.
- `code-accounting-survey/20261224T020717Z-review-adjudicated.md`: importers in
  `schedules/` and `site/`.
- `code-accounting-survey/20261224T000049Z-implemented.md`: `human-bytes.ts`.
- An earlier run's watch list, 2026-12-13: a worker's unstaged deletions broke
  the check for others in one worktree.

**2026-12-28:** The first two faults are fixed. A listed file that is not on disk is
skipped. A module that another package, `bin/`, `schedules/` or `site/` imports is no
longer called a helper or told to move. Open: moves that come in rounds.
