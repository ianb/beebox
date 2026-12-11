---
title: "A message that Claude Code delivers mid-turn stays \"queued — waiting\" after the agent answers it, and is missing from history on reload"
workstream: unattached
area: beebox
labels: [chat, transcript, claude-code-upgrade]
filed-by: agent
discovered-by: Ian
discovered-in: main-checkout conversation, 2026-12-10
---

The person sends a message while the agent is working. The bubble shows
"queued — waiting". The agent reads the message and answers it in the same
reply, but the bubble keeps the queued state. After a page reload the message
is not in the conversation at all.

## Cause

Claude Code 2.1.3xx delivers a message that arrives during a running turn
inside that turn. The transcript records it only as an attachment line:

```json
{"type": "attachment",
 "attachment": {"type": "queued_command", "prompt": [{"type": "text", "text": "<chat-app …/>\n<typed …>…</typed>"}],
                "source_uuid": "…", "delivery_id": "…", "hostsOwnTurn": true}}
```

No `type: "user"` line carries the text. `parseSessionEntry` in
`beebox/src/cli/lib/session-entry.ts` returns null for every line that is not
`user` or `assistant`, so history has no echo. `reconcilePending` in
`beebox/src/frontend/src/machines/chatMachine/chat-shared.ts` keeps the
pending bubble until a server `user` entry contains its text, so it never
retires.

The server comment in `beebox/src/webapp/routes/chat/user-message-sender.ts`
says the queue drains on the next "done" as its own turn. The transcript shows
the message reached the running turn as a `queued_command`, so that
assumption no longer holds in every case.

## Fix direction

- History reads a `queued_command` attachment as a user entry at its position,
  with the prompt text. Then the echo reconciles the bubble and a reload shows
  the message.
- Check why the drain reached a busy turn: a "done" for something other than
  the end of the turn, or the CLI folding a new streamed input into the turn.
- A test with a recorded transcript line of this shape.

Older transcripts (2.1.322 onward) on the developer's machine contain the same
attachment lines, so the bug is not new with the latest upgrade.
