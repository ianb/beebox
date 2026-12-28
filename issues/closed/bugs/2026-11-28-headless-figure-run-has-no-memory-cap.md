---
title: "A headless figure run has no memory cap, so one large run can stall every box on the server"
workstream: bug-burn-down
area: figures
labels: [production, resources]
filed-by: agent
discovered-by: human
discovered-in: worktree-canvas-brushes — a figure card on production failed to load its module and a chat message stayed queued (2026-11-28)
resolution: implemented
---

**Closed (implemented, 2026-12-26):** The run watches its memory and stops itself; no stall is recorded since 2026-11-29. The agent took the lean of the question above: no outside limit for now, because it needs a new helper with root rights. Reopen if a render stalls a box again.

On production (3.8 GB RAM, 4 GB swap, 3 cores), a headless render of a large dapple figure (350 frames) grew to 1.4 GB resident. The box hit its cgroup `MemoryHigh` (2G) with swap capped at 512M, so it never reached `MemoryMax`. Every process in the box sat in reclaim for an hour, and chat turns and figure module requests stalled.

## Shipped

`bbx figure run` now caps the child heap, refuses to start when the box's cgroup headroom is below the run's need, and stops the child when the box nears `memory.high`. `run-one` refuses a call that did not come from `runFigureJob`. See [dapple memory plan](../../../beebox/docs/implemented-plans/dapple-memory.md) (Outcome section). The guard is best-effort and was tested only against fake cgroup trees, not a live Linux cgroup.

## Open human decisions

- **Hard per-render limit outside the box cgroup** (for example a transient systemd scope with `MemoryMax`), so the limit holds even if the guard misreads the cgroup.
- **`systemd-oomd`** with `ManagedOOMMemoryPressure=kill` on the box units, so a box that stays in reclaim is killed and restarted by socket activation within about a minute.
- **More memory** (costs money). Six boxes and the hub share 3.8 GB; a headless map render still peaks near 1.08 GB.
- **Guarantee when the `figure run` parent is SIGKILLed.** The watchdog lives in the parent; if the parent dies, the child is not stopped by the guard.

## Field report (2026-11-29)

A production box ran several background agents in one box. Each had to coordinate headless renders by hand (`ps aux | grep "figure run"`) so that two renders did not share the memory ceiling. Nothing in `bbx figure run` serializes renders across agents of one box.

The guard also refused or stopped renders that should have fit: even 3-frame runs were refused or stopped. Before one render the guard reported the box at 1.88 to 1.89 of 2.00 GiB, while the processes at that moment summed to roughly 0.6 GB plus a browser of about 650 MB.

## Fixed (2026-11-29): the guard counted reclaimable cache

Confirmed on production (read-only): one box's `memory.current` was 1.39 GB, of which `anon` was 0.48 GB, `inactive_file` 0.27 GB and `slab_reclaimable` 0.41 GB. The shared boxes slice was at 2.56 of 3.00 GB, with 0.91 GB of the same reclaimable cache, so the slice's 0.45 GB of apparent headroom refused every render. The box's `memory.events.local` `high` count was 1.5 million, so any rise stopped a running render.

The guard now subtracts `inactive_file` and `slab_reclaimable` from `memory.current`, and stops a render on memory stall (`memory.pressure` `full avg10` of 10% or more in the box's own cgroup) instead of on the `high` event count (`beebox/src/cli/commands/figure/box-memory.ts`, `run-job.ts`).

## Note 2026-12-26

The four decisions above are still open. The deploy sets no `systemd-oomd` rule and no separate limit for a render. Nothing makes two renders in one box take turns.

**Question for the boxholder (2026-12-26):** `bbx figure run` draws a figure without a browser, and it now watches its own memory and stops itself. Is that enough, or should the server also enforce a limit from outside?

- Enough: no work now. If the watch fails, for example because its parent process was killed, one box can again be slow until someone stops the render. This issue closes, and reopens if that happens.
- Enforce a limit: the server kills a render that grows too large, whatever state the box is in. A box user cannot start such a limited process, so this needs a small helper with root rights. That is about a day of work and one more thing that runs as root.

Lean: enough. No stall is recorded here since the watch was fixed on 2026-11-29.
