---
title: "Nothing emits the `card-created` event, and three views still listen for it"
workstream: code-accounting-survey
area: beebox
labels: [dead-code]
filed-by: agent
discovered-by: agent
discovered-in: code-accounting-survey, removing unused routes
---

The only code that emitted `card-created` was two create routes that nothing
called, removed 2026-12-23. The app bar (`AppNav/nav.tsx`), the questions list
(`QuestionsList.tsx`) and the dashboard (`DashboardPage.tsx`) still subscribe to
it. They also subscribe to `file-change`, which a new card does send, so nothing
is stale on screen.

To finish: drop the event from `src/core/event-bus/schemas.ts` and from the
three subscriptions, and use another event as the sample in
`test/core/event-bus.test.ts`.
