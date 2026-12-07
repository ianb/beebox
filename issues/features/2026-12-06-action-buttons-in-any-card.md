---
title: "Action buttons in any card: a markdown tag that sends a message to the chat"
workstream: unattached
area: beebox
needs: [design]
labels: [chat, cards, agent-ui]
filed-by: agent
discovered-by: Ian
discovered-in: main session — courseware use, "how does a person say they finished a card"
---

A person reading a card often needs to tell the agent something about it: "I
finished this section", "check my answer", "next exercise". Today the only
way to put an action in a card is a custom view (`.tsx`) whose button calls
`reportActivity`, read by an armed trigger (`beebox/box-docs/triggers.md`).
That is far too much for a lesson page or a plain markdown card.

## Direction (2026-12-06, boxholder)

- **Any card.** A markdown tag, in the style of the existing Markdoc tags
  (`{% todo %}`, `{% source %}`), for example
  `{% button message="I finished the stoichiometry section" %}Done with this section{% /button %}`.
  No view and no trigger needed.
- **An action, shown as an action.** It is not a link. It renders as a
  button, so a reader can tell it does something and does not navigate.
- **What it does.** The main action puts a message into the chat. Possibly
  also a `reportActivity`-style entry, so an armed trigger can react to it.
- **Marked as coming from a card.** The message the agent receives is not
  indistinguishable from typed text. Something like
  `<card-message ref="<card path>">text of message</card-message>`. The agent
  is instructed to treat it largely as if the person typed it, with the card
  as context.

## Questions

- **Send or prefill.** Does a press send at once, or put the text in the
  composer for the person to edit and send? Sending is one tap; prefill lets
  the person add to it.
- **Which chat.** The chat the card is open beside; on a card page or browse
  with no chat, a new chat in the card's place, or the place's latest chat.
- **How the transcript shows it.** The person's own message row, marked as
  sent from the card (with a link back), not an ordinary typed message.
- **Repeat presses.** A button pressed twice, or pressed in an old copy of
  the card. Probably allowed; the agent sees both.
- **Other attributes.** A target chat or place; a label distinct from the
  message; parameters filled from the card.
- **Who writes them.** Mostly the agent, when it builds lessons and
  exercises. Its guidance (`beebox/box-docs/markdown.md`) needs the tag and
  when to use it.
- **iOS and other renderers.** The tag renders wherever card markdown does,
  including the iOS app and published pages, where there is no chat (render
  disabled, or hide).

Related: [agent opens a card](../closed/features/2026-09-08-agent-show-card-action.md) (the
reverse direction: the agent puts a card in front of the person; the
agent-open-card workstream is building it),
[activity triggers](../../beebox/box-docs/triggers.md),
[chat input everywhere](2026-08-30-chat-input-everywhere.md).
