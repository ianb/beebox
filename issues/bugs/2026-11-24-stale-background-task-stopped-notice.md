---
title: "Chat shows a \"background task stopped\" notice from an earlier process as if it were new"
workstream: unattached
area: beebox
labels: [chat]
filed-by: agent
discovered-by: agent
discovered-in: worktree-agent-work-idle — handoff from a session tracing a lost background build
---

After a box server restart, a chat showed a notice that a background task had
stopped. The task belonged to a process from an earlier restart, but the
notice read as if it had just happened. Reported by the session that traced
the incident; not reproduced yet.

The run-ended record is written per session (`beebox/src/core/chat/session/ended-note.ts`,
`createTaskRecorder`) and read on the next turn. A likely lead: the note is
shown when it is read, with no comparison of its timestamp against the
current run or the last notice shown. UNVERIFIED.

## Research (incomplete)

Reproduce on a test1 clone: start a Claude background task, stop the box
server, restart it twice, open the chat, and see which notice appears and
when.
