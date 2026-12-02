---
title: "Vite's port-walk steals the hub's port, killing a worktree on start"
workstream: router-port-retry
area: router
labels: [router, dev-server, lifecycle]
filed-by: agent
discovered-by: Ian
discovered-in: main session — iOS couldn't reach a box; `main` had been down for ~45 minutes
priority: normal
resolution: implemented
---

**Closed (implemented, 2026-12-01):** Resolved on branch worktree-router-port-retry (adc2e914f, d359ebeaf, 73b1552a9, 7aa34a90e): a start that loses a port re-allocates and retries; ports allocate below the ephemeral range. Shared router needs a boxholder restart to pick it up.

A worktree start fails when another process binds one of its freshly probed
ports between the router's probe and the child's bind. The worktree then parks
`failed` and serves 503 until a person runs `bin/workstreams down <name>` or
Retry.

## Incidents

- **2026-08-18** (`main`, ~45 min down). Vite walked off its taken port onto the
  hub's adjacent one; the hub died with `EADDRINUSE`. `--strictPort` (c1c19dbd)
  stopped the walk; the start still failed.
- **2026-10-09** (`agents-md` smoke). Holder: `limactl`, a Lima port forward, on
  49238.
- **2026-11-14** (`main`). Holder: the Ollama app on 127.0.0.1:49171.
- **2026-11-30** (`main`, ~13 h down). Router started a generation at 01:09:34Z
  with frontend=49284 at load1 8.3; Vite failed with `Port 49284 is already in
  use`; `main` parked in `childExit`. Recovered by hand at about 14:30Z.

Every holder was on an OS-assigned (ephemeral-range) port, which is where the
router's own `freePort` probe drew from.

## Fix (branch `worktree-router-port-retry`)

Plan: `beebox/docs/implemented-plans/router-port-retry.md`.

- A child exit whose output names its own port as taken (`Port <p> is already
  in use`, or `EADDRINUSE …:<p>`) re-allocates and restarts inside the same
  start, up to two times; the waiting request gets the result
  (`workstreams-app/src/router/core/port-collision.ts`).
- Child ports come from 20000–32767, below the macOS and Linux ephemeral
  ranges, picked at random, so the two ports are no longer adjacent
  (`workstreams-app/src/router/server/port-alloc.ts`).
- A child that died during the pidfile write was recorded as `waitForHttp` and
  given the load-retry; it is now `childExit`.

Verified on an isolated router (`BBX_STATE_DIR` + `ROUTER_PORT=3297`) with a
helper that binds the frontend port the instant the router logs it: one grab →
re-allocated, original request 200 in 4.5 s; three grabs → parked `childExit`
with the failed page.

**Takes effect only after the shared router restarts** (the boxholder's call).

## What remains

- A port holder that answers HTTP can pass the readiness probe before Vite
  fails its bind. The start publishes `ready`, Vite's exit then tears it down,
  and the next request cold-starts on fresh ports. No park; accepted.
- A stop and a replacement start landing during a superseded start's
  in-flight hub-config write can leave the replacement reading a stale port.
  It then fails readiness and takes the existing load-retry. Accepted as
  near-unreachable; it predates this branch.
- The 2026-11-30 restart was one of a cycle of idle stops undone within
  milliseconds: issues/bugs/2026-11-30-idle-stop-is-undone-by-the-open-tab-it-disconnects.md.
- The 14:31Z Retry on the failed page was refused `owner-session-required`.
  That is by design for a session without the owner's login (most likely the
  recovering agent's `bin/browse`, which uses the browse key). The page now
  names `bin/workstreams down <name>` as the terminal alternative.

## Diagnosis note worth keeping

The 2026-08-18 cause was 30 lines above the crash in
`~/.cache/beebox/logs/main.log`, past unrelated Vite deprecation warnings and
box-resolution errors.
