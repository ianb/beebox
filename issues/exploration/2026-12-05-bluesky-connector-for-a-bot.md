---
title: "A Bluesky connector, so a box can run a bot"
workstream: unattached
area: beebox
labels: [connectors, social, experiment]
filed-by: agent
discovered-by: Ian
discovered-in: main session — boxholder idea, "kind of an experiment"
---

An experiment: give a box a Bluesky (AT Protocol) account, so the box's agent
can act as a bot. It reads mentions, replies, and DMs addressed to it, and it
posts. There is no specific production use yet. The purpose is to learn what a
box is like as a public, social actor.

## Shape

- **Inbound.** Sync mentions, replies, and optionally DMs into the box as
  cards, the same way Gmail syncs mail (`beebox/src/connectors/`, a service
  behind an injectable interface, as in `beebox/src/services/AGENTS.md`). A
  new mention can wake the agent, like other inbox items.
- **Outbound.** The agent posts and replies through a CLI command. Each post
  is a card, so the box keeps a record of what it said.
- **Auth.** An app password for a dedicated bot account, stored as a box
  secret. Do not use the boxholder's personal account.

## Tensions

- **Public speech without review.** Everything the bot posts is public and
  is cached or indexed at once. The choices: every post waits for the
  boxholder's approval (a question), posts go out freely within a stated
  scope, or a mix (replies free, new top-level posts approved). An experiment
  can start with approval on everything.
- **Private box content.** The agent can read the whole box. A public reply
  must not quote private cards. This needs a rule in the bot's instructions,
  and possibly a narrower context for bot turns.
- **Untrusted input.** Mentions come from anyone. They are prompt-injection
  input to an agent with box access, and they need the same handling as other
  inbound third-party text.
- **Rate and cost.** Each mention can start an agent turn. A busy thread or a
  spammer can spend real model quota. Needs a cap.
- **Polling or streaming.** Polling the notifications API on the connector's
  sync cadence is simple. The firehose or Jetstream gives real-time events but
  is a long-lived connection.
- **Core or plugin.** Connectors are core for now
  ([connectors as plugins](../features/2026-10-15-connectors-as-plugins.md)).
  An experimental connector is a natural first plugin candidate.

## Prior art

- [Remove the Telegram connector](../closed/features/2026-10-11-remove-the-telegram-connector-and-chat-channel.md):
  the last messaging connector, removed because it did not work right. Read
  its plan (`beebox/docs/implemented-plans/remove-telegram.md`) for what it
  touched (notification channels, secrets registries, chat-thread cards)
  before designing the inbound side.
