---
title: "A procedure card's misspelled agent key is ignored, and a step cut off at its turn limit is marked completed"
workstream: bug-burn-down
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: worktree-web-data-sources, build evals
resolution: implemented
---

**Closed (implemented, 2026-12-26):** An unknown key in a step, precheck, run, validate or agent entry is a validation error, and a Codex run stopped at its limit is reported as cut off.

Two defects in procedure runs, found while running build evals through
`bbx procedure run`.

1. An agent entry in a procedure card accepts `max-turns`. A card that
   writes `maxTurns: 100` passes `bbx validate`, and the run uses the
   default of 20 (`src/core/procedure/engine/run-execute.ts`,
   `agentDef.maxTurns ?? 20`). The schema in `src/schemas/procedure.ts`
   drops a key it does not know. Expected: an unknown key in an agent entry
   is a validation error.
2. When the agent ends with `error_max_turns`, the log prints "Step
   completed" and "Procedure completed", and the run card says
   `outcome: completed`. The agent's work is half done and nothing says so.
   Expected: the step fails, or completes with a visible "cut off at N
   turns" outcome.

Repro for both: a procedure with one agent step whose task needs more than
20 turns, with `maxTurns: 100` beside `prompt`. Run `bbx validate`, then
`bbx procedure run <name>`; line 8 of the output shows `maxTurns=20`, and
the run ends with `error_max_turns` followed by "Procedure completed".

## Status (2026-12-10)

Fixed on `worktree-web-data-sources`: an unknown key in an agent entry is a
validation error with a hint. A cut-off step still completes, by design (the
procedure guides keep partial work and gate on a validate check); the log,
the step line and the run card (`run.cut-off-at-turns`) now say so. Left
open: steps, `run`, precheck and validate objects still drop unknown keys,
and a Codex cut-off is not detected.

## Fixed 2026-12-26

A step and its `precheck`, `run` and `validate` parts now refuse an unknown key, with a
hint. A Codex run stopped at its limit now reports "reached its turn limit", so the log
and the run card say it was cut off, as they do for Claude.
