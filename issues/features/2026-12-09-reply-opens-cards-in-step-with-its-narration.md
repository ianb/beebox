---
title: "A chat reply opens cards in a given state at points in its narration, so an explanation demonstrates as it speaks"
workstream: unattached
area: beebox
needs: [design]
labels: [chat, speech, views]
filed-by: agent
discovered-by: Ian
discovered-in: main-checkout conversation, 2026-12-09
---

The boxholder wants a reply to be an explanation with demonstrations. As the
voice reaches a point, the card beside the chat opens or moves to the state
that shows that point. Then the narration continues, and the next point
changes the view again. The explanation and the demonstration run together.

## What exists

- **`bbx chat open`** ([plan](../../beebox/docs/implemented-plans/agent-open-card.md)).
  The agent opens a card on the person's screen, with `?viewState=<json>` or a
  `#heading`, during its turn. It is a command, so it runs before or between
  the parts of the reply text. It cannot be placed at a point in the text,
  and it does not wait for the voice to get there.
- **"Show me" links** ([issue](2026-11-09-chat-links-that-set-an-open-views-state.md)).
  A `viewState` link to an open card moves the mounted view without a remount.
  The person must click it. That issue's open section, "Auto-fire and speech
  timing", lists candidate markup for a link that fires by itself, among them
  a `<show/>` tag inside `<speech>`.
- **`<speech>`** (`beebox/box-docs/chat-voice.md`). The reply
  is spoken segment by segment. Chat guidance keeps links out of `<speech>`.

## Idea

Markup in the reply marks a point in the text where a card opens or changes
state. When speech plays, the open fires as the voice reaches that point.
Without speech, it fires when the text streams past it, or the person steps
through the points.

## Tensions

- **Timing source.** A point between `<speech>` segments needs only segment
  boundaries. A point inside a segment needs word timing from the speech
  model, or a split of the segment at that point (more requests, seams in the
  audio).
- **Replay.** The person replays the message, or opens it later. Firing again
  replays the demonstration, which is the point for an explanation. On
  history load nothing fires by itself.
- **Control.** The person reaches for the card mid-explanation. A later point
  must not pull the view away from what they are doing. Pausing speech pauses
  the opens.
- **Command or markup.** The plan chose a command so the agent learns the
  result (`shown`, `no-client`). Markup in the reply gives no result to the
  agent. The reply must still read correctly when nothing opens, so each point
  probably also renders as a "show me" link.
- **What the agent can target.** The agent needs to know the states a view
  accepts, the same open question as in the "show me" links issue.
- **Phone.** The card covers the chat on a phone. The narration keeps going
  while the card is in front, which may suit this flow.
