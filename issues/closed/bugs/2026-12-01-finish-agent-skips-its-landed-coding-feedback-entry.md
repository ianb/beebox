---
title: "The finish agent sometimes lands a branch without writing its landed CODING_FEEDBACK entry"
workstream: bug-burn-down
area: bin
labels: [finish, dev-tooling]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261201-022325
resolution: wontfix
---

**Closed (wontfix, 2026-12-26):** The agent took the lean of the question above: git records the merge, and a forced note says little. The retrospective works from the notes that exist.

`.claude/agents/finish.md` tells the finish agent to run
`bin/coding-feedback add --checkpoint landed` before every return. Three sessions
report a finish agent returning without it; the calling session wrote the
entry afterward or noted that it was missing. `landed` is the checkpoint the
retrospective reads for finish-time friction.

Asked for: write the landed entry from the decision sheet and the land result
by script, or have `bin/land` or the finish skill refuse to report success until
the entry exists. The rule is already in the agent file, so more wording there
is unlikely to help.

Evidence: `jev-triage-trial/20261030T012000Z-landed.md`,
`activity-triggers/20261114T225535Z-landed.md`,
`live-text-default/20261128T223124Z-landed.md`.

## Question 2026-12-26

A "landed entry" is a short note the finish agent writes after it merges a
branch, about what was slow or wrong. Only the retrospective reads it. From
2026-12-02 to 2026-12-26, 65 of 125 landings on `main` have no landed entry
within 90 minutes. Scheduled jobs account for 58 of them. The other 7 are normal
workstreams, about one in ten of those landings.

Is a missing note worth enforcing? If yes, the finish step reports a problem
until the note exists: the retrospective sees every landing, and each finish
gets one more way to stop. If no, this issue closes and the retrospective works
from the notes that exist. Cost of yes: a small script change. Lean: no; the
merge itself is recorded in git, and a forced note says little.
