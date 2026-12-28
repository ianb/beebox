---
title: "bin/deploy-status cannot wait for a deploy to finish"
workstream: unattached
area: bin
labels: [deploy]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective run-20261225-035154
---

`bin/deploy-status` prints one report and takes only `--json`. To learn how a
deploy ended, agents write their own loops that search its text for
`Lock       HELD`. One workstream's transcripts hold at least four different
loops, with different intervals and limits. One ran past the 180 s after which
a command moves to the background.

Possible direction: `--wait [--timeout <seconds>]` returns when no deploy holds
the lock, prints the outcome, and exits nonzero on a failed deploy or a timeout.
It must also cover the time between a landing and the deploy taking the lock.

Evidence (coding-feedback entries):

- `code-accounting-survey/20261224T051431Z-landed.md` (asks for the flag)
- An earlier run's watch list, 2026-12-22: a finisher read deploy log files by
  hand to learn a deploy result.

## 2026-12-28 re-encounter

Two more workstreams wrote their own wait after a landing. Two entries ask for a
command that blocks until the deploy ends and exits with its result:
`bug-burn-down/20261228T002803Z-landed.md` (a search of the log for success or
error words matched nothing until the run ended) and
`bug-burn-down/20261228T010749Z-landed.md` (a `read -t` loop failed with
`/dev/fd` permission errors and spun until its time limit). The finisher of
`wake-word-frontend` also ran an `until grep` loop on `.last-deploy.log` that
moved to the background after 180 s.

Until this exists, `timeout 170 tail -f <log> | grep -m1 <pattern>` worked.
