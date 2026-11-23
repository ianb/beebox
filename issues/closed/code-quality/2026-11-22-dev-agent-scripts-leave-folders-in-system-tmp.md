---
title: "Dev-agent scripts leave folders in the system temp dir, where Spotlight indexes them and nothing removes them"
workstream: opencode-browse-research
area: monorepo
labels: [agents, scratch, disk]
filed-by: agent
discovered-by: Ian
discovered-in: worktree-opencode-browse-research — the developer asked whether Spotlight was indexing this work
resolution: implemented
---

**Closed (implemented, 2026-11-22):** Fixed by plan dev-tmpdir (Fix 2026-11-22 section; a6d0efae0 and follow-ups): one swept dev TMPDIR. Sweep deletes permanently rather than trashing.

## Observed (2026-11-22)

The per-user temp dir (`os.tmpdir()`, `/var/folders/<id>/T` on macOS) held 555
folders named `calib-XXXXXX` and `probe-XXXXXX`: 21,860 `frame-NNNN.png`
files, 553 `transcript.md`, 94 sound files, 19 GB by `du`. All were written on
2026-11-21 between 18:15 and 23:05. They were deleted on request.

Source: agent-written scripts in the canvas-brushes worktree's `scratch/`:
`scratch/perf-impl/calibrate.ts` and `scratch/warn-triage/measure.ts` call
`mkdtempSync(join(tmpdir(), "calib-"))`; `scratch/warn-triage/probe-rasters.ts`
calls `mkdtempSync(join(tmpdir(), "probe-"))`. Each run renders canvas-loop
frames into a new folder and never removes it.

Spotlight indexes the temp dir. The developer excluded `~/src` and the caches
from Spotlight, but `mdfind -onlyin "$TMPDIR"` returned 261,604 items,
including `tsx-501` (tsx's transform cache, 87,163 items, 754 MB) and
`node-compile-cache` (33,266 items, 262 MB).

## Why it is not obvious

The dev convention exists: `scratch/README.md` says to use `scratch/` for
"anything you'd otherwise be tempted to put in `/tmp` (don't)", and a removed
worktree's `scratch/` is deleted 14 days later. But an agent writing a script
reaches for `os.tmpdir()` without opening that README, and root `AGENTS.md`
does not state the rule. The box-agent side was fixed in
[one temp-file convention for agents](../docs-and-chores/2026-08-03-one-temp-file-convention-for-agents.md);
its "reinforce `scratch/` for the dev agent" note did not reach root guidance.

Two separate sources:

1. **Ad-hoc scripts and their output** (this leak). Direction: one line in root
   `AGENTS.md` that scripts and their output go under the worktree's `scratch/`,
   not `os.tmpdir()`; a script that must use the temp dir removes its folder in
   `finally`. A sweep of stale `calib-*`-style folders is not proposed: the names
   are the script's own.
2. **Tool caches in the temp dir** (`tsx-501`, `node-compile-cache`). Not a leak,
   but indexed churn on every run. Find who writes the default
   `node-compile-cache` (`bin/browse` uses `~/.cache/beebox/browse/node-compile-cache`)
   and whether tsx's cache location can move. Alternatively the developer adds the
   temp dir to Spotlight's Search Privacy list, which covers both.

## Fix (2026-11-22)

[dev-tmpdir](../../../beebox/docs/implemented-plans/dev-tmpdir.md): development processes get
`TMPDIR` = `~/.cache/beebox/tmp` (launcher, schedules, a SessionStart hook, the
dev router, dev-mode `bbx`), and `schedules/disk-hygiene` deletes entries idle
for 7 days. Production boxes keep their unit-private `/tmp`. The leaked
`calib-*`/`probe-*` folders were deleted by hand on 2026-11-22.
