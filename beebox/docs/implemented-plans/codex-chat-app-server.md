---
title: "Codex chat runs on a long-lived app-server, so background sub-agents finish"
status: implemented
workstream: agent-work-idle
issues:
  - ../../../issues/closed/features/2026-11-24-codex-chat-sub-agents-end-with-the-turn.md
---
# Codex chat runs on a long-lived app-server, so background sub-agents finish

A Codex chat runs each turn as one `codex exec` process, so a sub-agent the turn
starts dies when the turn ends. This plan moves Codex *chat* (not batch work) to
one `codex app-server` process per chat run, reports each sub-agent as a
background task, and (if the developer keeps that chunk) wakes the chat when
a sub-agent finishes, the way a Claude chat's background task does.

**Issues addressed:** `issues/features/2026-11-24-codex-chat-sub-agents-end-with-the-turn.md`.
Related, not resolved: `issues/watch/2026-09-12-codex-thread-projection-stalls-mid-rollout.md`
(history projection; this plan does not change history reads) and
`issues/bugs/2026-08-24-codex-thread-start-failure-is-intermittent.md` (start
failures; this plan keeps the same failure frame). Searched `bin/issues search`
for "codex sub-agent spawn_agent", "codex chat latency exec startup resume",
"codex reload history tool calls missing".

## Design

The person-facing change is small and copies Claude chat behavior already in
the product.

- **Who and when.** A person asks a Codex box to build something. The chat
  prompt tells the agent to "start a background subagent … and end your turn
  with one line that says what is being built", and "When its result arrives,
  check the result yourself, then tell the person what they can now do"
  (`src/core/chat/session/prompts.ts:32`).
- **What they see today.** The one line, then nothing. The sub-agent is killed
  with the turn (issue above). No task strip entry, no notice.
- **What they see after.** The task strip shows the sub-agent while it runs,
  with the description the agent gave it, exactly as for a Claude background
  task. When it finishes and the chat is idle, the chat takes a turn on its own
  and the agent checks the result and tells the person (the last chunk, kept
  only if the developer agrees; without it, the agent learns the result at the
  person's next message). A person who keeps talking meanwhile gets normal
  replies; the sub-agent is not affected (probe, Prior art).
- **Stop button.** Stops the current reply only, as for Claude: running
  sub-agents continue and stay in the strip. A shell command the stopped
  reply started also stops when no sub-agent is running: the chat's Codex
  process closes, and the next message continues the same conversation in a
  new one. While a sub-agent runs, the process stays for it, so such a
  command may still finish.
- **Leaving.** Closing the tab does not stop sub-agents. The registry, the
  idle stop and the work hold already keep a chat with live tasks
  (`registry/cap.ts` `isHeld`, `isWorkingInBackground`; `webapp/server/work-hold.ts`).
- **A restart or deploy during a build.** The sub-agent is lost, as it is for
  Claude. The existing run-ended note tells the agent on its next turn which
  tasks stopped (`core/chat/session/ended-note.ts`), because the tasks reach
  the same live-task recorder.
- **Wake turn wording.** The wake turn's input is the same kind of
  client-composed nudge the box already uses for interrupted wakes; it is not
  shown as a message from the person (`stripChatAppTags` removes `<chat-app>`).

No new surface, card type or setting.

## Smallest fix and budget

**Smallest fix:** change the Codex prompt to stop saying "build in the
background". It removes the loss but also the capability; the developer chose
the long-lived process instead (2026-11-24, answer to "Codex builds").

**Chosen design:** one new chat backend over app-server, reusing the existing
JSON-RPC transport and the existing app-server item mapper; batch work stays on
the SDK.

Estimate (additions plus deletions):

- **BIG CHANGE, approved.** After Tracks 1–3 the diff was about 3,600 lines
  (1,800 source including moved code, 1,800 tests); about 4,000 when landed.
  The developer approved continuing at this size on 2026-11-24. What drove it:
  the review rounds' lifecycle cases (loss, crash notes, child validation,
  per-thread usage), each with a test.
- Source and tests: about 1,700 after review (first estimate 1,300).
  Transport extraction and loss path 200; backend 500 (child validation,
  pending notes, startup/loss teardown); tracker 180; mapper and recorder
  changes 70; upgrade check script 50; tests 700. Under the 2,000-line
  BIG CHANGE line.
- Authored docs: about 80 (this plan excluded): `docs/` Codex engine notes, the
  prompt note if wording changes.
- Generated output: 0 checked in (see Track 1).

Uses of changed seams: `createCodexChatBackend` has one constructor call
(`src/services/claude-chat/core.ts:354`). `ChatBackendRun` and `ChatBackend`
do not change. `CodexHistoryServer`'s transport gains one new user.

## Stated preferences this plan trades against

- **The developer's decision:** "Long-lived Codex process" — move Codex chat to
  a persistent `codex app-server`, as a separate plan after the idle-stop fix
  (answer recorded in `issues/features/2026-11-24-codex-chat-sub-agents-end-with-the-turn.md`).
- **The SDK migration's preference** "Prefer a supported typed dependency over
  Bee Box tracking raw protocol updates" (`docs/implemented-plans/codex-sdk-backend.md`,
  "Stated preferences"). This plan reverses it for chat only. What makes that
  acceptable now: the SDK has no long-lived mode (each `run` is one `codex exec`,
  `src/services/codex-sdk-session/core.ts`), and the pinned binary generates
  typed protocol definitions itself (`codex app-server generate-ts`, Track 1),
  so the protocol is versioned by OpenAI, not reverse-engineered.
- **Engineering principle 8, one way to do each thing.** Chat and batch would
  use different Codex transports. Batch keeps the SDK because a batch run has
  no person waiting and no later turn to deliver a sub-agent's result to; moving
  it buys nothing today. Recorded as a NOT-in-scope item, not a hidden split.
- **Principle 4, failures visible.** Every protocol parse failure, unexpected
  exit and unanswered request ends the turn with the existing failure frame
  (`codexFailureEvent`, `codex-chat.ts:57`), never a silent hang.
- **Keep provider differences behind one adapter.** All Codex knowledge stays in
  the backend; chat, registry and UI see only `ChatMessage`s they already
  handle (`task`, `task-level`, `assistant`, `result`).

## What already exists

- `ChatBackend` / `ChatBackendRun` (`src/services/claude-chat-types.ts:102-127`):
  `send`, `messages`, `interrupt`, `close` ("End the conversation gracefully"),
  `abort` ("End the backend process now, background tasks included"). Reuse
  unchanged. Implementers: Claude (`claude-run.ts`), Codex
  (`claude-chat/codex-chat.ts`), Pi (`pi-chat.ts`), fake (`fake.ts`).
- Native messages: `NativeChatBackendMessage { provider: "codex" | "pi"; message: ChatMessage }`
  (`claude-chat-types.ts:17-20`), and `ChatMessage` includes `ChatMessageTask`
  and `ChatMessageTaskLevel` (`src/core/chat/message-types.ts:81-89`). A Codex
  backend can emit task events and the level signal directly. Reuse.
- Live tasks downstream of those messages: `run/live-tasks.ts` (level signal,
  run-ended recorder), `registry/cap.ts` (`isHeld`), the work hold
  (`webapp/server/work-hold.ts`), the task strip
  (`frontend/.../InteractiveChat/BackgroundTasks.tsx`). Reuse. Two small
  changes: the recorder reconciles late registrations at close (Track 3), and
  the session's result-triggered drain skips a closed run (Track 3).
- Current Codex chat backend, `src/services/claude-chat/codex-chat.ts:92-243`:
  plugin install, include expansion into the system prompt, per-turn
  `session.run`, file-change validation after the turn, usage ledger write,
  engine-unavailability notes, failure frames. Its per-turn steps move into the
  new backend; the SDK calls are replaced.
- JSON-RPC transport over app-server stdio: `src/services/codex-history-server.ts`
  (spawn with `codexBinaryPath()`/`codexCliArgs`, request correlation,
  timeouts, exit errors). Its header says "This client deliberately cannot
  start or control turns." Extract the transport; keep the history client's
  restriction by giving it a history/admin wrapper (read, list, delete).
- App-server item mapping: `normalizeCodexToolItem` (`src/services/codex-tool-activity.ts:159`)
  maps raw app-server items for history. Its collab schema knows only the
  exec spelling, `type: "collab_tool_call"` with `receiver_thread_ids`
  (`:107-111`); the probe's live item is `collabAgentToolCall` with
  `receiverThreadIds` and would be dropped silently. Reuse the mapper and add
  the app-server spelling beside the exec one (review finding 10). Which other
  item types differ between the two spellings is checked in Track 3's first
  chunk against recorded frames.
- History reads list `sourceKinds: ["cli", "vscode", "exec", "appServer"]`
  (`src/core/chat/session/codex-transcript/core.ts:70`), so threads created by
  app-server (`source: "vscode"`, probe) stay listed. No change.
- Usage: `codexUsageDelta` and `totalCodexSessionUsage` (`src/core/codex-usage.ts`)
  already turn cumulative counters into a per-turn delta. Reuse.

## Prior art (external)

- Probe of the pinned binary, codex-cli 0.171.0, 2026-11-24 (script and logs in
  the worktree's `scratch/appserver-probe/`; adopted as the basis of every
  protocol fact below; re-run in Track 1 as a committed test-time probe):
  - A sub-agent started with `spawn_agent` keeps running after the parent's
    `turn/completed`, and finishes its work, while the app-server process lives.
  - SIGTERM or closing stdin ends the process in about 40 ms and the sub-agent
    with it (`turn_aborted`, `interrupted`). There is no draining shutdown.
  - The parent sees the spawn as a `collabAgentToolCall` item (`tool: "spawnAgent"`,
    `receiverThreadIds`). The child gets no `thread/started`; it streams its own
    `thread/status/changed`, `turn/started`, items and `turn/completed` under
    its own thread id. Its turn's `rootTurnId` is the parent's turn id.
  - The parent's thread status goes `idle` when its turn ends, even with a
    running child. `ThreadActiveFlag` has only `waitingOnApproval` and
    `waitingOnUserInput`. No server signal means "has running sub-agents".
  - When the child finishes, the parent gets no notification and no turn; the
    parent's rollout gains a `<subagent_notification>` that its next turn reads.
    `wake_on_agent_messages` exists but is off and "under development".
  - A second `turn/start` on the parent while a child runs works; the child is
    unaffected.
  - Resume works both ways between `codex exec` threads and app-server threads.
  - `developerInstructions` is a first-class `thread/start`/`thread/resume` param.
  - Token usage arrives only in `thread/tokenUsage/updated`, per model call,
    with a thread-cumulative `total`.
  - Spawn to first turn item: 2.7–3.0 s, about the same as one exec turn today.
- `codex app-server generate-ts --out <dir>` emits the protocol's TypeScript
  definitions for the pinned binary (701 files under `v2/`). Adopted as the
  type source in Track 1.
- OpenAI's app-server documentation (https://developers.openai.com/codex/app-server)
  describes the JSON-RPC protocol and its thread/turn model. Evaluated only;
  the probe and generated types are the authority for the pinned version.

## Ontology

- **Codex chat run** — one `ChatBackendRun` from the Codex backend; owns one
  app-server process. Existing noun (`ChatBackendRun`). Not a thread.
- **Thread** — Codex's conversation, identified by thread id; the chat's
  session id (`sessionId`, as today). The parent thread is the chat.
- **Sub-agent** — a child thread spawned by the parent, identified by its thread
  id. It is a *background task* in beebox's vocabulary (`TaskEvent.taskId` =
  child thread id; `LiveTaskEntry`). Not a separate chat, not listed in history.
- **Wake turn** — a parent turn the backend starts because a sub-agent finished
  while the parent was idle. Not a person's message.
- **App-server transport** — the JSON-RPC-over-stdio client extracted from
  `CodexHistoryServer`. Not a backend; it knows no chat nouns.

## Tracks / scope

### Track 1 — Transport and protocol types

- **What.** Extract the JSON-RPC process client from `codex-history-server.ts`
  into `src/services/codex-app-server/transport.ts` (spawn, initialize, request
  with timeout, notification dispatch, server-request reply, exit). The history
  client becomes a thin history/admin user that keeps exactly its three
  operations, read, list and delete (`deleteCodexSession`,
  `codex-transcript/core.ts:365`), and still cannot start turns. The existing
  boundary test (`test/services/codex-sdk-session.boundary.test.ts`) is
  extended so the transport has exactly two importers: the history client and
  the chat backend (round 2 finding 7). Add narrow zod schemas for the messages
  the chat uses, typed against definitions generated from the pinned binary.
- **Why.** Two clients would duplicate correlation and exit handling.
  Hand-written loose schemas were the SDK plan's complaint; generated types
  answer it.
- **Direction.**
  - `class AppServerTransport { static start(opts: { env; cwd; args? }): Promise<AppServerTransport>; request<T>(method, params, schema, { timeoutMs }); onNotification(handler); onServerRequest(handler); close(): Promise<void> /* SIGTERM */; exited: Promise<ExitInfo> }`.
  - Schemas for: `thread/start`, `thread/resume`, `turn/start`, `turn/interrupt`
    responses; notifications `turn/started`, `turn/completed`, `item/completed`,
    `thread/status/changed`, `thread/tokenUsage/updated`, `error`.
  - Type source: outgoing request params are typed against definitions
    generated from the pinned binary. Incoming frames go through narrow zod
    parsers, with an exhaustive `switch` over each discriminant the adapter
    consumes (`TurnStatus`, `ThreadStatus`, item `type`), and a replay test of
    raw frames recorded from the probe. Generation runs in a script used when
    bumping `@openai/codex` (`pnpm codex-protocol`), not in ordinary builds.
    Nothing generated is committed. (Review finding 12: assignability of a
    narrow parser to a full response type neither holds nor protects.)
  - Server requests are answered per method: command and file-change
    approvals `decline`, permissions approval with no permissions granted, and
    any other method an explicit unsupported-method error (the history client
    already has one, `codex-history-server.ts:193`). Each is logged. Chat runs
    with `approvalPolicy: "never"`, so one arriving is a bug to see.
  - Transport loss has one teardown path: stdout EOF, process exit, a read
    error, or an unparseable lifecycle frame (`turn/completed`,
    `thread/status/changed`) rejects pending requests and fires `lost` once.
    The backend then ends the run (below). A `turn/start` timeout is treated
    as loss too, since the turn may have reached Codex. A line that is not
    valid JSON counts as loss; so does a line that is neither a response to a
    pending request id (responses carry no `method`; they are matched by id)
    nor a notification or server request with a `method`. The loss
    path SIGTERMs the process, waits for its exit (SIGKILL after 2 s), and only
    then fires `lost`, so a resumed run never shares the thread with a
    still-writing process (round 2, finding 3 recheck).
  - stderr keeps a bounded tail (the last 16 KB), included in unexpected-exit
    diagnostics; the history client's unbounded buffer
    (`codex-history-server.ts:85`) would grow for a chat's lifetime (round 2
    finding 8).
- **Vocabulary lock-ins.** `AppServerTransport`; module dir `codex-app-server/`.
- **Depends on.**
  - `CodexHistoryServer` holds the full transport: `codex-history-server.ts:1-80`
    read; the remaining lines (80-229) are UNVERIFIED as complete until the
    extraction.
  - `generate-ts` exists on 0.171.0: run 2026-11-24, exit 0, 701 `v2/` files.
- **First implementation chunk.** Move the transport out of
  `codex-history-server.ts` with no behavior change; history tests pass
  unchanged.

### Track 2 — Sub-agent tracker

- **What.** A pure state machine, `trackSubAgents`, that consumes protocol
  notifications and yields beebox task messages.
- **Why.** No server signal says "this chat has running sub-agents" (probe);
  beebox has to derive it.
- **Direction.**
  - Register: a parent `item/completed` with `collabAgentToolCall`,
    `tool: "spawnAgent"` → each `receiverThreadIds` entry, a direct child. A
    `turn/started` on an unknown thread whose `rootTurnId` is a known parent
    turn → register it as a *descendant*: it counts for the live set (the hold)
    from that moment, and becomes a direct child only when a spawn item with
    the parent as `senderThreadId` names it. `rootTurnId` is the first turn of
    the whole chain (`v2/TurnStartParams.ts:29`), so a grandchild also matches.
    Only direct children trigger a wake; a descendant's result belongs to its
    own parent (round 2 finding 5). The table test replays a nested spawn with
    the grandchild's `turn/started` first: it holds the run and never wakes the
    chat.
  - Membership: a registered child is live from registration. Its native end
    is its own `turn/completed` for the turn id it is running (a late
    completion for an earlier turn of a reopened child is ignored), mapped
    `completed` → `completed`, `failed` → `failed`, `interrupted` → `stopped`.
    The tracker does not publish the settle itself: it hands the native end
    to the backend, which owns the one terminal edge (Track 3, child
    validation). Status
    notifications are not the settle signal: the probe shows `idle` right after
    spawn and again *before* the child's `turn/completed`
    (`log-spawn-*.jsonl:37,110`; review finding 2). A later child
    `turn/started` on a settled child reopens it.
  - Progress: each child `item/completed` yields a `task` `progress` event
    (bounded: at most one per child per 30 s). This reaches the session pump,
    which advances the run's stall clock (`run/consume.ts:76`,
    `host.noteRunMessage()`), so a working child is not aged out by
    `BACKGROUND_STALL_MS` (review finding 6). The promise covers children
    that produce observable activity: one command that runs four hours with no
    `item/completed` still ages out, the same rule a Claude task meets. Test with
    a fake clock: child-only progress through the pump past the original
    four-hour deadline keeps the hold; four more hours with none drops it.
  - Label: the strip shows the first line of the spawn prompt, cut to 80
    characters, else "Codex sub-agent". The full brief is not copied into the
    strip or the run-ended record (review finding 10).
  - Output: `task` `started` / `progress` / `settled`, and a `task-level` with
    every unsettled child after each membership change.
- **Vocabulary lock-ins.** `taskId` is the child thread id.
- **Depends on.** Probe facts above (adopted). `TaskEvent` is
  `{ phase: "started" | "progress" | "updated" | "settled"; taskId; toolUseId?; description?; summary?; … }`
  and `LiveTaskEntry` is `{ taskId; description }`
  (`src/core/chat/message-types.ts:46-56, 171-174`, read 2026-11-24).
- **First implementation chunk.** The tracker with table tests over notification
  sequences copied from the probe logs (structure only, synthetic text).

### Track 3 — App-server chat backend

- **What.** `createCodexAppChatBackend()` implementing `ChatBackend` over one
  `AppServerTransport` per run; replaces `createCodexChatBackend` at
  `claude-chat/core.ts:354`.
- **Direction.**
  - Start: plugin install and include expansion as today; spawn; `initialize`;
    `thread/resume` when `resumeSessionId` is set, else `thread/start`, with
    `developerInstructions`, `model`, `cwd`, `approvalPolicy: "never"`, the
    sandbox the SDK path uses today, `config` with `CODEX_FIXED_CONFIG` and the
    telemetry setting. Emit `system/init` with the thread id.
  - `send`: queue behind the current turn as today (the chain); `turn/start`;
    map parent `item/completed` through `normalizeCodexToolItem` and agent
    messages as today; at the parent's `turn/completed`, run file-change
    validation, write the usage delta from the last `thread/tokenUsage/updated`
    total, note engine unavailability, emit `result`.
  - Child notifications go only to the tracker (Track 2); child items are not
    shown in the parent chat.
  - Child file changes and the one settle: collect `fileChange` paths per
    child *and turn*. At the tracker's native end, the child stays live while
    the existing validator runs for that turn; then the backend installs any
    feedback in the pending notes, and only after that publishes one terminal
    `task` edge and the new level. If the same child starts turn B while A's
    validation is pending, A's settle is dropped and the child stays live for
    B (tested). Status: validation errors make it `failed` even
    when Codex said `completed`. The validator's feedback text goes into a
    per-run *pending notes* list that the backend prepends to the next parent
    `turn/start` input (the wake turn's, or the person's next message's), so
    the parent reads the reason, not only Codex's `<subagent_notification>`.
    The list is in memory: an eviction before the next turn loses it, and the
    next turn then sees only Codex's own notification (round 2 finding 1; a
    durable record would be `human decision required`, not planned).
  - Usage: each thread's delta is taken against that thread's own ledger rows.
    Child turns are written under the child thread id with
    `task: "web-chat-subagent"`. `totalCodexSessionUsage` sums by session id
    (`src/core/codex-usage.ts:103-111`), so rows under the parent id would
    corrupt the parent's next delta (review finding 8).
  - Wake turn (last chunk; conditional on the developer keeping it, Open
    question 1): a settled task
    event carries `wake: true` when the backend will not deliver the result
    itself. A chat-routes listener starts the turn through the existing
    self-started turn path (`sendFiredTurn`, `webapp/routes/chat/interrupted-wake.ts:69`),
    which admits the send through `ChatSession` and broadcasts history; the
    listener acquires and releases the session pin around it, as the
    interrupted-wake caller does (`interrupted-wake.ts:64`). It fires only when
    the session is ready and nothing is queued; otherwise no wake is sent, and
    the delivery rule of Walk 2 applies (review finding 4).
  - `interrupt`: `turn/interrupt` for the parent's running turn.
  - `close`: wait for the send chain, then close the transport. The registry
    calls `close()` only when no task is live and `abort()` otherwise
    (`endRun`, `src/core/chat/session/run/live-tasks.ts:73-78`), and the
    tracker's level signal is what feeds that count, so `close` never has
    children to keep at the moment it is chosen. A child that registers after
    `endRun` chose `close` (a spawn still in flight in the running turn) is
    killed when the transport closes. The live-task recorder currently ignores
    updates after `recordEnd` (`run/live-tasks.ts:48`). It changes to keep the
    end cause in memory and reconcile at the actual close: children still live
    at exit are stamped with that cause; a late child that settled before exit
    is not (a stamped record survives an empty level, `ended-note.ts:99`, and
    would wrongly say it did not finish). Tested in both orderings (round 2
    finding 4, round 3).
  - `abort`: close the transport now (SIGTERM).
  - Transport loss (Track 1 `lost`): mark the run closed for admission
    (`run.closed = true`) *before* publishing anything, so the session's
    result handling cannot drain a queued message into it; if a parent turn is
    running, emit `codexFailureEvent` phase `turn` once; then end `messages`.
    `run.closed` alone is not enough: the session's result handler calls
    `drainQueue()` (`run/core.ts:281`), which splices the queue before it
    awaits admission (`state.ts:289`), so the close path (`run/consume.ts:93`)
    can see an empty queue. The session's result-triggered drain therefore
    skips when its run is closed, leaving the queue to the close path after the
    run lock is released. A test forces that ordering and asserts one failure,
    one resume, and exactly one delivery with no further user action (round 2
    finding 2, round 3).
  - Startup failure (spawn, `initialize`, `thread/start`, `thread/resume`):
    terminal for the run, same as loss: process reaped, one
    `session-start` failure frame, `messages` ended. Unlike today's backend,
    which records `initializationError` and silently ignores later sends
    (`codex-chat.ts:122-134`), a second send goes to a fresh run. Test: fail
    `thread/resume`, let teardown finish, send normally, and see a fresh run
    deliver the message (round 2 finding 3). Do **not**
    publish an empty `task-level` first: `observe([])` deletes the unstamped
    task record, and the session's close handler then has nothing to stamp
    (`ended-note.ts:93`, `run/live-tasks.ts:55`; review finding 5). The
    session's existing close path stamps `processEnded` and clears the strip.
    The next send starts a new run that resumes the thread. The same rule (keep
    the last level; never publish an empty one before ending) applies to
    startup failure and to `abort`.
- **Depends on.**
  - `endRun` closes with no live tasks and aborts with any:
    `run/live-tasks.ts:73-78`, read 2026-11-24.
  - Task messages reach the live-task set between turns:
    `run/core.ts:259-260` (`if (msg.type === "task-level") { this.liveTasks.observe(msg.tasks); …`),
    read 2026-11-24.
  - Who starts the wake turn: open question 1 below. The first chunk does not
    depend on it.
  - `turn/start` during an active parent turn steers instead of queuing
    (UNVERIFIED; generated type doc). The backend never sends one: `send`
    chains after the running turn.
- **First implementation chunk.** Backend with start, one turn, result and
  failure frames against a fake transport; no sub-agents yet.

### Track 4 — Verification against the real binary

- First acceptance (review's most important change): a real chat through the
  backend, in which the parent replies, the person closes the tab, and the
  child finishes with its real terminal status recorded. While the parent is
  ready and no viewer is attached, `/healthz/work` must answer with
  `background-task` among its reasons, an idle evaluation of an otherwise idle-eligible box (outside the recent keep
  set, no pending schedule) must return the existing `kept-work` outcome
  (`hub/supervisor/lazy-idle.ts`) with the child as the only work reason,
  and the reason must disappear after the settle (round 2 finding 6).
- Committed opt-in real-model test through the chat backend (cheapest model,
  skipped by default like other real-model tests; a failed assertion or a
  timeout fails it): URL and base64 image `ChatContentBlock`s passed through
  `send`, with the reply naming what the image shows; developer context: a nonce placed only in developer instructions that the
  agent can quote; continuity: a fact given only in the original exec-made
  thread's conversation (not in instructions) that the agent can still quote
  after resume; Stop during a parent turn with a live child,
  then another send; a child that says "done" after an edit that fails validation, with the
  parent reporting the validator's reason; and, last and only if kept, the
  wake turn reporting a value only the child knew. Startup checks the box
  environment and sandbox the backend actually passes (review finding 9).
- End-to-end on the worktree's test1 clone switched to Codex: a build request,
  tab closed, the work hold keeps the box, the build lands.

## Could this be simpler?

- **Simplest:** prompt change only (above). Fails the developer's decision.
- **Next:** keep exec per turn, but run sub-agents' work as detached shell
  jobs. Fails principle "keep Claude Code and Codex intact as native harnesses"
  (SDK plan preferences): it replaces Codex's own sub-agents.
- **Without the wake turn:** sub-agents finish, but the agent learns only at
  the person's next message. Fails the prompt's contract ("When its result
  arrives, check the result yourself") and differs from Claude chat.
- **Without the tracker:** no strip entry, and the work hold and sweep see an
  idle chat and stop the process, killing the sub-agent (probe: stop kills it).
  The tracker is what makes the long-lived process actually live.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
| --- | --- | --- | --- |
| App-server exits mid-turn | Track 3 test | one failure frame; run ends; close handler stamps tasks | Clear |
| App-server exits while only children run | Track 3 test (next turn's note) | run ends with the level kept; close handler stamps `processEnded` | Clear |
| `turn/start` acknowledged, completion never arrives (stdout lost) | Track 1 test | transport `lost` → failure frame once, run ends | Clear |
| Child reports `idle` before its `turn/completed` | Track 2 replay test | settle only on `turn/completed` status | Clear |
| Child edits fail validation | Track 3 test | task settles `failed` with feedback | Clear |
| Child usage mixed into parent delta | Track 3 test (parent → child → resumed parent) | per-thread ledger rows | Clear |
| Notification fails schema parse | Track 1 test | turn failure frame naming the method | Clear |
| Request times out (`thread/start`) | existing history-client pattern | failure frame phase `session-start` | Clear |
| Child spawned but never starts a turn | Track 2 test | live until the run-wide stall rule (`BACKGROUND_STALL_MS`, measured from the last run message) | Clear (strip shows it) |
| Wake turn races a person's send | Track 3 test | wake sent only when ready and nothing queued; admission through `ChatSession` | Clear |
| Registry evicts while children run | existing `isHeld` tests | `isWorkingInBackground` holds it | Clear |
| Binary upgrade changes the protocol | upgrade check + frame replay | the upgrade check compares the generated definitions of every message and field the adapter reads (methods, discriminants, and fields such as `receiverThreadIds`, `rootTurnId`, turn `status`) against a committed list, and fails on a change | Clear |
| Approval request arrives | Track 1 test, per method incl. permissions `scope` | per-method reply; turn observed settling | Clear |
| Late spawn during a chosen `close` | Track 3 ordered test | child killed; recorder stamps it with the end cause | Clear |
| Child validation fails after Codex says done | Track 3 + Track 4 tests | settle `failed`; reason in next parent input | Clear |
| Rare orderings with a small worst case (review round 3; accepted 2026-11-24): a person's message sent after a childless Stop's result while that turn's cleanup still runs; a person's message queued after a wake was admitted, then the wake withdrawing at dispatch; a stopped turn's late item while its cleanup still runs, or after two Stops before the next turn's id; a cancelled image download leaving the images already written; a late completion for another turn taking its usage total; Codex's error text crossing a child's turns; a process exit during a stopped turn's cleanup losing a pending note | No | No | Accepted. The developer: "weird ass termination orders and not huge errors (like a lost message, not real corruption) isn't something we should protect against." The worst outcome of each is a lost or stuck message, a stray temp file, wrong text or a wrong per-turn usage split, never corruption |

## Agent-flow / user-flow edge cases

**Walk 1: a build in the background, the person closes the tab.**

1. The person sends "build me a reading-log view". `ChatSession.send` →
   backend `send` → `turn/start` on the parent thread (Track 3).
2. The agent calls `spawn_agent`. The parent's `item/completed` carries a
   `collabAgentToolCall` with `receiverThreadIds: [child]` (probe). The tracker
   emits `task` `started` and `task-level` `[child]`.
3. `run/core.ts:259-260` routes both: the strip shows the task, and
   `liveTasks.observe` makes `isWorkingInBackground()` true.
4. The parent's turn ends with one line. `turn/completed` → `result`; the
   session goes ready (`run/core.ts:266-281`).
5. The person closes the tab. No HTTP arrives. The registry sweep holds the
   chat (`registry/cap.ts` `isHeld` includes `isWorkingInBackground()`); the
   hub and router idle stops ask `/healthz/work` and get `background-task`
   (`webapp/server/work-hold.ts`). The app-server process stays up.
6. The child's turn completes. The tracker reports its native end; the child
   stays live while beebox validates its file changes; then the backend emits
   one `settled` and `task-level` `[]`. The strip clears; the hold lifts.
7. Wake turn (open question 1): the parent takes a turn, reads the
   `<subagent_notification>` in its history, checks the result, replies.
8. Later the box idles out: `endRun` sees zero tasks and calls `close()`; the
   transport ends the process.

**Walk 2: the person keeps talking.** Between steps 4 and 6 the person sends
a message: a normal parent turn (probe: a second `turn/start` while a child
runs works). If the child settles while that turn runs, no wake is sent
(Track 3). Codex writes its `<subagent_notification>` into the parent's
history, and the pending note waits for the next `turn/start`; neither is
proven to reach a turn whose last model call has already happened. So in that
case the agent learns the result at the person's *next* message, not on its
own. Track 4 tests a child finishing after the parent's last model call and
records what the parent actually sees.

**Walk 3: a restart during the build.** The server stops; the process dies
with the child (probe). The live-task recorder already wrote the task; the
next turn's run-ended note says it stopped (`ended-note.ts`). Same as Claude.

**Walk 4: the stop button during step 2.** `interrupt` → `turn/interrupt` for
the parent turn. Verified in the Track 4 acceptance run (2026-11-24): the turn
ends `interrupted` and a child already spawned keeps running. A command the
parent turn started (`sleep 30` in that run) does not stop: app-server has no
method to stop an agent-started command (`command/exec/terminate` covers only
client-started `command/exec`), and its item arrives after the turn. The SDK
path ended such a command with its `codex exec` process. So after Codex ends a
parent turn `interrupted`: with no child live, the backend closes the run
through the normal close path (no failure frame), which ends the process and
the command, and the next send starts a fresh run that resumes the thread;
with a child live, the process stays for the child, the backend logs that a
command the stopped turn started may still finish, and that command's late
item is expected and not warned about.

**Walk 5: an existing Codex chat made by `codex exec`.** `thread/resume` on its
id works (probe, both directions). Nothing to migrate.

## NOT in scope

- Batch Codex runs (`core/agent/codex-run/`): stay on the SDK.
- Showing a sub-agent's own steps in the chat.
- History reload of sub-agent items (`thread/read`).
- Surviving restarts and deploys: lost as for Claude; separate issue
  `issues/features/2026-11-16-deploy-resumes-the-chats-it-cut-short.md`.

## Open design questions

1. **Wake turn in the first release.** Decided by the developer, 2026-11-24:
   "Yes, build it". Previously the lean: yes,
   through the existing self-started turn path, as the last chunk, after the
   first acceptance test passes without it. Reason: the chat prompt promises the agent will
   "check the result yourself, then tell the person" (`prompts.ts:32`), and a
   Claude chat already does. The reviewer marked this `human decision
   required`; the developer can drop the chunk and the rest still ships.
2. **Per-chat cost including sub-agents.** Child rows are under child
   thread ids (Track 3). Showing a chat's total with its sub-agents would need
   a parent link in the ledger; not in this plan.

## Knowledge audits

None needed: the agent's instructions do not change. The prompt's "Build in
the background" contract (`prompts.ts:32`) becomes true for Codex.

## What will hold this after it ships

- Unit tier: tracker table tests (Track 2) and backend tests against a fake
  transport (Track 3), in the change-selected set for any edit to these files.
- Type tier: outgoing request params typed against the generated definitions
  and the exhaustive protocol switches run in the upgrade check
  (`pnpm codex-protocol`, which generates first); recorded-frame replay
  through the narrow parsers runs in normal tests (Track 1).
- Real tier: the opt-in probe test (Track 4), run when bumping
  `@openai/codex`.

## Implementation order

1. Track 1 chunk: extract the transport (no behavior change).
2. Track 1: schemas and the generated-type test.
3. Track 2: tracker.
4. Track 3: backend without sub-agents; switch the constructor at
   `claude-chat/core.ts:354`.
5. Track 3: tracker wired, child validation, per-thread usage, transport loss.
6. Track 4 first acceptance (closed tab, child finishes, status recorded).
7. Track 3: wake turn (kept by the developer, 2026-11-24).
8. Track 4: real-model test (its wake assertion only with step 7) and the
   test1 end-to-end.

## Rollout shape

Tests first per chunk. The SDK chat backend stays in the tree until step 8
passes, then is deleted in the same landing; no runtime switch. Dev boxes run
it on merge; production gets it with the normal deploy. A Codex chat in
production that misbehaves falls back to the failure frame, not a hang.

## Review adjudication

Round 1, codex gpt-6.2-astra, 2026-11-24 (answer in the worktree's
`scratch/cross-model/`). All twelve findings were checked against source or
probe logs; findings 2, 3, 5–12 are adopted as written above. Findings 1 and 4
(the wake turn) are adopted in part: the wake goes through the existing
fired-turn path, only when idle, and moves to the last chunk, after an
acceptance test that does not depend on it. Whether it ships is left to the
developer (Open design question 1).

Round 2, codex gpt-6.2-astra, 2026-11-24. Round-1 verdicts: 2, 5, 8, 10, 11
fixed; 3, 6, 9, 12 mostly fixed, remaining points adopted (process reaping
and unidentifiable lines in the loss path; the stall promise qualified;
images through `send` and the nonce in developer instructions; the type tier
rewritten); 1 and 4 partly fixed, now marked conditional and the busy case
stated in Walk 2; 7's delivery gap is fresh finding 1. Fresh findings 1–8
adopted: one owner for a child's terminal settle with validator feedback in
the next parent input; no drain onto a lost run; startup failure terminal;
late registration recorded with the end cause; direct parentage from the
spawn item; the acceptance test asserts the `background-task` reason; the
history wrapper keeps delete and the transport has two importers; bounded
stderr.

Round 3 (verification only), codex gpt-6.2-astra, 2026-11-24. Remaining gaps
adopted: the session's result-triggered drain skips a closed run; child
validation is keyed by turn with feedback installed before the settle; the
recorder reconciles a late child at actual close; the acceptance test asserts
`kept-work`; the startup-failure, nested-spawn and fake-clock tests are named;
the opening and Design qualify the wake; responses are matched by id; the
wake listener owns the pin; continuity is tested with a fact from the original
conversation; the upgrade check compares the consumed fields. Review ends
here; no rounds remain open.
