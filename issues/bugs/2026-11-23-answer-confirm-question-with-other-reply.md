---
title: "`bbx answer` rejects a reply to a yes/no question that is neither, and names no other route"
workstream: unattached
area: questions
filed-by: agent
discovered-by: agent
discovered-in: worktree-chat-turn-speed — production chat timings (2026-11-22)
---

A person can reply to a yes/no question card with something that is neither, for example that the question does not apply. `bbx answer <question> "<their words>"` then fails with `Error: Confirm questions require a yes/no answer` (`beebox/src/core/commands/answer.ts:148`). The message does not say what to do with the reply.

In one production chat turn the agent read `bbx answer --help`, hit this error, answered `no`, and then edited the card by hand to record what the person said. Three turns in a month of chat looked up `bbx answer --help`.

`bbx dismiss <question>` and `bbx question decide` exist, but neither takes the person's words, and the error does not name them.

Open point: what the card should record when the person's reply to a yes/no question is neither. Options seen: accept free text on a confirm question as a note beside a dismissal; or keep the rule and have the error name `bbx dismiss`. The first keeps the person's words on the card.

## 2026-11-25 note (retrospective)

Flagged as an escaped bug with no prevention. The fix waits on the open point
above. `beebox/test/core/commands/answer.test.ts` already asserts that a
`maybe` reply is rejected; the fix should change that test to assert the chosen
behavior (the reply kept on the card, or an error naming `bbx dismiss`).
