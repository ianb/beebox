---
title: "dapple: a figure that leases the shared GPU device after it was lost never hears the loss"
workstream: bug-burn-down
area: dapple
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — implementing the shader effect (2026-11-22)
resolution: implemented
---

**Closed (implemented, 2026-12-26):** A figure that was still loading when the GPU was lost now hears of the loss, so it no longer stays blank on the dead device. Fixed in ianb/dapple; this repository's copy is at 0c7d0fddac71.

In `dapple/src/browser/scene/shared-gpu.ts`, a figure registers for device-loss notices when it takes its lease. If the shared device was already lost before that registration, the loss notice has already fired, so the new figure keeps a dead device and never retries. Found during review of the shader-effect work; not caused by it. A corner case: it needs a loss and a new figure mounting in the window before the shared device is replaced.

Possible fix: when a lease is taken, check whether the device is already lost (its `lost` promise settled) and, if so, deliver the notice at once or hand out a fresh device.

**2026-12-26.** Still true in the pinned copy, which equals upstream `main` (`9043d74`). Read from the code, not reproduced. A lease taken after the loss notice has run gets a new device (`src/browser/scene/shared-gpu.ts:86`). The gap is narrower: the notice calls the listeners it has and clears the set (lines 65-75), and a figure granted a lease but not yet registered misses it. Likely fix upstream: keep the loss info on the shared entry, and have `onLost` (line 101) queue the new listener with it when it is already set.
