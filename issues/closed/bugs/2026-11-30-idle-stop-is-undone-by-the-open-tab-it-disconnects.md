---
title: "Idle stop is undone within milliseconds by the open tab it disconnects"
workstream: bug-burn-down
area: router
labels: [router, worktrees, lifecycle]
filed-by: agent
discovered-by: agent
discovered-in: router-port-retry — reading main.log for the 2026-11-30 port-collision outage
resolution: implemented
---

**Closed (implemented, 2026-12-26):** The router ignores Vite's ping for 10 seconds after an idle stop, and a hidden tab no longer wakes the worktree. Takes effect when the shared router next restarts.

On 2026-11-30 the router stopped `main` for idleness and started it again in the
same ~30 ms, every 5–10 minutes through the night (`~/.cache/beebox/logs/router.log`):

```
00:10:57.240Z [main] idle for 300017ms, shutting down
00:10:57.294Z [main] starting
00:10:57.296Z [main] frontend=62817 backend=62818 base=/main/
```

The same pattern repeats at 00:05:37, 00:16:15, 00:28:34, 00:38:50, and up to
the 01:09:34 restart whose port allocation collided and parked `main` for 13
hours (issues/closed/bugs/2026-08-18-vite-port-walk-steals-the-hub-port.md). So
the idle stop saves nothing while a tab is open, and each cycle is one more
port allocation and one more cold Vite.

Likely cause, UNVERIFIED against a request log: Vite 5.4's client, on
WebSocket close, polls the server with an HTTP fetch
(`waitForSuccessfulPing`, `Accept: text/x-vite-ping`,
`beebox/src/frontend/node_modules/vite/dist/client/client.mjs:732`). The stop
closes the tab's HMR socket; the ping is an HTTP request, and HTTP requests wake
a worktree. The client then reloads the page.

Possible directions: the router answers `Accept: text/x-vite-ping` for a cold
worktree without waking it (the client keeps pinging once a second until
something else wakes the worktree), or the idle stop counts an open HMR socket
as activity. Related question for the reverse direction:
issues/watch/2026-08-28-ws-upgrade-touches-worktree-activity.md.

First step: log the `Accept` header of the request that wakes a cold worktree
and confirm it is the ping.

## Note 2026-12-26

Still happens: `main` stopped and restarted about every 5 minutes through the
night of 2026-12-26, and the router log holds 3,755 idle stops.

The Vite cause is confirmed. In a test with a private Vite server and a real
browser, the tab sent `Accept: text/x-vite-ping` 8 ms after the server stopped.
When that connection was dropped, the tab did not reload; it asked again each
second and reloaded once the server was back. Any HTTP answer counts as success
to Vite, so the router must drop the connection, not send a 503. A hidden tab
asks once and then waits until it is shown (`waitForSuccessfulPing`).

There is a second cause, so a router change alone will not stop the loop.
`wakeDevBox` (`beebox/src/frontend/src/lib/trpc/client.ts`) sends
`HEAD api/keepalive` before each WebSocket reconnect, in hidden tabs too. The
comment in `useDevWorktreeKeepalive.ts` says hidden tabs send nothing.

A fix has both parts: the router drops a Vite ping for a few seconds after an
idle stop, and `wakeDevBox` does nothing while the page is hidden. Then check
that no other request from a hidden tab wakes the worktree (the debug-log submit
and the recovery probe are candidates), with an isolated router and a short
`ROUTER_IDLE_MS`.

## Note 2026-12-26, second pass

Fixed in both parts. For 10 seconds after an idle stop the router drops Vite's
ping with no answer (`workstreams-app/src/router/server/dispatch.ts`), and a
hidden tab no longer asks for a wake before it reconnects
(`beebox/src/frontend/src/lib/trpc/wake-dev-box.ts`).

Checked with a separate router, a throwaway box, a real browser and a 45 s idle
time. The hidden tab's ping came 0.7 s after the stop and was dropped. Nothing
else from the tab woke the worktree in the next 30 s. When the tab was shown,
the worktree started and the page reloaded.

The shared router uses this after its next restart.
