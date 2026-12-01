---
title: "After a box restart, the landmark menu shows \"Loading…\" for about a minute"
workstream: landmark-menu-slow
area: beebox
labels: [performance]
filed-by: agent
discovered-by: Ian
discovered-in: main — the boxholder saw the landmark menu take about a minute on a production box after it came back
---

On a production box that has just come back, the landmark ("Switch to") menu
shows "Loading…" for about a minute. Then the rows appear without a reload.

## Research (2026-12-01)

- The server is not the cause. On the production box, a warm open of
  `chat.placeMenu` took about 0.3 s through the full proxy chain.
- On production, the box process restarts on each deploy. The box does not
  stop for idle often. For the boxholder, "the box woke up" is the first use
  after such a restart.
- The production access log shows the client retry pattern after each
  restart: 503s at about 1, 3, 7, 15, and 31 s after the first failure, then
  30 s steps. This is the retry schedule in
  `beebox/src/frontend/src/lib/trpc/transient.ts` (`RETRY_DELAYS_MS`).
- Cause: a query that failed while the box was down (for example the menu's
  idle prefetch, `useIdlePrefetch` in `PlacePill.tsx`) waited out its full
  backoff step, up to 30 s, after the box was serving again. A menu opened on
  that query shared the wait.
- Local repro (dev router, test1): block the box API in the browser
  (`bin/browse network route "**/test1/api/**" --abort`), load `/chat`, open
  the menu, unblock. Before the fix, with only the menu query blocked, the
  rows appeared 80 s after the unblock. After the fix, with all box API
  requests blocked, the rows appeared 2 s after the unblock.

## Fix

`boxRetryLink` and `BoxRecovery` in `transient.ts` replace tRPC's
`retryLink`. A retry wait ends at its scheduled time or when the box answers,
whichever comes first. The box answers when any request gets a response that
is not a gateway's, or when a probe (`HEAD api/keepalive` every 2 s, only
while a retry waits) reaches it. The retry count and the give-up point do not
change.

A known trade-off: when the box answers some requests but one request keeps
failing with a gateway status (for example a 504 for a slow procedure), that
request now uses its 11 retries in quick succession. Each 504 takes the
gateway's timeout, so the rate stays low.

Related: [2026-09-09-deploy-restart-502-surfaces-as-json-parse-error.md](../closed/bugs/2026-09-09-deploy-restart-502-surfaces-as-json-parse-error.md)
added the retry schedule;
[2026-10-05-place-menu-blocks-on-codex-repair-scan.md](../closed/bugs/2026-10-05-place-menu-blocks-on-codex-repair-scan.md)
was an earlier slow-menu cause on the server.
