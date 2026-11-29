---
title: "A headless figure run has no memory cap, so one large run can stall every box on the server"
workstream: unattached
area: figures
labels: [production, resources]
filed-by: agent
discovered-by: human
discovered-in: worktree-canvas-brushes — a figure card on production failed to load its module and a chat message stayed queued (2026-11-28)
---

On production (3.8 GB RAM, 4 GB swap, 3 cores), a headless render of a large canvas-loop figure (350 frames) grew to 1.4 GB resident. The box hit its cgroup `MemoryHigh` (2G) with swap capped at 512M, so it never reached `MemoryMax`. Every process in the box sat in reclaim for an hour, and chat turns and figure module requests stalled.

## Shipped

`bbx figure run` now caps the child heap, refuses to start when the box's cgroup headroom is below the run's need, and stops the child when the box nears `memory.high`. `run-one` refuses a call that did not come from `runFigureJob`. See [canvas-loop memory plan](../../beebox/docs/plans/canvas-loop-memory.md) (Outcome section). The guard is best-effort and was tested only against fake cgroup trees, not a live Linux cgroup.

## Open human decisions

- **Hard per-render limit outside the box cgroup** (for example a transient systemd scope with `MemoryMax`), so the limit holds even if the guard misreads the cgroup.
- **`systemd-oomd`** with `ManagedOOMMemoryPressure=kill` on the box units, so a box that stays in reclaim is killed and restarted by socket activation within about a minute.
- **More memory** (costs money). Six boxes and the hub share 3.8 GB; a headless map render still peaks near 1.08 GB.
- **Guarantee when the `figure run` parent is SIGKILLed.** The watchdog lives in the parent; if the parent dies, the child is not stopped by the guard.

## Field report (2026-11-29)

A production box ran several background agents in one box. Each had to coordinate headless renders by hand (`ps aux | grep "figure run"`) so that two renders did not share the memory ceiling. Nothing in `bbx figure run` serializes renders across agents of one box.

The guard also refused or stopped renders that should have fit: even 3-frame runs were refused or stopped. Before one render the guard reported the box at 1.88 to 1.89 of 2.00 GiB, while the processes at that moment summed to roughly 0.6 GB plus a browser of about 650 MB.

## Open question (unverified): the guard may count reclaimable cache

`readBoxMemory` reads `memory.current` (`beebox/src/cli/commands/figure/box-memory.ts:17,115`). In cgroup v2, `memory.current` includes reclaimable page cache. The watchdog also stops the run when `memory.highEvents` rises above its start value (`beebox/src/cli/commands/figure/run-job.ts:165`), and reclaim of cache can raise that count. So the guard may refuse or stop renders on a box that is mostly cache. The code does not read `memory.stat` (for example `inactive_file`) to subtract cache. Check the numbers on a live box before changing the guard: compare `memory.current` with the sum of `anon` and `kernel` in `memory.stat` at a refusal.
