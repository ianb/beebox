---
title: "The background task line above the composer shows raw shell commands"
workstream: unattached
area: beebox
needs: [design]
labels: [chat, status, user-facing-language]
filed-by: agent
discovered-by: Ian
discovered-in: worktree-main — the developer's screenshot of 2026-12-30
---

While a background task runs, the line above the composer reads, for example:

> Running cd /var/lib/beebox/…/box; tail -25 /tmp/cl… · Bash — 3m 36s

The developer: "Those commands are pretty opaque for a user." The line does
not say what the task is for. The command is cut off, and "Bash" is a tool
name. Find out what this line must show.

## Mechanism

- `beebox/src/frontend/src/components/chat/everywhere/InteractiveChat/BackgroundTasks.tsx`
  shows `task.description`, `task.lastToolName` and the elapsed time as they
  arrive.
- `adaptTaskMessage` in `beebox/src/core/chat/session/messages.ts` copies
  `description` from the SDK's `task_started` and `task_progress` messages.
- `applyTaskEvent` in `background-tasks.ts` (same directory as the component)
  lets each progress event replace the description. A task that starts with a
  readable label can thus change to the text of its latest step.
- No beebox code writes "Running …", so that text probably comes from the
  SDK's progress message for a subagent. This is not verified.

## What exists already

- The chat's activity rows do not have this problem.
  `beebox/src/frontend/src/components/chat/ChatMessages/activity-wording.ts`
  uses the `description` of a command, or "Took a step" when there is none,
  and never shows the command. The background task line does not use this code.
- The SDK option `agentProgressSummaries` makes a model write a one-line
  progress summary for a subagent. It arrives as `summary` on `task_progress`.
  beebox does not set the option. The adapter copies `summary`, but the line
  does not show it.

## Tensions

- The launch description says what the task is for, but it does not change, so
  the line can look stuck. The latest step shows movement, but it is in the
  agent's vocabulary.
- Progress summaries are readable and they change. They cost model calls, and
  the SDK can delay one by up to 5 minutes.
- A backgrounded shell command has no summary. Its readable label is only the
  `description` that the agent wrote.
- The raw command is useful for debugging. It can stay available when the
  person opens the line, as the activity rows do with their raw input.
- With more than one task, each task has its own line above the composer.

## Related

- [The chat activity row says "ran 2 commands"](../closed/bugs/2026-10-08-chat-activity-row-speaks-in-commands-and-files.md)
  (closed) fixed the same problem in the transcript. The developer decided
  there to keep the agent's own step descriptions.
- [Chat needs a "done, still working" state](2026-09-11-done-but-still-working-state.md)
  covers the state of the session that this line is part of.

## Research (incomplete)

- [ ] Record the `task_started` and `task_progress` messages of a background
      subagent and of a backgrounded shell command. Confirm which one produces
      "Running …" and what the launch description was.
- [ ] Try `agentProgressSummaries` and measure the cost and the delay.
- [ ] Check what a Codex background task shows on this line.
- [ ] In the screenshot, the tool name and the time are pale on a pale line.
      Measure their contrast.
