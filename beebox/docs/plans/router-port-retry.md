---
title: "Router: retry a start that lost its port, and allocate ports outside the ephemeral range"
status: active
workstream: router-port-retry
issues:
  - ../../../issues/bugs/2026-08-18-vite-port-walk-steals-the-hub-port.md
---
# Router: retry a start that lost its port, and allocate ports outside the ephemeral range

A worktree start fails when another process takes one of its two ports between
the router's probe and the child's bind. The worktree then parks `failed` until a
person intervenes; `main` sat failed for about 13 hours on 2026-11-30. This plan
makes that failure rare and self-healing.

**Issues addressed:** `issues/bugs/2026-08-18-vite-port-walk-steals-the-hub-port.md`.
Searched `issues/` and `private-issues/` for `EADDRINUSE`, `already in use`,
`port`, `idle stop`, `x-vite-ping`: no duplicate. The idle-stop churn found
during this work is filed separately (see NOT in scope).

## Design

No design section: router infrastructure. The only person-visible change is one
line of text on the failed-startup page.

## Smallest fix and budget

Smallest fix: treat a port collision as retryable in `retryDecision`, so the next
request restarts the worktree. It leaves the first request failing and relies on
a second request arriving.

Chosen design, three tracks:

1. In-line port retry inside `startWorktree`: up to two re-allocations, the
   original request waits and succeeds.
2. A router port allocator that picks random ports in 20000–32767, below both
   the macOS (49152) and Linux (32768) ephemeral ranges.
3. Docs, failed-page hint, issue update.

Estimate: source and tests ~350 lines; authored docs ~60; generated 0.
Signature spread: `Generation` gains one member (`retire`), built in one place
(`generation.ts` `spawnFrontend`) and read in `worktree-start.ts` only.
`RouterEffects.getPort` keeps its signature; two real implementers
(`real-effects.ts:390`, `workstreams-app-effects.ts:295`) change their body.

## Stated preferences this plan trades against

- `core/engine.ts` comment: "a broken worktree should *look* broken". A port
  collision says nothing about the worktree, so retrying it does not trade
  against this; the retry is bounded (two) and every attempt is logged.
- Boxholder memory "bias toward strict": collision detection matches the exact
  allocated port number in the child's output, not any `EADDRINUSE`.
- Boxholder memory "stop over-engineering rare failures": no bind-and-pass-the-
  handle socket passing (see Could this be simpler?).

## What already exists

- Parallel allocation: `workstreams-app/src/router/core/worktree-start.ts:64`
  `const [frontendPort, backendPort] = await Promise.all([effects.getPort(), effects.getPort()]);`
- `freePort` binds port 0 (OS ephemeral range) and reserves for 15 s:
  `beebox/src/lib/free-port.ts` `server.listen(0, ...)`. Reused by the beebox hub
  supervisor and browser host; this plan does not change it.
- `--strictPort`: `core/generation.ts` `args: ["dev", "--port", String(frontendPort), "--strictPort"]`.
- Child exit during startup sets `progress.failurePhase = "childExit"` and
  rejects `childDeath` (`generation.ts`, `watch`).
- `retryDecision` retries only `waitForHttp`: `lifecycle.ts:180`
  `if (phase !== "waitForHttp") return { retryAfter: null };`. Reuse unchanged.
- `onChildExit` dispatches by handle identity, not PIDs:
  `worktree-teardown.ts:152` `if (worktrees.get(name) !== handle)`. A killed
  child of an abandoned attempt that exits after the next attempt reached
  `ready` would tear the new generation down. Track 1 must guard this.
- Log stream per `StartPlan`, ended when that generation's children settle
  (`generation.ts`, `Promise.allSettled([vite, fastify]).then(...)`). Reusing
  one plan across attempts would end the stream under the second attempt, so
  each attempt runs `prepareStart` again.
- Observed collision messages (`~/.cache/beebox/logs/main.log`):
  `Error: Port 49284 is already in use` (Vite, line 63873) and
  `Error: listen EADDRINUSE: address already in use 127.0.0.1:53649` (hub, line 74).

## Prior art (external)

- Vite 5.4 client, on WebSocket close, polls the server with an HTTP fetch
  (`waitForSuccessfulPing`, `Accept: text/x-vite-ping`,
  `beebox/src/frontend/node_modules/vite/dist/client/client.mjs:732`). Evaluated
  only; bears on the churn issue, not this plan.
- macOS ephemeral range read from the machine: `sysctl net.inet.ip.portrange.first`
  → 49152, `.last` → 65535. Linux default 32768–60999 (well known; the router
  runs on macOS). Adopted as the range boundary.

## Ontology

- **Startup attempt**: one `prepareStart` + spawn + bring-up inside a single
  `startWorktree` call, on one handle. New noun, internal only. Not a generation
  in the map sense: the handle stays the same across attempts.
- **Retired generation** (`Generation.retire()`): an attempt's children that the
  start abandoned; their exit events are ignored. New member on the existing
  `Generation` (`generation.ts`).
- **Port collision**: a `ChildExitError` whose child's captured output names the
  attempt's own port with `Port <p> is already in use` or `EADDRINUSE` … `:<p>`.

## Tracks / scope

### Track 1 — in-line retry on port collision

- **What:** when bring-up fails with a port collision and the handle is still
  current, retire the attempt and start a new attempt with fresh ports, up to
  `PORT_COLLISION_RETRIES = 2` times. Then fall through to `failStart` as today.
- **Why:** today one collision parks the worktree until a human acts.
- **Direction:** `startWorktree` loops. `isPortCollision(err, plan, generation)`
  is a pure exported function. `Generation.retire()` sets a flag the `watch`
  listener reads first: a retired child's exit logs
  `exit from a retired startup attempt, ignoring` and returns. Abandoning an
  attempt: `retire()`, `killChildren`, `await pidStore.remove(name, expect)`,
  log `[name] port <p> was taken during startup; re-allocating (attempt n/2)` to
  the router log and the worktree log.
  Review round 1 (codex gpt-6.2-sol) added three rules:
  - Classify only after the exiting child's execa promise settles (bounded,
    2 s): Node emits `exit` before stdio drains, so the captured tail can still
    lack the bind error at `exit`.
  - Recheck `worktrees.get(name) === handle` after retirement cleanup and after
    the next `prepareStart`, immediately before spawning; when superseded, end
    the new log stream and throw as `failBeforeSpawn` does for a superseded
    handle. Without it a stop during the awaits lets a stale start spawn a pair
    and overwrite the replacement's pidfile.
  - `failStart` takes phase `childExit` from a `ChildExitError` regardless of
    `progress.failurePhase`. Today a child that exits while `pidStore.write` is
    pending is recorded as `waitForHttp` (`bringUpGeneration` sets that phase
    after the write) and earns the load-retry. Pre-existing; fixed here because
    the retry path makes it reachable on every exhausted collision.
- **Vocabulary lock-ins:** `PORT_COLLISION_RETRIES`, `isPortCollision`,
  `Generation.retire`.
- **Depends on:** the facts under What already exists, each quoted from code I
  read; collision strings from the real log. `killChildren` signature
  `killChildren(state, { vitePid, fastifyPid })` (used at `worktree-start.ts`
  `failStart`).
- **First chunk:** the loop, `retire`, `isPortCollision`, and harness tests
  (collision → retry → ready; non-collision exit → parks; three collisions →
  parks with `childExit`; old child exit after the new attempt is ready is
  ignored; stop during attempt 1 → no retry).

### Track 2 — allocate from 20000–32767

- **What:** a router allocator `freeRouterPort()`: random candidate in range,
  bind-probe on `127.0.0.1` then on the default dual-stack host, skip ports
  handed out in the last 60 s, up to 50 candidates.
- **Why:** every observed holder used an OS-assigned port: a Lima forward, the
  Ollama app, and on 2026-11-30 an unknown process at load 8.3. Processes that
  bind port 0, and outgoing connections, draw from the ephemeral range, which is
  where `freePort` also draws. Outside that range, only fixed-port listeners can
  collide, and the probe sees those. Random choice also ends adjacent
  frontend/backend ports.
- **Direction:** `workstreams-app/src/router/server/port-alloc.ts`; both real
  effects call it.
- **Depends on:** `real-effects.ts:390` `getPort: () => freePort(),` and
  `workstreams-app-effects.ts:295` `getPort: () => freePort(),` (grep for
  `freePort` in `workstreams-app/src`: these two plus their imports).
- **First chunk:** the module and a unit test against real sockets (in range;
  skips a held port; distinct across parallel calls).

### Track 3 — docs, page, issue

`bin/docs/router-operations.md` "Startup failures" section; the stale comment in
`generation.ts` about three parallel probes; failed page gains the UDS retry /
`bin/workstreams down <name>` hint; rewrite the issue to current state.

## Could this be simpler?

Simplest: Track 2 alone. It removes the common cause but a fixed-port listener
or a reservation-window race still parks the worktree, which is the outcome the
boxholder asked to end. Track 1 alone keeps collisions frequent under load; each
costs a full Vite spawn and a few seconds. Bind-and-pass-the-handle (give the
child an open listening fd) would close the window fully but Vite and the hub
each need a custom listen path; rejected as over-building for a failure the two
tracks make rare and harmless. Lazy retry through `retryDecision` was the
smallest fix; it fails the first request, and an iOS client or `curl` script
reads that as an outage.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| Abandoned attempt's child exits after new attempt is `ready` | planned (T1) | `retire()` | clear (log line) |
| Stop arrives during attempt 1 | planned (T1) | identity check before retry → `failStart` superseded path | clear |
| Collision on every attempt | planned (T1) | parks `childExit` as today | clear (failed page) |
| `prepareStart` throws on attempt 2 | existing path | ensureRunning drops the handle; old children already killed | clear (log) |
| No free port in 50 candidates | planned (T2) | throws in `prepareStart` like today's `NoFreePortError` | clear |
| Output tail (8 KB ring) lost the collision line | none | treated as not a collision → parks as today | clear |
| `exit` fires before stdio drains the bind error | planned (T1) | await child settle, 2 s bound | clear |
| Child exits during pending `pidStore.write`; phase overwritten to `waitForHttp` | planned (T1) | phase from `ChildExitError` | was silent; now clear |
| Port holder answers HTTP, so readiness passes before Vite fails its bind | none | accepted: publishes `ready`, Vite's exit tears it down, next request cold-starts on new ports; no park | clear (log) |
| Abandoned attempt's readiness probe keeps polling the old port up to 180 s | none | accepted: same as today's `failStart`; probes only read | silent, harmless |
| Router shuts down while a retired sibling is still draining SIGTERM | none | accepted: execa `cleanup: true`; same window as `failStart` today | silent, rare |
| Stop + replacement land while a superseded start's hub-config write is in flight (diff review round 2) | none | accepted: `assertCurrent` before and after the write; the replacement's hub could read the stale port, fail readiness, and take the existing load-retry; predates this branch for first attempts | clear (log) |
| A port probe outlives its 60 s reservation | none | accepted: a probe takes milliseconds | silent, unreachable in practice |

## Agent-flow / user-flow edge cases

Walk, collision case: request → `ensureRunning` registers handle
(`engine.ts`) → `startWorktree` → `prepareStart` allocates → spawn → Vite exits
with `Port p is already in use` → `watch` sets `childExit` and rejects
`childDeath` → `bringUpGeneration` rejects → `isPortCollision` true, handle
current → retire, kill, remove pidfile → `prepareStart` again → spawn →
`ready` → `publishGeneration` → request proxied. Way out: old fastify dies from
the kill; its exit hits the retired guard; its log stream ends with
`generation ended`.

- Wrong field: n/a, no agent-facing vocabulary.
- Stale ref / two agents / hand-edit / fabricated value: n/a, no cards.
- Validation UX: failed page text only; ADDRESSED in Track 3.
- Partial rollout: takes effect at the next router restart; the running router
  keeps the old code. ADDRESSED in the report.
- Stored state: `retired` flag lives in one generation's closure and dies with
  it; `retryAttempts` is untouched by the in-line retry.

## NOT in scope

- Idle-stop churn: an open tab's Vite client pings over HTTP when the socket
  closes, which wakes the worktree it just stopped (every 5–10 min on
  2026-11-30). Filed as its own issue.
- Retry button auth: `POST /__router/retry` needs an owner session by design
  (`auth.ts` `case "control"`); the 14:31 denial was most likely the
  sibling agent's `bin/browse` (browse key, no owner session). The page hint
  covers it.
- `freePort` in beebox: unchanged; its users are hub children, not the router.

## Open design questions

None.

## Knowledge audits

No new agent-facing concept.

## What will hold this after it ships

Harness tests in `workstreams-app/test/router/` (the existing `core-harness.ts`
fake spawner) for Track 1; real-socket unit test for Track 2; an isolated-router
manual run with the allocated port held by another process before spawn as
evidence, not a kept test.

## Implementation order

1. Track 1 (loop + tests) — the boxholder's minimum outcome. 2. Track 2 (allocator + test). 3. Track 3. Commit
after each.

## Rollout shape

Tests first per track. No data shape change. Live after the boxholder restarts
the shared router.
