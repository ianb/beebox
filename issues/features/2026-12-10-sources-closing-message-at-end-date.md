---
title: "A source that reaches its end date stops without saying so"
workstream: web-data-sources
area: beebox
needs: [design]
labels: [data-sources]
filed-by: agent
discovered-by: agent
discovered-in: worktree-web-data-sources, build evals
---

`bbx source create --until <date>` stops the schedule after the date. Nothing
tells the person the watch has ended, or that the thing they were waiting for
never happened.

Two requests asked for this in the person's own words ("stop checking once
July is over"; "if you haven't seen one by Sunday evening, tell me then"). In
the campsite build eval the box agent added a one-time schedule card by hand
that sends a quiet "stopped checking" notice at the end date. The guide now
describes that workaround.

To decide: whether reaching `until` marks the source `finished` and delivers
one closing change that a watch can act on, so the closing message is a
watch like any other.
