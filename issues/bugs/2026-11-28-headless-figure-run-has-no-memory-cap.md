---
title: "A headless figure run has no memory cap, so one large run can stall every box on the server"
workstream: unattached
area: figures
labels: [production, resources]
filed-by: agent
discovered-by: human
discovered-in: worktree-canvas-brushes — a figure card on production failed to load its module and a chat message stayed queued (2026-11-28)
---

On production (3.8 GB RAM, 4 GB swap, 3 cores), a box agent rendered a large canvas-loop figure headlessly: 350 frames, a 2.9 MB compiled sketch. The child `bbx figure run-one` grew to 1.4 GB resident. The server went into heavy swap, and the process sat in uninterruptible sleep (`D`) at about 25% CPU for an hour.

While it ran, other work on the server stalled:

- `GET /api/figure/module.js` for the same figure in the browser did not answer within 2 minutes. The browser showed "Failed to fetch dynamically imported module". After the run was killed, the same request took 1.2 s.
- A new chat turn's Claude subprocess did not finish initializing within 60 s (`initialize_timeout`). The chat's cross-process lock was reported `ECOMPROMISED`, and the person's message stayed queued.
- `codex login status` did not exit within 10 s.

## Why it stalled rather than failed

The run does not leak. Measured locally (macOS, Metal) on the same figure, peak RSS is about the same at any frame count: 1.16 GB at 2 frames, 1.28 GB at 20, 1.38 GB at 60. The JS heap is 300–450 MB of it. All GPU textures and buffers allocated in a 20-frame run add up to about 250 MB, and Dawn alone costs about 250 MB (a 480×320 example peaks at 250 MB). A smaller frame count does not help.

The box's unit has `MemoryHigh=2G`, `MemoryMax=2560M` and `MemorySwapMax=512M` (`beebox/deploy/systemd/box-sandbox.conf:42`). The engine (~320 MB), two or three Claude Code chat processes (~270 MB each), a `tsc` type check and the 1.4 GB render together pass 2 GB. Above `MemoryHigh` the kernel throttles the whole cgroup and reclaims into swap. With swap capped, the box never reaches `MemoryMax`, so nothing is killed: every process in the box, the engine included, sits in reclaim indefinitely. The box unit's `MemoryPeak` read 3.05 GB afterwards.

## Two gaps

1. **No memory limit.** `runFigureJob` (`beebox/src/cli/commands/figure/run.ts:227`) spawns the child with a wall-clock `timeout` and `killSignal: "SIGKILL"`, but no heap cap (`--max-old-space-size`) and no cgroup memory limit. A run that needs more memory than the server has free pushes everything into swap rather than failing.
2. **The agent bypassed `bbx figure run`.** This run used a hand-written job file under the box's `_tmp/` and invoked `timeout 1500 node … figure run-one <job>` directly. GNU `timeout` sends SIGTERM with no `-k`, so the deadline passed 32 minutes before the process was killed by hand. `run-one` is documented as internal (`beebox/src/cli/commands/figure/command.ts:3`), but nothing stops an agent from calling it.

## Possible directions

- **Admission and watchdog in `bbx figure run`.** Read the box's own cgroup (`/proc/self/cgroup`, then `memory.current` and `memory.high` under `/sys/fs/cgroup`). Refuse to start when the headroom is below the run's need, and kill the child when the box gets within a margin of `memory.high`. Report it like the timeout: "stopped: this figure needs about 1.3 GB and the box had 0.6 GB free; close other chats or render locally".
- **Make `run-one` refuse a direct call**, for example with a token in the job file that only `runFigureJob` writes.
- **Recover a throttled box (ops, human decision).** `systemd-oomd` with `ManagedOOMMemoryPressure=kill` on the box units would kill a box that stays in reclaim, and socket activation would restart it within about a minute rather than leaving it stalled for an hour.
- **More memory (human decision, costs money).** Six boxes and the hub share 3.8 GB, so one 1.3 GB render does not fit beside ordinary use.
