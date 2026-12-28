---
title: "Modules at the line cap force a refactor or packed lines for a small change"
workstream: unattached
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: "worktree-retrospective — retrospective 20261031-234313"
---

Sessions report that a one-line change pushes a module over the line or function
cap, so they refactor first or compress code. Modules named so far:
`realtimeTranscriptionMachine.ts`, chat `run/core.ts`, `createHubServer`,
`services/claude-chat/core.ts`, and `workstreams-app/src/server/main/documents-service.ts`.

Decide for each module whether it has a natural split.

Evidence:
- `issue-suggestions/20261030T181942Z-plan-reviewed.md`
- `unattached/20261030T044934Z-implemented.md`
- the earlier retrospective watch item `files-at-line-cap`, seen in three prior packets

## 2026-12-28 re-encounter

Five entries in three workstreams name more modules:

- `beebox/src/core/chat/session/run/core.ts` and `registry/core.ts`: each new
  per-run part is squeezed onto existing lines or costs a wrapper module, and
  two branches conflicted on one line. One entry asks for a seam for per-run
  observers (turn record, leftovers, context size); one for a signal that the
  process has exited (`agent-a959e4e68970467c9/20261225T161800Z-review-adjudicated.md`,
  `agent-a03a76b94af6daead/20261225T151106Z-implemented.md`,
  `agent-a03a76b94af6daead/20261225T151106Z-review-adjudicated.md`).
- `beebox/src/core/box/file-watcher.ts`: two watch strategies in one class
  (`bug-burn-down/20261226T201612Z-review-adjudicated.md`).
- The call engine (`bug-burn-down/20261226T124950Z-review-adjudicated.md`).
