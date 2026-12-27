---
title: "tRPC's WebSocket adapter drops a subscription.stop that arrives before the subscription registers"
workstream: bug-burn-down
area: beebox
labels: [trpc, websocket, subscriptions]
filed-by: agent
discovered-by: agent
discovered-in: "worktree-chat-presence — cross-model implementation review, 2026-11-12"
resolution: implemented
---

**Closed (implemented, 2026-12-26):** @trpc packages upgraded to 11.28.5, which handles a stop that arrives right after its start. A test covers it.

In `@trpc/server` 11.17.0 (`node_modules/@trpc/server/dist/ws-*.mjs`,
`handleRequest`), `subscription.stop` aborts `clientSubscriptions.get(id)`.
A subscription is added to `clientSubscriptions` only after the socket's
context promise and `callProcedure` resolve. A stop that arrives in between
finds nothing and is discarded; the subscription then registers and runs until
the socket closes. The client has already forgotten it, and the app's other
subscriptions keep the socket open.

Every WebSocket subscription is exposed (`events.subscribe`,
`events.turnStream`, `chatPresence.watch`). For most this costs a server-side
iterator. For chat presence it would leave a person shown in a chat they left,
so `frontend/src/components/AppNav/PresenceHeads.tsx` joins only after a
person has been in a chat for one second (`JOIN_AFTER_MS`). That narrows the
window but does not close it: after a reconnect, wsLink resends the start,
and a leave within the context-resolution milliseconds still strands the
watcher (cross-model review round 2).

**2026-12-26:** Fixed upstream. In `@trpc/server` 11.37.2 (published 2026-12-18),
`handleRequest` adds the subscription to `clientSubscriptions` as soon as the
start message arrives, before it waits for the context, and checks for an abort
before and after it calls the procedure. An early stop therefore works. A
small script that sent a start and a stop together left the subscription running
on 11.17.0 (the version in this repo) and ended it on 11.37.2.

Fix: upgrade the `@trpc/*` packages together to 11.37.2 or later. Then add a
test that sends a start and a stop in one tick and checks that no watcher stays,
and decide whether `JOIN_AFTER_MS` should stay for its other effect (a person
who passes through a chat is not shown in it). A local patch is not needed.

## Fixed 2026-12-26

`@trpc/*` is now 11.28.5, which has the upstream fix. It is the last release
before npm marks `@trpc/react-query` as deprecated, so the install stays quiet.
`beebox/test/webapp/server-box-scope.ws-early-stop.test.ts` sends a start and a stop together
and checks that nothing stays running; it fails on 11.17.0. This covers every
WebSocket subscription. `JOIN_AFTER_MS` stays, so that a person who passes
through a chat is not shown in it.
