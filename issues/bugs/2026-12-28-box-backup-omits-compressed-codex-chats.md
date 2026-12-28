---
title: "Box backups leave out Codex chats whose files Codex has compressed"
workstream: unattached
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: worktree-codex-home-isolation — while looking up old Codex threads
---
A box backup copies the Codex thread file for each Codex chat in the box's
history. It finds the file with `findCodexRollout`
(`beebox/src/services/codex-rollout-model.ts`), which accepts only names that end
in `-<thread id>.jsonl`. Codex 0.180.0 compresses older threads to
`-<thread id>.jsonl.zst`, so those chats are not found.

The backup then lists each as skipped with "no rollout file for box session
history" (`beebox/src/core/box-backup/run/inventory.ts`) and succeeds. On one
machine, all 39 Codex chats of one box were compressed, so a backup would hold none.

Likely fix: accept both endings, and prefer `.jsonl` when both exist. The other
caller, `readCodexRolloutModel`, reads the file as text, so it must skip or
decompress a `.zst` file.
