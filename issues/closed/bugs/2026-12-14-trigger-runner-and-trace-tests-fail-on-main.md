---
title: "test/core/triggers/runner.test.ts and trace.test.ts fail on main"
workstream: small-fixes-dec18
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: worktree-dapple-migration — change-selected test run, 2026-12-14
resolution: implemented
---

**Closed (implemented, 2026-12-18):** Cause: appendTrace judged rotation against the wall clock while the tests date lines 2026-11-14; from 2026-12-14 every append rotated, leaving two lines. Not c7c9062ff. Rotation now uses the line's own time.

`pnpm exec tap test/core/triggers/runner.test.ts test/core/triggers/trace.test.ts`, run from `beebox/` in the main checkout at `2e10038ac`, fails both files. The same failures appear in the dapple-migration worktree, which does not touch trigger code.

In `runner.test.ts`, the test "A disarm during an evaluation drops the result as stale; delivery failure is terminal; a failed activation recovers." expects the outcome list `["stale", "error", "none", "fired", "suppressed", "delivery-failed"]` and gets `["suppressed", "delivery-failed"]`.

Not investigated: whether the tests depend on timing (they ran once alone and once inside a 12-minute change-selected run, and failed both times) or on a recent change. `issues/bugs/2026-12-09-full-suite-red-canvas-brushes-e4b35623.md` records the separate `doc-lifecycle-check` failure, which also still fails on main.

**2026-12-18:** still fails. Both files fail on main at `af26dc323` when run alone.

**2026-12-18 (secrets-add-grant):** `runner.test.ts` fails the same way three times in a row when run alone in this worktree, which does not touch trigger code.
