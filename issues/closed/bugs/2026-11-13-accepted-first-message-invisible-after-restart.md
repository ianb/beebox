---
title: "A new chat's accepted first message is invisible after a box restart before the transcript is written"
workstream: bug-burn-down
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: worktree-direct-chat-load — cross-model review of the direct chat load change
resolution: implemented
---

**Closed (implemented, 2026-12-27):** Implemented, 2026-12-27: the new chat shows the lost message as not delivered, with Resend (uploaded files included) and Discard. Step 3 above was wrong: a first message was never marked undelivered. Not covered: a Codex chat's first message, which has no chat id yet.

The box accepts a new chat's first message, and then restarts before the agent writes a transcript. The message is then on no page the person can reach.

## Sequence

1. A coined Claude chat sends its first message. `POST /api/chat/send` records it on the event bus and answers 200. The client retires the reservation receipt (`use-bound-emission/hook.tsx`, `reservation-after-send.ts`).
2. The box restarts (deploy) before the agent writes the transcript. The reservation is in memory and is lost. The durable claim only deduplicates; it does not re-deliver (`webapp/routes/chat/send-dedup.ts`).
3. On reload, `chat.bootstrap` for that id answers `unavailable` / `missing-local-transcript`. Its `pending` field still carries the accepted message (`readAcceptedMessages`, `core/chat/session/accepted-messages.ts`), later marked undelivered.
4. The page resolves to a new chat (`resolve-conversation.ts`, since direct-chat-load). Before that change it showed "This conversation has no saved transcript in this box." Neither version renders `pending`, so the message is not shown.

## Decision needed

Where an accepted-but-undelivered message for a session that no longer exists should appear: in the replacement chat (as a saved message like `FailedConversationSends`), on the dead session's page, or nowhere (rare enough to accept).

**Question for the boxholder, 2026-12-26.** Checked: nothing has changed since
this was filed. A new chat opens and the lost message is not shown.

The case: you write the first message of a new chat, the box says it has it, and
the box restarts in the seconds before the agent starts. When the page reloads
you get an empty new chat. Should the box show you the message it lost?

- **Yes:** the new chat shows your message as "not delivered", with buttons to
  send it again or remove it, as other undelivered messages do. Cost: a small to
  medium change to how a chat opens, plus tests. The box keeps these messages for
  24 hours at most, so it works only within that time.
- **No:** you see an empty chat and write the message again. Cost: nothing, but a
  long first message is lost with no sign that it was.

Lean: yes. It is rare, but it loses the person's words after the box accepted
them.

**Decided by the boxholder, 2026-12-27: yes.** The new chat shows the lost
message as "not delivered", with buttons to send it again or remove it. Not built
yet.

**Codex chats, 2026-12-27.** A new Codex chat's lost first message now shows as not
delivered too, after the page is reloaded, also when a lost Claude chat is replaced by
a Codex one. It needs the same browser tab: the tab keeps the message's id. Pi chats
are not covered.
Accepted: the notice is lost if the person sends something else first and reloads, or if
another chat finished and was deleted since. After a refused Resend, pressing both Retry
and Resend sends the words twice.
