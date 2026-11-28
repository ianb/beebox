---
title: "A distinct sound when a trigger brings the agent into the chat"
workstream: unattached
area: beebox
labels: [chat, triggers, audio]
filed-by: agent
discovered-by: Ian
discovered-in: main session — playing a game with an activity trigger armed
---

An activity trigger can bring the agent into a chat on its own, for example
when a game the person is playing ends. The transcript shows the trigger as a
system row (`beebox/src/frontend/src/components/chat/trigger-notice.ts`,
`user-message/TriggerChip.tsx`). No sound plays for it. A person who is
looking at the card, and not at the transcript, does not know that the agent is
about to respond, or why.

The chat needs a short, distinct earcon when a trigger message arrives. The
earcon tells the person that the agent is answering something the person did,
which is different from a reply to a message they sent.

## Tensions

- **When it plays.** On the trigger row's arrival, or when the agent's reply
  starts. The row arrives first, and the reply can take some seconds.
- **Only live arrivals.** The earcon must not play when a transcript loads,
  replays, or catches up after a reconnect. It plays only for a row that
  arrives while the chat is open.
- **Hidden tab and other devices.** Should the earcon play in a background
  tab, or be part of a notification? With the same chat open on two devices,
  should both play it?
- **Spoken replies.** When the reply is spoken (`<speech>`), the earcon must
  come before the speech and not overlap it.
- **Loudness.** The agent's working tick is already too loud for some people
  ([activity tick is too loud](../bugs/2026-11-13-activity-tick-is-too-loud.md)).
  The new sound should be gentle, and the same volume or mute setting should
  control it.
- **One sound for all triggers, or per trigger.** A trigger module could name
  its own sound, but a fixed set of system sounds is simpler.

## Where it fits

- Earcons: `beebox/src/frontend/src/lib/audio/earcons.ts`. Sound files are in
  the frontend's `public/earcons/`.
- The trigger design: [activity triggers plan](../../beebox/docs/implemented-plans/activity-triggers.md).
