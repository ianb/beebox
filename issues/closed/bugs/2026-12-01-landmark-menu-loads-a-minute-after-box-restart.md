---
title: "After a box restart, the landmark menu shows \"Loading…\" for about a minute"
workstream: landmark-menu-slow
area: beebox
labels: [performance]
filed-by: agent
discovered-by: Ian
discovered-in: main — the boxholder saw the landmark menu take about a minute on a production box after it came back
resolution: implemented
---

**Closed (implemented, 2026-12-01):** Fixed in 76f374833, 472253081, 7326dd0a3: boxRetryLink retries as soon as the box answers; keepalive probe has a 5 s deadline. Accepted residual: restart-flap fallback.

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
- Local repro (dev router, test1): block box API requests in the browser
  with `bin/browse network route ... --abort`, load `/chat`, open the menu,
  then unblock. Before the fix, with only `chat.placeMenu` blocked, the rows
  appeared 80 s after the unblock. The backoff explains at most 30 s of that;
  the rest was not traced. After the fix, with all box API requests blocked,
  the rows appeared 2 s after the unblock. The two runs blocked different
  requests, so they are not a strict before/after pair. The production
  access log is the main evidence for the cause.

## Fix

`boxRetryLink` and `BoxRecovery` in `transient.ts` replace tRPC's
`retryLink`. A retry wait ends at its scheduled time or when the box answers,
whichever comes first. The box answers when any request gets a response that
is not a gateway's, or when a probe (`HEAD api/keepalive` every 2 s, only
while a retry waits) reaches it.

If the probe succeeds but a request still gets a gateway status, the early
try fails and the request waits out the rest of its step with no second early
release. So each step costs at most one extra try, and the give-up time stays
the schedule's. The probe has a 5 s deadline, so a stalled probe does not stop
the loop.

Accepted residual risk (review round 2): if the box flaps during a restart
and the one early try in a step fails, that request waits out the rest of
the step (up to 30 s), as before the fix.

Related: [2026-09-09-deploy-restart-502-surfaces-as-json-parse-error.md](2026-09-09-deploy-restart-502-surfaces-as-json-parse-error.md)
added the retry schedule;
[2026-10-05-place-menu-blocks-on-codex-repair-scan.md](2026-10-05-place-menu-blocks-on-codex-repair-scan.md)
was an earlier slow-menu cause on the server.
