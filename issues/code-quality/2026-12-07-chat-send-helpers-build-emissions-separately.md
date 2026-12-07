---
title: "Chat send helpers each build an emission, and a press cannot learn its emission id"
workstream: unattached
area: beebox
labels: [chat, refactor]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261207-025811
---

Adding one field to a sent message (`fromCard`, for card action buttons)
had to be done in three send helpers with different emission shapes: the
opener send (`beebox/src/frontend/src/components/openers/opener-send.ts`),
the composer, and resend. Plan review then found two more places that store
or rebuild an emission (the pending-sends schema and the undelivered resend);
no doc lists them. The zod emission schema strips unknown keys, so a missed
place drops the field silently.

The same session asked for the dispatcher
(`components/chat/conversation/use-bound-emission`) to return the emission
id with its outcome, so a button could track its own send instead of matching
by card and words. An earlier session asked for one typed send-failure
outcome in place of the checks spread over `rejectSend`, the receipt
definitive flag, and pool `rejectStart`.

One "dispatch an emission with these extras" entry point that returns the id
and outcome would cover all three asks.

Evidence (coding-feedback entries):

- `card-action-buttons/20261207T041343Z-plan-reviewed.md`
- `card-action-buttons/20261207T045734Z-implemented.md`
- `card-action-buttons/20261207T051407Z-review-adjudicated.md`
