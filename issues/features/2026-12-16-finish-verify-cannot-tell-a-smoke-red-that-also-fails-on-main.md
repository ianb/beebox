---
title: "finish-verify cannot tell a smoke red that also fails on main"
workstream: unattached
area: bin
labels: [smoke]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261216-033134
---

A red `bin/smoke` blocks a landing (`.claude/agents/finish.md`, section 3),
and `bin/finish-verify` gives it no attribution: for typecheck and lint it
reports which named files are unchanged from main (`unchangedFromMain`,
`bin/finish-verify.ts:276`), and a failing test file is rerun alone, but a
smoke red returns only its step lines (`bin/finish-verify.ts:271`). So when
the failing step has nothing to do with the branch, the finish agent stops
and says "probably unrelated" without a way to show it.

This has happened three times since 2026-12-01: a browse-list step red under
load, a browse-list step red on a worktree test1 clone that reproduced with
main's runtime files, and a landmark-switch step red on a figure-only diff.
The last was a smoke bug (the step clicked a same-named button outside the
place menu, fixed in `f738cf24d`) and would have failed on main too.

Tension: a red smoke must keep blocking real regressions, and a baseline
check doubles the smoke time and needs main's build in a box.

Possible direction: on a smoke red, `finish-verify` reruns the failing walk
against main's built runtime (or a cached result for main's current commit)
and reports `also red on main`; the finish agent then reports and files the
red instead of blocking on it. Whether a red that also fails on main may land
is a decision for the developer.

Evidence (coding-feedback entries):

- `dapple-migration/20261215T014840Z-landed.md`
- `dapple-migration/20261215T015703Z-landed.md`
- the retrospective watch list item on smoke prerequisites (2026-12-01 and
  2026-12-07 sightings)
