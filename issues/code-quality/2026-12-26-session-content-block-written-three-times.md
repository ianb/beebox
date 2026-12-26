---
title: "The session content block shape is written out in three places"
workstream: mirrors-sweep
area: beebox
labels: [duplication]
filed-by: agent
discovered-by: agent
discovered-in: worktree-mirrors-sweep — scheduled run-20261226-034039
---

One block of a session history entry has the same fields in three files:

- `SessionContentBlock` in `beebox/src/cli/lib/session-content.ts`, which builds the blocks.
- `sessionContentBlockSchema` in `beebox/src/core/event-bus/schemas.ts`, whose comment says it mirrors the first.
- `SessionContentBlock` in `beebox/src/frontend/src/api-chat.ts`, which adds `streamTextOffset` for the live stream.

The three agree today. A field added to the first and not to the schema would
not reach the browser on the `chat-history` event if the schema strips unknown
keys; one missing from the frontend type is unknown to the components that draw it.

A possible fix: put the schema in `beebox/src/shared/`, infer the type from it,
and have the frontend extend that type with `streamTextOffset`. The Mirrors
sweep did not do this because it moves an interface between modules.
