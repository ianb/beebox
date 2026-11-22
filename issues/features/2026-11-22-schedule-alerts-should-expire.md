---
title: "Schedule alerts pile up: a run report should close when the next run reports"
workstream: unattached
area: bin
labels: [schedules, alerts]
filed-by: agent
discovered-by: Ian
discovered-in: main-checkout session — alert cleanup, 2026-11-22
---

On 2026-11-22 there were 40 open schedule alerts, some from 2026-09-30.
34 of them were moot and were acknowledged by hand. The boxholder's view:
alerts should time out.

What was moot, by kind:

- **Superseded run reports (27).** Alerts without a `--condition` from
  `sdk-update`, `retrospective` and `tour-check`. Each later run of the same
  schedule reported the current state again, so the older reports said
  nothing new. 15 were from `sdk-update` alone.
- **Fixed after the report (3).** A leak-scan fix, a lint fix, and a docs
  ask that later landed on main. The alert stayed open after the fix.
- **A condition that stopped (1).** `box-convergence`
  `prod-connector-activity` was last seen 2026-10-30 but stayed open.

What stayed open was right to stay: conditions still seen on the latest run,
an unfinished ask (the security overview), and the latest report of each
schedule.

## Directions

- An alert without a condition closes when the same schedule raises its
  next alert. The newest report is the state of that schedule.
- A conditioned alert closes when a later run of its schedule finishes
  without raising the condition again. `bin/schedules resolve` already
  exists for a run to do this explicitly. Not every run script calls it.
- An unfinished ask for the boxholder should not depend on the alert staying
  open. The run files an issue, and the alert can close.
