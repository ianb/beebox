---
title: "A fresh chat's streaming session can be orphaned from the registry while its start record is written"
workstream: agent-work-idle
area: beebox
labels: [chat]
filed-by: agent
discovered-by: agent
discovered-in: worktree-agent-work-idle — cross-model review (codex gpt-6.2-astra) of the idle-stop work hold
resolution: implemented
---

**Closed (implemented, 2026-11-24):** Reproduced by a registry test (lookup by the fresh id before promotion built a second session). Promotion now runs before the start record's first await, and the session adopts its id before it fires onSessionIdAssigned so promotion can find it.

A cross-model reviewer traced this; it is not reproduced yet (UNVERIFIED).

When the backend assigns a session id, `makeOnAssigned`
(`beebox/src/core/chat/session/registry/start-record.ts`) awaits
`recordSessionStart()`, which publishes the most-active id before it finishes
the chat husk. During that await a `most-active-or-fresh` lookup
(`beebox/src/core/chat/session/target.ts`) can call `getOrCreate(id)` and
install a second, quiet session under the same id. Promotion
(`registry/core.ts`, the `promote` path) then finds the id already in
`entries` and drops its reference to the streaming session.

Effects, if it holds: the registry, the work hold (`/healthz/work`), the
sweep, and the live cap all see the quiet session, so a running turn can be
reported idle and its process is no longer tracked.

Suggested direction from the review: promote the session under its assigned
id before the first asynchronous write, carrying its pins.

## Research (incomplete)

Write the regression first: pause the husk write, resolve the most-active
target, and check that it returns the streaming instance.
