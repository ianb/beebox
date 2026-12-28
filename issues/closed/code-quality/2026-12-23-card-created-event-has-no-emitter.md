---
title: "Nothing emits the `card-created` event, and three views still listen for it"
workstream: bug-burn-down
area: beebox
labels: [dead-code]
filed-by: agent
discovered-by: agent
discovered-in: code-accounting-survey, removing unused routes
resolution: implemented
---

**Closed (implemented, 2026-12-28):** Done 2026-12-28. An old stored `card-created` row reads as an `unknown` event, which every consumer ignores; the event version is unchanged.

The only code that emitted `card-created` was two create routes that nothing
called, removed 2026-12-23. The app bar (`AppNav/nav.tsx`), the questions list
(`QuestionsList.tsx`) and the dashboard (`DashboardPage.tsx`) still subscribe to
it. They also subscribe to `file-change`, which a new card does send, so nothing
is stale on screen.

To finish: drop the event from `src/core/event-bus/schemas.ts` and from the
three subscriptions, and use another event as the sample in
`test/core/event-bus.test.ts`.
