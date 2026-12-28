---
title: "finish-verify cannot tell a smoke red that also fails on main"
workstream: unattached
area: bin
labels: [smoke]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261216-033134
---

A red `bin/smoke` blocks a landing (`.claude/agents/finish.md`, section 3).
For typecheck and lint, `bin/finish-verify` names the files in the output
that have no difference from main (`unchangedFromMain`, defined at
`bin/finish-verify.ts:165`, called at `:278`), and a failing test file is
rerun alone. A smoke red prints its step lines and log path
(`bin/finish-verify.ts:271`), and nothing compares the failing step with
main. When the failing step looks unrelated to the branch, the finish agent
can only say so.

Sightings, each a feedback entry:

- `chat-persona/20261127T133125Z-landed.md`: a smoke red reproduced with
  main's `beebox/src`, found by a hand replay.
- `mute-speech/20261201T063747Z-landed.md`: browse-list steps red under high
  machine load, then a pass.
- `dapple-migration/20261215T014840Z-landed.md`: the landmark-switch step
  red twice on a figure-only diff; the session judged it likely unrelated but
  could not compare against main. The cause was a smoke lookup that clicked a
  same-named button outside the place menu (fixed in `f738cf24d`), so main
  would likely have failed the same way under the same page state (inferred,
  not run).

Tension: a red smoke must keep blocking real regressions, and a comparison
run costs another smoke walk, plus building main's runtime when no result for
main's commit is cached.

Possible direction: on a smoke red, `finish-verify` runs the walk against
main and reports `also red on main` only when the same step fails the same
way under comparable conditions. A main walk that stops at an earlier step
says nothing about the branch's step. The report is diagnostic: the landing
stays blocked, and whether a red that also fails on main may land is a
decision for the developer.

## 2026-12-28 re-encounter

`research-pi-roam/20261226T122223Z-landed.md`: at load averages of 200 to 300
the chat page step took 90 s against a usual 7 s and went red; a second run
passed with no code change. This is the second red seen under high load, after
`mute-speech`; the cause is not established. The entry asks for a verdict that names a slowdown from load
apart from a red.
