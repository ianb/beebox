---
title: "Action buttons in any card: a markdown tag that sends a message to the chat"
workstream: card-action-buttons
area: beebox
needs: [design]
labels: [chat, cards, agent-ui]
filed-by: agent
discovered-by: Ian
discovered-in: main session — courseware use, "how does a person say they finished a card"
resolution: implemented
---

**Closed (implemented, 2026-12-07):** Implemented in this branch: {% button %} send, repeat=, message=, action=log with data=. Open follow-up: touchscreen preview of what a button sends (hover title has no touch equivalent).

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

## Decisions (2026-12-06, boxholder)

- **A press sends.** No prefill option. The button is marked up for what it
  is, so a press is that action and nothing else.
- **The message is the person's, visibly from the card.** The transcript marks
  it as sent from the card, with a link back. The agent receives
  `<card-message ref="<card path>">text</card-message>` and treats it largely
  as if the person typed it, with the card as context.
- **Openers are the same mechanism.** A place's chat openers
  (`navigation.openers` on its landmark) send the same marked-up message, with
  the same transcript display.
- **Transparent payload.** A button may send a `message=` longer than its
  label ("Done" → what was done). The person sees what the agent sees: the
  transcript row shows the sent text, and the button shows it on hover.
- **Visible send state.** A waiting indicator in the button while sending, a
  check mark once the box has truly accepted the message.
- **A second press does nothing extra.** Pressed buttons are tracked in client
  memory; no persistence.
- **Once or every press, as an option.** A button sends once by default;
  `repeat=true` sends on each press, for a log item. Place-page openers are
  the repeat case; empty-chat openers send once.
- **Purpose.** Mainly courseware: answer choices, "check my answer", "next",
  "done", even a thumbs-up. It must work in plain Markdown cards; a `.tsx`
  view is too much.
- **Agent knowledge.** The agent learns the tag, when to use it, and how to
  answer a `<card-message>` (box-docs `markdown.md`, the courseware guidance,
  the chat prompt), checked by a knowledge audit.

Plan: [card-action-buttons](../../../beebox/docs/implemented-plans/card-action-buttons.md).

## Questions (as filed; the decisions above settle the first four)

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

Related: [agent opens a card](2026-09-08-agent-show-card-action.md) (the
reverse direction: the agent puts a card in front of the person; the
agent-open-card workstream is building it),
[activity triggers](../../../beebox/box-docs/triggers.md),
[chat input everywhere](../../features/2026-08-30-chat-input-everywhere.md).
