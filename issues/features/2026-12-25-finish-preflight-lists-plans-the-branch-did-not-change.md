---
title: "finish-preflight lists every plan of the workstream, not the plans the branch changed"
workstream: unattached
area: bin
labels: [finish]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective run-20261225-035154
---

`planDocs` (`bin/finish-preflight.ts:155`) returns every
tracked Markdown file in `beebox/docs/plans/` with a `workstream:` line for this
workstream in its first 2,000 characters. It does not compare them with the diff. A workstream that lands several times gets its earlier
plans on each sheet; one sheet listed three plans that `git diff main...HEAD`
did not touch. The finish agent reconciles only plans the branch introduced or
modified, so it must work out that subset by hand.

Possible direction: mark each listed plan as changed or unchanged on the branch,
and list changed plans that do not name the workstream. Dropping the unchanged
ones could hide a plan that the code finished without an edit to its text.

Evidence (coding-feedback entries):

- `code-accounting-survey/20261224T051431Z-landed.md`
- An earlier run's watch list, 2026-12-01: the sheet could show plans the branch
  modified apart from attached plans.
