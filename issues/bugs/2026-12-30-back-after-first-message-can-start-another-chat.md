---
title: "Browser Back after the first message of a new Codex chat can start a different chat"
workstream: unattached
area: beebox
labels: [navigation, chat]
filed-by: agent
discovered-by: agent
discovered-in: worktree-app-cards — outside code review of child cards; found by reading, not reproduced
---

A new Codex chat has no session id until its first message is sent. Its history
entries name `session=new`. A card opened before that message adds an entry.
When the chat gets its id, only the current entry is updated. Browser Back then
returns to an entry that still asks for a new chat.

## Steps to try

1. Open a new Codex chat from a URL with `?session=new`.
2. Open a card, then a link in that card.
3. Send the first message, and wait for the chat to get its session id.
4. Press browser Back.

Expected: the same chat, with the first card in front. Suspected: another new
chat.

## Where

`explicitChatRequest` in
`beebox/src/frontend/src/components/chat/everywhere/conversation-intent.ts`
answers `session=new` with a new chat unless the current selection is the same
pending start. After the id arrives, the selection is a session, so the check
does not match. Any card open adds an entry, so this is not limited to child
cards.
