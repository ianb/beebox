---
title: "Emission fields are copied by hand into storage and resend, and an opener press cannot learn its emission id"
workstream: unattached
area: beebox
labels: [chat, refactor]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261207-025811
---

Adding one field to a sent message (`fromCard`, for card action buttons)
had to reach every place that builds, stores, or rebuilds an emission:
`createTypedEmission` in
`beebox/src/frontend/src/components/chat/conversation/typed-submit.ts:35`
(used by the composer and by opener clicks, which seed the composer), the
pending-sends schema
(`components/chat/conversation/use-bound-emission/pending-sends.ts:50`), and
the undelivered resend
(`components/chat/everywhere/InteractiveChat/undelivered-verbs.ts`). Plan
review found the last two; no doc lists them. The zod schema strips unknown
keys, so a missed place drops a field silently.

The bound dispatcher already returns a `Receipt` with `emissionId`
(`beebox/src/frontend/src/input/targets/receipts.ts:21`), but the
button-facing opener handler reports only `"accepted"` or `"rejected"`
(`components/openers/opener-send.ts:9`), so a card button matched its send by
card and words. An earlier session asked for one typed send-failure outcome
in place of the checks spread over `rejectSend`, the receipt `definitive`
flag, and pool `rejectStart`.

A single list of emission fields that the store, schema, and resend derive
from, and an opener result that carries the receipt, would cover these asks.

Evidence (coding-feedback entries):

- `card-action-buttons/20261207T041343Z-plan-reviewed.md`
- `card-action-buttons/20261207T045734Z-implemented.md`
- `card-action-buttons/20261207T051407Z-review-adjudicated.md`
