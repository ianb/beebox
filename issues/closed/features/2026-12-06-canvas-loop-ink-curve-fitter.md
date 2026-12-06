---
title: "canvas-loop: fit dense traced points to clean ink curves"
workstream: canvas-brushes
area: canvas-loop
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — anime figure drawn from a 3D model
resolution: implemented
---

**Closed (implemented, 2026-12-06):** fitCurve in canvas-loop /geometry (src/core/fit-curve.ts), used by cli partmap; plan canvas-loop-reference-pipeline

A sketch that gets its points from data draws every small bump in them. Examples are a contour traced from a render or a mask, marching-squares output, or a sampled function. `v.curve` draws a smooth curve through every point, so the bumps stay. An illustrator draws the same contour as a few long curves that change direction only at real corners.

In the anime-figure experiment ([notes](../../../research/canvas-loop-anime-figure/README.md)), a fitter fixed this. It was the largest single gain in line quality. It splits a contour at real corners, measured as the turn over a reach in pixels. It then fits each stretch with as few cubic curves as stay within a tolerance (Schneider, "An Algorithm for Automatically Fitting Digitized Curves", Graphics Gems 1990). The code is 94 lines and has no dependencies. It is at `~/src/workstream-exhibits/canvas-brushes/anime-figure-test/code/anime3d/fit.ts`: `inkRuns(points, closed, tol, reach, minAngle)` returns a list of cubic runs.

Proposal: add it to `/geometry` as a function that returns path commands, or the cubic runs, for `v.path` or a brushed `v.curve`.

Why it is not obvious:
- Few sketches start from dense points. Most authors place points by hand.
- The parameters (tolerance, reach, corner angle) need guidance. In the experiment, a silhouette used 4 px, 16 px and 1.6 rad, and inner edges used 3.5 px, 16 px and 1.15 rad. A looser tolerance for long runs made calves too straight and was reverted.
- A fitted closed contour with exactly one corner needs its run to wrap back to that corner. The first version returned an empty run.
