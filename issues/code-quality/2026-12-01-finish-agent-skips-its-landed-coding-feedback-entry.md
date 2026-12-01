---
title: "The finish agent sometimes lands a branch without writing its landed CODING_FEEDBACK entry"
workstream: unattached
area: bin
labels: [finish, dev-tooling]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261201-022325
---

`.claude/agents/finish.md` tells the finish agent to run
`bin/coding-feedback add --checkpoint landed` before every return. Three times
a finish agent returned without it, and the calling session wrote the entry
afterward or noted that it was missing. The landed entry is the only record of
finish-time friction that the retrospective reads.

Asked for: write the landed entry from the decision sheet and the land result
by script, or have `bin/land` or the finish skill refuse to report success until
the entry exists. The rule is already in the agent file, so more wording there
is unlikely to help.

Evidence: `jev-triage-trial/20261030T012000Z-landed.md`,
`activity-triggers/20261114T225535Z-landed.md`,
`live-text-default/20261128T223124Z-landed.md`.
