---
title: "Codex chat sub-agents end with the turn that started them, and nothing says so"
workstream: agent-work-idle
area: beebox
labels: [codex, chat]
filed-by: agent
discovered-by: agent
discovered-in: worktree-agent-work-idle — tracing a lost background build in a Codex chat
resolution: implemented
---

**Closed (implemented, 2026-11-24):** Codex chat runs on a long-lived codex app-server per chat run; sub-agents survive the turn and a settled one wakes the chat (landed on main with this merge).

A Codex chat runs each turn as one `codex exec` process through the Codex SDK
(`beebox/src/services/claude-chat/codex-chat.ts`, `session.run(...)` per
`send`). The process ends when the turn ends. A sub-agent that the turn started
with `spawn_agent` ends with it: its rollout records `turn_aborted` with reason
`interrupted` within milliseconds of the parent's `task_complete`.

The chat prompt tells the agent to "Build in the background" and end its turn
(`beebox/src/core/chat/session/prompts.ts`). Under Codex that guarantees the
build is lost. Nothing tells the person or the next turn: Codex sub-agents do
not reach the live-task set (`run/live-tasks.ts`), so no task strip entry and
no run-ended note appear. The codex backend states the assumption directly:
"Codex reports no background tasks, so there is nothing to outlive `close()`".

The developer chose (2026-11-24) to move Codex chat to a long-lived
`codex app-server` connection, so sub-agents outlive the turn and can feed the
live-task level signal the way Claude's background tasks do. That move needs
its own plan: thread lifecycle across turns, resume, interrupt, usage
accounting, and the registry's eviction of a process that holds sub-agents.

Until it lands, the open tension: should the Codex prompt stop saying "build
in the background", or should a turn that ends with a running sub-agent emit a
notice?
