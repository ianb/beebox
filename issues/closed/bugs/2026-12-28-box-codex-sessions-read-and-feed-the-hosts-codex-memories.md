---
title: "Box sessions on Codex read the host account's Codex memories, and box chats were saved into them"
workstream: bug-burn-down
area: beebox
labels: [security, privacy]
filed-by: agent
discovered-by: agent
discovered-in: worktree-bug-burn-down — checking which host tools a box session on Codex gets
resolution: implemented
---

**Closed (implemented, 2026-12-28):** Fixed 2026-12-28 in `CODEX_FIXED_CONFIG` and `codexCliArgs` (`beebox/src/services/codex-binary.ts`): every Codex process Bee Box starts gets `memories.use_memories=false` and `memories.generate_memories=false`. Checked on 0.180.0 with real one-message runs, one-shot and chat: no memory text in the session, and the thread is stored with memory off. `features.memories=false` alone does only the first. A chat made before the fix has its memory turned off when it is resumed (`thread/memoryMode/set`). Left: an old thread that nobody resumes stays usable for memory, and so does an old agent run resumed through the SDK.

Codex can keep memories: a summary, under `~/.codex/memories`, of what a person
does in all their Codex sessions. When the person turns them on in
`~/.codex/config.toml`, Codex adds the summary to every new session. Bee Box set
nothing for it.

On the development Mac, 29 of 30 box sessions of December 2026 contain text from
that summary. All 557 stored box threads were marked as usable for memory, so a
box chat could also be summarized into the person's own memories, and from there
into another box.

This is the Codex form of
[the Claude connector leak](2026-10-08-box-chat-agent-inherits-host-claude-account-connectors.md).
Production was not checked.
