---
title: "Sources: a scheduled watch over a building source runs its command on every run"
workstream: web-data-sources
area: beebox
needs: [design]
labels: [data-sources]
filed-by: agent
discovered-by: agent
discovered-in: worktree-web-data-sources, feedback from the first box that built sources (2026-12-11)
---

A source marked `building` is the state to make mistakes in: failures
notify no one, and a watch over it is a trial. In a trial `bbx notify`
prints and the watch's position is not kept. So every scheduled run passes
the same waiting changes to the command again, and anything the command
does other than notify happens each time: it writes the card again, or
starts the agent again.

The first box that built sources started them the same day for this
reason, and skipped the trial period.

## What exists

`beebox/docs/box/sources.md` ("Watches") says this, and tells the command
to test `BBX_NOTIFY_DRY_RUN=1` and print what it would do.

## The stricter choice, not made

In a trial that nobody asked for (a scheduled run over a `building`
source, no `--dry-run` flag), do not run the command: print the changes it
would have received. `--dry-run` by hand keeps running the command, which
is how the agent tries it.

The cost: a command's side effects are then never exercised by the
schedule before the source is started.
