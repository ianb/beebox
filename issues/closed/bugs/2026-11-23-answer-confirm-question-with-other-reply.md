---
title: "`bbx answer` rejects a reply to a yes/no question that is neither, and names no other route"
workstream: bug-burn-down
area: questions
filed-by: agent
discovered-by: agent
discovered-in: worktree-chat-turn-speed — production chat timings (2026-11-22)
resolution: implemented
---

**Closed (implemented, 2026-12-27):** Implemented, 2026-12-27: a reply that is neither yes nor no dismisses the question and is kept on the card as dismissed-note. Yes and No still work afterwards.

A person can reply to a yes/no question card with something that is neither, for example that the question does not apply. `bbx answer <question> "<their words>"` then fails with `Error: Confirm questions require a yes/no answer` (`beebox/src/core/commands/answer.ts:148`). The message does not say what to do with the reply.

In one production chat turn the agent read `bbx answer --help`, hit this error, answered `no`, and then edited the card by hand to record what the person said. Three turns in a month of chat looked up `bbx answer --help`.

`bbx dismiss <question>` and `bbx question decide` exist, but neither takes the person's words, and the error does not name them.

Open point: what the card should record when the person's reply to a yes/no question is neither. Options seen: accept free text on a confirm question as a note beside a dismissal; or keep the rule and have the error name `bbx dismiss`. The first keeps the person's words on the card.

## 2026-11-25 note (retrospective)

Flagged as an escaped bug with no prevention. The fix waits on the open point
above. `beebox/test/core/commands/answer.test.ts` already asserts that a
`maybe` reply is rejected; the fix should change that test to assert the chosen
behavior (the reply kept on the card, or an error naming `bbx dismiss`).

## Question for the boxholder (2026-12-26)

A yes/no question is a card with Yes and No buttons. Dismissing a question puts it
away without an answer; it can still be answered later. When you reply to a yes/no
question in chat with something that is neither, such as "that doesn't apply any
more", what should the card keep?

- **Your words.** The question is dismissed and your reply is saved on the card as
  a note. You can later see why it was put away. The cost is a new field on question
  cards, a way for the agent to dismiss with a note, and showing the note on the card.
- **Nothing.** The question is dismissed and your reply stays only in the chat. The
  cost is a way for the agent to dismiss, and an error that names it. The card does
  not say why it was dismissed.

Correction to the text above: `bbx dismiss` was removed on 2026-12-23
(`d5911a53e`), so an error cannot point to it now.

Lean: keep your words. Today the agent answers "no" and edits the card by hand,
which records an answer you did not give.

**Decided by the boxholder, 2026-12-27: keep the words, as a general rule.** The
question is dismissed and the reply is saved on the card as a note. Not built yet.
