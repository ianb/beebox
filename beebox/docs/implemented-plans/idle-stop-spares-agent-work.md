---
title: "Idle stops spare a box's running agent work"
status: implemented
workstream: agent-work-idle
issues: []
---
# Idle stops spare a box's running agent work

The dev router stops a worktree after five minutes without an HTTP request, and
a worktree's lazy hub stops a box child after the same idle time. Neither asks
whether a chat turn or a background task is running in that box, so both can
kill agent work in progress. This plan makes both idle stops ask the box first.

**Issues addressed:** none filed. Searched `issues/` for `idle`, `router` +
`stop`, `work hold`, `background task`; the nearest is
`issues/watch/2026-08-28-ws-upgrade-touches-worktree-activity.md` (a reconnecting
tab may hold a worktree up). This plan does not change upgrade touching; it
keeps open sockets out of the hold on purpose (see Ontology), so it does not
make that watch item worse.

## Design

No design section: this changes when dev processes are stopped. Nothing a
person sees changes except that work no longer vanishes.

### What happened (2026-11-24)

The incident that started this was not caused by the router. The Codex chat
turn spawned a sub-agent and ended at 05:39:28.055. The sub-agent's rollout
ends `turn_aborted` with reason `interrupted` at 05:39:28.068. Codex chat runs
each turn as one `codex exec` process through the SDK
(`src/services/claude-chat/codex-chat.ts:134` `session.run(...)`), and that
process ends with the turn, taking its sub-agents with it. The router stop at
05:45 killed nothing that was still running. The boxholder chose to move Codex
chat to a long-lived `codex app-server` process; that is a separate plan
(NOT in scope).

The router and hub gaps are still real for Claude: a Claude chat run is one
long-lived CLI process whose background tasks outlive the turn
(`src/core/chat/session/run/core.ts:448` `isWorkingInBackground()`), and a
long turn with the tab closed sends no HTTP. Either is killed by the five-minute
idle stop.

## Smallest fix and budget

Smallest fix: raise `ROUTER_IDLE_MS`. It does not fix a background task that
runs longer than the new timeout, and it keeps idle worktrees up longer.

Chosen: one box-side question ("is agent work running here?") answered by a
route on the box server, asked by the hub before a lazy idle stop, and relayed
by a hub route that the router asks before its idle stop.

Estimate: source and tests ~450 lines (box ~70, hub ~80, router ~90, tests
~210); authored docs ~40 (`bin/AGENTS.md` lifecycle note, the router lifecycle
comment, `docs/server/health-checks.md`); generated 0.

Changed signatures: `ChatSessionRegistry.snapshotAll()` gains a `working`
field (2 readers: `idle-exit.ts:95`, `maintenance-quiesce.ts:58`,
`control-procedures.ts:268`; additive, none break). `RouterEffects` gains one
effect (1 real impl `real-effects.ts`, test fakes in
`workstreams-app/test/router/`).

## Stated preferences this plan trades against

- Briefing (handoff, paraphrase): fail toward current behavior when the
  worktree does not answer; cap how long work can hold a worktree; log each
  keep; reuse the registry's `isHeld`.
- Root `AGENTS.md`: "Do not restart or `panic` the shared router from a
  worktree without asking the boxholder." The router change takes effect only
  at the next router restart; the plan tells the boxholder and does not restart.
- Memory "bias toward strict" vs "stop over-engineering rare failures": the cap
  is one constant, not a policy.
- Deviation from the briefing: `isHeld` is not reused as the outside answer.
  It counts `refCount > 0` (`registry/cap.ts:22`), and refCount includes SSE
  listeners (`registry/pins.ts:16` "Increment an entry's SSE-listener
  refcount"). An open tab would then hold a worktree up indefinitely, which is
  the concern of the watch issue above. The work hold uses `isBusy()` and
  `isWorkingInBackground()`. `isHeld` itself gains `isBusy()`: not every send
  pins (`webapp/routes/bulk-upload/lifecycle.ts:51` calls `session.send` with
  no pin), so the registry sweep can stop a streaming unpinned turn today.

## What already exists

- Router idle timer: `workstreams-app/src/router/core/worktree-teardown.ts`
  `touch()` arms `config.idleTimeoutMs`; on fire it logs "idle for …, shutting
  down" and calls `stopWorktree` unconditionally. Rebuild the callback.
- Router idle value: `server/config.ts:91`
  `IDLE_TIMEOUT_MS = Number(process.env.ROUTER_IDLE_MS) || 5 * 60 * 1000`.
- Router→backend credential: none exists that is always present. The browse
  key is opt-in (`server/listener.ts:318` loads it only when the main `.env`
  has it). The router builds each backend's env (`core/worktree-start.ts:80`
  `childEnv`), so it can hand the backend a secret of its own. New: the router
  generates `BBX_WORK_PROBE_KEY` once per router process and adds it to the
  backend spawn's env only (`core/generation.ts` fastify spawn), not Vite's.
  It joins `SERVER_SECRET_NAMES` (`lib/server-secrets.ts:17`), so a direct-mode
  box server seals it away from schema code and agent children. The hub process receives it; hub-spawned box children do not
  (`hub/supervisor/child-env.ts` is an allowlist), and they answer only the
  hub secret.
- Hub diag routes: `hub/server/health-routes.ts` `requireDiagKey`,
  `/healthz`, `/healthz/canary`. Add `/healthz/work` beside them.
- Hub→child request helper: `hub/endpoint-fetch.ts` `fetchEndpoint(endpoint,
  { path, headers, timeoutMs })`. Reuse.
- Hub→child trust: `webapp/auth.ts` `verifyHubSecret(request)` checks
  `x-bbx-hub-secret`; the supervisor holds the secret (`supervisor/core.ts`
  `this.hubSecret`). Reuse.
- Lazy hub idle decision: `supervisor/core.ts` `evaluateIdle(slug)` returns
  `"stopped" | "kept" | "kept-schedule" | "not-running"`. Extend with
  `"kept-work"`.
- Lazy mode is real only in dev: the router writes `lazy: true`
  (`server/real-effects.ts:191`). Production boxes run socket-activated with
  `--idle-exit 1800000` (`deploy/systemd/beebox-box@.service:35`), whose
  `decideIdle` (`webapp/server/idle-exit.ts`) already keeps a box with
  `running || busy` sessions or open sockets. Production needs no change.
- Box activity primitives: `registry.snapshotAll()`
  (`registry/core.ts:204`), `localBackupCommandActive()`, `liveWakeups()`
  (both read by `idle-exit.ts:93`). Reuse.

## Prior art (external)

No decision depends on an external premise; the mechanism is internal.

## Ontology

- **Work hold** (new): the box's answer to "is agent work running here now?":
  `{ held: boolean; reasons: string[] }`. Reasons are short fixed strings
  (`chat-turn`, `background-task`, `backup`, `wakeup`). It is NOT activity
  (no timestamps), NOT open sockets, NOT pending schedules, NOT warm idle
  chat processes.
- **Chat turn in flight**: `ChatSession.isBusy()` (`run/core.ts:445`).
- **Background work**: `ChatSession.isWorkingInBackground()` (`run/core.ts:448`),
  already bounded by `BACKGROUND_STALL_MS` (4 h without a run message).
- **Hold cap** (new constant, router only): the longest a worktree is kept past
  its last HTTP activity by work holds, `MAX_WORK_HOLD_MS = 8 h`.

## Tracks / scope

### Track A — box: the work-hold answer

- What: a function `boxWorkHold(boxRoots)` and a route `GET /healthz/work` on
  the box server.
- Why: nothing outside the process can ask whether agent work is running.
- Direction: `snapshotAll()` entries gain `working: s.isWorkingInBackground()`.
  New `src/webapp/server/work-hold.ts` exports
  `decideWorkHold(signals: { busyChats: number; workingChats: number; backup: boolean; wakeups: number }): WorkHold`
  (pure) and `boxWorkHold(boxRoots: string[]): WorkHold` (reads
  `getChatRuntime(root)?.registry.snapshotAll()`, `localBackupCommandActive()`,
  `liveWakeups()`). The route, registered with the root info routes, answers
  200 `WorkHold` when `verifyHubSecret(request) || verifyWorkProbeKey(request)`
  (Bearer `BBX_WORK_PROBE_KEY`, timing-safe, false when unset), else 401. The
  probe key path serves `BBX_DEV_NO_HUB=1`, where the router reaches the box
  server directly. Cheap: in-memory reads only. `isHeld` in `registry/cap.ts`
  gains `|| entry.session.isBusy()`.
- Vocabulary lock-ins: path `/healthz/work`; `WorkHold` shape
  `{ held: boolean; reasons: string[]; unanswered: string[] }`, the same from
  a box and from the hub (the hub prefixes reasons with `<slug>: ` and lists
  children that gave no answer in `unanswered`); reason strings; env name
  `BBX_WORK_PROBE_KEY`.
- Depends on: `snapshotAll` reads in-memory state only (`registry/core.ts:204-207`,
  read). `isBusy` covers an in-flight turn: `run/core.ts:445`
  `this.preparingTurn || lifecycleBusy(this.state) || this.liveTasks.ending()`
  (read); the lifecycle's busy states are confirmed by a unit test in this
  track, not assumed.
- First chunk: the snapshot field, `work-hold.ts`, the route, and its test.

### Track B — hub: ask before a lazy idle stop, and relay

- What: `evaluateIdle` asks the child; a hub route aggregates over running
  boxes.
- Why: the lazy hub stops a busy box child after `idleMs` (dev only).
- Direction: `Supervisor.workHold(slug): Promise<WorkHold | null>` fetches the
  child's `/healthz/work` with `x-bbx-hub-secret` and a 2 s absolute deadline
  (new `deadlineMs` option on `fetchEndpoint`: a timer that destroys the
  request, so a trickling body cannot outlast it; the promise also settles on a
  response `aborted`/`error`, so a cut-off reply cannot leave it pending);
  `null` on
  any error, non-200, or a body that fails a zod parse (an old child build
  answers 404 → null → current behavior). `evaluateIdle` checks it after the
  keep-set and schedule checks. Before the first await it captures the box's
  `idleTimer` and `generation`; after the probe it proceeds only if both are
  unchanged and the box is still running (a request during the probe re-armed
  the timer; a restart replaced the child). The same check guards the existing
  `kept-schedule` re-arm. A `null` answer logs
  `[hub] box "<slug>" gave no work answer (<why>); stopping as idle`. Held → log
  `[hub] keeping box "<slug>" alive: agent work running (<reasons>)`, re-arm,
  return `"kept-work"`. Hub route `GET /healthz/work` (Bearer
  `BBX_WORK_PROBE_KEY` only): probes every `status === "running"` box
  concurrently and answers as soon as one says `held: true`; otherwise it
  waits for all (each bounded by its 2 s deadline) and merges into one
  `WorkHold`. The route is registered only
  when the endpoint provider offers `workHold` (the supervisor); the
  production socket provider does not, so production has no such route.
- Depends on: `fetchEndpoint` returns status and body without throwing on 4xx
  (`endpoint-fetch.ts`, read: resolves `{ status, body }`); the child trusts
  `x-bbx-hub-secret` only when `BBX_HUB_SECRET` is set, which the supervisor
  sets for every child (`auth.ts` `isHubMode` doc, read).
- First chunk: `workHold`, `evaluateIdle` branch, supervisor test with a fake
  child server.

### Track C — router: ask before the idle stop

- What: the idle-timer callback asks the hub before `stopWorktree`.
- Why: the router stops a worktree with work running.
- Direction: new effect `workHold(port: number): Promise<RouterWorkHold | null>`
  (real: GET `http://127.0.0.1:<port>/healthz/work` with
  `Authorization: Bearer <router's BBX_WORK_PROBE_KEY>`, 3 s
  `AbortSignal.timeout` that covers the body; `null` on error, non-200, or bad
  body). When the hold is not held and `unanswered` is non-empty, the stop log
  names those boxes. Pure decision
  `decideIdleStop({ hold, lastActivity, now, maxHoldMs }): "stop" | "keep" | "stop-capped"`.
  The callback: probe; then re-check that the map entry is still this handle,
  the lifecycle is still this ready variant, and `ready.idleTimer` is still the
  timer that fired (a request during the probe re-armed it; then do nothing).
  `keep` → log `[name] idle but agent work is running (<slug>: <reasons>); checking again in <ms>`
  and re-arm without moving `lastActivity`. `stop-capped` → log that work holds
  exceeded the cap, then stop. `stop` → current log and stop.
- Depends on: the timer callback is the only idle-stop path
  (`worktree-teardown.ts` `touch()`; searched `stopWorktree(` in
  `workstreams-app/src/router`: callers are this timer, the retry/stop
  endpoints, and shutdown — confirm the list at implementation).
- First chunk: the effect, `decideIdleStop`, the callback, core tests with the
  fake clock.

## Could this be simpler?

Simplest: the router reads each box's `.beebox` files for live tasks. There is
no such file for an in-flight turn, so it misses turns. Second simplest: count
open WebSockets as activity. That keeps a forgotten tab's worktree up forever
and does not cover a background task with the tab closed. The relay through
the hub is needed because the router knows only the hub's port, and the hub is
the one holding each child's secret.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| Worktree build without `/healthz/work` (404) | router + hub tests | null → stop | log says idle, as today |
| Hub/child slow or wedged (no answer) | router test (rejecting fake) | timeout → null → stop | log notes the probe failed |
| A child's engine lacks the route (box linked to an older engine) | hub relay test | child listed in `unanswered` | router stop log names it |
| One child stalls while a sibling is busy | hub test with real HTTP | concurrent probes, 2 s deadline each | busy sibling still holds |
| Busy unpinned turn past the registry cutoff | registry test | `isHeld` includes `isBusy()` | — |
| Hub probe resolves after a request or a child restart | hub test with deferred probe | timer + generation revalidated | — |
| Request arrives during the probe | router test | timer identity check | — |
| Worktree stopped/replaced during the probe | router test | handle + lifecycle check | — |
| `isBusy` stuck true (hung turn) | router test | cap at 8 h | log each keep, log the capped stop |
| Child crashes between keep-set and probe | hub test | null → stop (already exiting) | existing exit log |

## Agent-flow / user-flow edge cases

Walk 1 — Claude background build, tab closed:
1. Chat sends; `user-message-sender.ts:132` pins the session; turn runs.
2. Agent starts a background task; the CLI's level signal → `run/core.ts:258`
   `liveTasks.observe`. Turn ends; process stays (`isWorkingInBackground()` true).
3. Tab closes. No HTTP for 5 min; the router timer fires; the probe reaches the
   hub `/healthz/work`; the hub asks each running child; the child answers
   `{ held: true, reasons: ["background-task"] }`.
4. Router logs the keep and re-arms. The hub's own timer fires the same way and
   keeps the box (`kept-work`).
5. Way out: the task finishes; the level signal empties; the next timer fire
   gets `held: false`; the router stops the worktree as today.

Walk 2 — long turn, tab closed: as above, reason `chat-turn` from `isBusy()`.

Walk 3 — idle tab open, nothing running: hold false; stopped as today.

- Wrong tag / wrong field: ADDRESSED — fixed reason strings, zod-parsed.
- Stale ref: ADDRESSED — handle/lifecycle/timer identity check after the probe.
- Two agents touching the same card: not applicable; no card writes.
- Hand-edit drift: not applicable; no files.
- Fabricated free-form value: not applicable.
- Validation error UX: not applicable; no agent-facing text.
- Partial migration / transition state: ADDRESSED — an old hub or child answers
  404 → current behavior; a new box under an old router is never asked.
- Stored state that never clears: the hold is computed per probe; nothing is
  stored. The cap is measured from `lastActivity`, which the next HTTP request
  resets.

## NOT in scope

- Moving Codex chat to `codex app-server` (boxholder decision 2026-11-24): a
  separate plan. Until then Codex sub-agents end with their turn.
- Counting open WebSockets as router activity: the watch issue covers it.
- Telling the person when the router stops their box mid-work: after this fix
  the router stops only after work ends or at the 8 h cap. File an issue for
  the cap case and the stale "background task stopped" notice.
- Production: socket-activated boxes already keep live runs
  (`idle-exit.ts` `decideIdle`).
- Pending schedules in the router hold: today the router stops a worktree with
  schedules too; changing that would keep test boxes up indefinitely.

## Accepted risks

- Sampling window: a box can answer "not held", then start a scheduled turn
  before the stop lands (under 3 s). Before this plan the stop was
  unconditional; fencing admission until shutdown is not worth its machinery.
- `BACKGROUND_STALL_MS` (4 h without a run message) already decides "stalled"
  for the registry; the hold reuses it, so a background shell silent for 4 h
  stops counting.
- The 8 h cap is measured from the last HTTP request, not from the start of
  the current work.

- A promotion race in the chat registry can orphan a fresh streaming session
  (filed: `issues/bugs/2026-11-24-registry-promotion-can-orphan-a-streaming-session.md`);
  it predates this plan and would also hide that turn from the work hold.

## Diff review adjustments (2026-11-24)

The diff review (codex gpt-6.2-astra) led to: an opening send (a queued
follow-up awaiting admission, `ChatSession.isOpeningTurn()`) counts as a turn
for the work hold and `isHeld`; a keep re-arms for at most the time left to the
cap; lifecycle spawns pass `extendEnv: false` so a removed variable stays
removed; the hub re-checks the keep-set before it stops a box; the probe-key
check compares bytes.

## Open design questions

None. Cap value 8 h is a lean; `BACKGROUND_STALL_MS` is 4 h, so a task that is
still talking holds up to 8 h.

## Knowledge audits

No new agent-facing concept.

## What will hold this after it ships

- `decideWorkHold` and `decideIdleStop`: pure, unit-tested.
- Router callback: `workstreams-app/test/router/` core tests with the existing
  fake clock and effects (keep, stop, capped, probe failure, request during
  probe, replaced during probe).
- Hub: `test/hub/supervisor.test.ts` style test with a fake `workHold` result
  for `evaluateIdle`, plus one real-HTTP test of the child route through
  `fetchEndpoint` with the hub secret.
- Box route: a server test that 401s without a credential and returns the hold.
- End-to-end once, by hand: a second router is not available (shared router),
  so the e2e runs the hub directly (`bbx hub` with a short `idleMs`) against
  this worktree's test1 clone with a fake background task, and calls the hub
  route with a probe key set in its env.

## Implementation order

1. Track A (box route + snapshot field + tests).
2. Track B (hub evaluateIdle + route + tests).
3. Track C (router effect + decision + callback + tests).
4. Docs: `bin/AGENTS.md` lifecycle line, `lifecycle.ts:96` comment, health-checks doc.

## Rollout shape

Tests first per track. No data migration. The box and hub changes take effect
when a worktree generation restarts; the router change takes effect at the
next router restart, which the boxholder does.
