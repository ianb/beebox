---
title: "Is the daily doctor run useful?"
workstream: code-accounting-survey
area: schedules
activate-on: 2027-01-25
category: code-quality
filed-by: agent
discovered-by: agent
discovered-in: worktree-code-accounting-survey
---

`schedules/doctor` runs `pnpm run doctor` once a day from 2026-12-23 and alerts
when a check fails. Root `AGENTS.md` also tells agents to run doctor when the
setup looks broken. The boxholder kept doctor on the condition that it gets used,
and asked for a look at how well this works.

Check after a month:

- `bin/schedules logs doctor` and its alerts: how many failures were real, how
  many were false (a laptop with no network, a deploy that had just finished)?
- Did anyone act on a real one, or did another job report it first?
  `disk-hygiene`, `bin/deploy-status` and the hub's health route overlap with it.
- Do agents run `pnpm run doctor` when something is broken? Search the session
  transcripts for the command.
- Which checks never fail and cost more to keep than they are worth?

Then keep it, drop checks from it, or remove the schedule. If the schedule goes,
ask whether doctor (about 1,150 lines with tests) should go as well.
