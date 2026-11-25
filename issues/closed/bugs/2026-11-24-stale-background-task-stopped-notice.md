---
title: "Chat shows a \"background task stopped\" notice from an earlier process as if it were new"
workstream: agent-work-idle
area: beebox
labels: [chat]
filed-by: agent
discovered-by: agent
discovered-in: worktree-agent-work-idle — handoff from a session tracing a lost background build
resolution: implemented
---

**Closed (implemented, 2026-11-24):** Transcript parsing now stamps a delivered task notice with the earliest queue-operation enqueue time for its task id; the pill shows 'stopped at <time>' in the viewer's browser timezone (date too if another day) when it was queued over a minute before delivery. The agent-only note now says the server has restarted since (most recently at X).

After a box server restart, a chat showed a notice that a background task had
stopped. The task belonged to a process from an earlier restart, but the
notice read as if it had just happened.

## Mechanism (verified 2026-11-24)

The notice comes from the Claude CLI, not from beebox's run-ended note. A
scratch session reproduced it with the bundled CLI (0.3.330, Haiku, no box
content):

1. A turn starts `sleep 600` with Bash `run_in_background`.
2. The CLI process is killed (here by `timeout`, in the incident by the box
   server stopping). At teardown it queues a `<task-notification>` with
   `<status>killed</status>` and the summary `Background command "…" was
   stopped`. The transcript records the enqueue as a `queue-operation` entry
   with the teardown time.
3. The next turn, in a new process, delivers the queued notice as a user
   message with the delivery time. The resume also adds a second notice,
   `<status>stopped</status>`, "didn't finish before the previous session
   ended", with a `<note>` that says so.

Beebox reads neither `queue-operation` entries nor the `<note>` (searched
`beebox/src` for `queue-operation`: no hits; `parseTaskNotification` in
`frontend/src/components/chat/message-parsing.ts` reads task id, status,
summary and output file only). The pill shows `killed: Background command "…"
was stopped` at the position of the next turn, with no time. If the chat is
idle across two restarts, the pill appears after the second, and nothing shows
it is about an earlier process.

Beebox's own run-ended note (`core/chat/session/ended-note.ts`) is not the
source: the person never sees it (it rides inside `<chat-app>`, which display
strips), it carries its stamped time, and delivery deletes it.

## Proposed fix (needs a decision: changes what a person sees)

Carry the enqueue time from the matching `queue-operation` entry onto the
notice, and when it is earlier than the turn that delivered it, show it on the
pill ("stopped at 3:12 pm, before the server restarted"). Keep the `<note>`
text in the expanded view. The SDK's live `task_notification` frame also
carries `reason: 'worker_restart'` for the resume notice
(`sdk.d.ts`, `reason?: 'worker_restart'`); `core/chat/session/messages.ts`
drops it.

## Related find

For a crashed run, beebox's note tells the agent "the Bee Box server restarted
since (at X)", where X is the start time of the process that reads it
(`ended-note.ts`). After two restarts that is the later restart. The
`last-seen` time is correct. Only the agent sees it.
