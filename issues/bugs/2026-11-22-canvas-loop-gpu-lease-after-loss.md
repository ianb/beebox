---
title: "canvas-loop: a figure that leases the shared GPU device after it was lost never hears the loss"
workstream: unattached
area: canvas-loop
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — implementing the shader effect (2026-11-22)
---

In `canvas-loop/src/device/shared-gpu.ts`, a figure registers for device-loss notices when it takes its lease. If the shared device was already lost before that registration, the loss notice has already fired, so the new figure keeps a dead device and never retries. Found during review of the shader-effect work; not caused by it. A corner case: it needs a loss and a new figure mounting in the window before the shared device is replaced.

Possible fix: when a lease is taken, check whether the device is already lost (its `lost` promise settled) and, if so, deliver the notice at once or hand out a fresh device.
