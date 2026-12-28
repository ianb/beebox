---
title: "The finish sheet does not know which checks already passed"
workstream: unattached
area: bin
labels: [finish]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective run-20261225-035154
---

`bin/finish-preflight --tested <rev>` reports which checks the later changes
reach (`bin/finish-preflight-delta.ts`). It cannot say whether a check ever
passed at `<rev>`: a check that never ran and one that passed both print
`not reached`. The finish agent relies on what its caller remembers to name, and
runs the rest. On one workstream, four landings ran checks the caller had not
named, among them smoke, the site build and root tests.

`.claude/agents/finish.md` and the finish skill now say that a check needs a
named pass. A record would remove the hand-off.

Possible direction: `bin/finish-verify`, and the commands it wraps, record each
green command with its commit, and the sheet marks those checks as passed. The
record must include uncommitted state, or refuse a dirty tree, so that it never
credits a pass to content that was not tested.

Related: [finish reruns the whole selection after an unrelated merge](../code-quality/2026-10-31-finish-reverifies-whole-selection-after-unrelated-merge.md).

Evidence (coding-feedback entries):

- `code-accounting-survey/20261223T232418Z-landed.md` (asks for the record)
- `code-accounting-survey/20261224T003538Z-landed.md`
- `code-accounting-survey/20261224T024411Z-landed.md`
- `code-accounting-survey/20261224T051431Z-landed.md`

## 2026-12-28 re-encounter

`bug-burn-down/20261228T051749Z-landed.md` asks for a pass recorded by tree
hash: the caller's full run predated its last edits, so an 838 s run was
repeated. `fast-cheap-box/20261226T112620Z-landed.md` reran every check for a
landing of docs and one dev-page data file, because the sheet called the branch
a code change.
