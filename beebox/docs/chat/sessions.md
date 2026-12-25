# Chat sessions

The backend session lifecycle: phases, the queue-and-drain contract, and the
run plumbing.

## What it is

The backend chat run is a long-lived SDK conversation wrapped by one class:

- **`ChatSession`** (`src/core/chat/session/run/core.ts`) — whole-box interactive chat.
  Queues messages that arrive mid-turn and drains them into the next turn.

It drives its SDK run through a lifecycle modelled as a discriminated union in
`src/core/chat/session/run/lifecycle.ts`, and adapts raw SDK messages through
the shared adapter (`adaptSdkMessage` in `src/core/chat/session/messages.ts`).
This page is the backend
counterpart to the [composer](composer.md) machine docs — the park/drain/evict/queue
contract the backend previously left implicit.

## Phases

```
                 send()                    backend.start()
      idle ───────────────▶ starting ─────────────────────▶ ready
       ▲                                                    │   ▲
       │ run ended (close handler)                   send() │   │ result
       │                                                    ▼   │
       ├──────────────◀──────────── stopping ◀── stop() ── streaming
       │                                │
       └────────◀───────────────────────┘  run ended
```

| Phase | Meaning | `isRunning()` | `isBusy()` |
|-------|---------|:---:|:---:|
| `idle` | no SDK run; start state and where every run ends | no | no |
| `starting` | `startRun()` in flight (docs refresh, lock, spawn); no run handle yet | no | yes |
| `ready` | run open and idle, waiting for the next turn | yes | no |
| `streaming` | a turn is in flight | yes | yes |
| `stopping` | a graceful `stop()` closed the run; close handler will not drain | yes | `wasBusy` |

The legal edges live in one table (`isLegalChatPhaseTransition`); every write
site goes through `nextLifecycle`, which throws an `InvariantError` on an illegal
move (a caller bug over internal state — not a degradable condition).

## The contract

- **Queue / drain (ChatSession).** A `send()` while `streaming` — or while a run
  is `starting` — is not accepted (`isBusy()` → `true`); callers `enqueue()`
  instead. When the turn's `result` lands (`streaming → ready`) the queue drains
  into the next turn. Queuing during `starting` matters for concurrency: a second
  request arriving mid-`startRun` has no open run to send onto, so it enqueues
  and rides the starting run's first turn rather than racing a second run.
  If the run dies unexpectedly with a non-empty queue, the close handler starts
  a fresh run and drains into it — so a wedged run doesn't lose queued messages.
- **Stop vs restart.** `stop()` moves to `stopping` and clears the queue; the
  close handler reads that phase as the intentional-stop signal and does **not**
  drain. `restart()` leaves the phase as-is and just closes the run, so the same
  close handler **does** drain the queue into a fresh run — the wedged-session
  recovery path. `resetSession()` is `stop()` plus clearing the saved session id.
- **Leftovers.** After a finished turn's "done", Bee Box commits the files the turn changed with `Edit` or `Write` and left uncommitted (`run/leftovers.ts`; Claude chats only). It commits a file only when those edits account for its whole difference from `HEAD`; any other text in the file leaves it alone. The commit carries `Commit-Source: chat-fallback`. A file that is left, a refused commit, and a stopped turn's files are named once to the agent, in an `<uncommitted>` element of a later turn's `<chat-app>` snapshot; the list waits in the turn marker (`turn-marker.ts`). Files changed by a shell command or a subagent are not covered.
- **Evict.** Registry eviction calls `stop()`. The sweep and the live cap skip a chat with a live background task until its run has been quiet for four hours (`run/live-tasks.ts`). A stop or restart with tasks still live ends the process (`abort()`), because a subagent on closed input gets its Bash calls refused in a user's name; the CLI tells the next turn the task did not finish. Box maintenance never closes a run that has live background tasks, stalled or not: a deferrable owner (the hourly migration sweep, an upgrade, a backup) times out its drain and defers. A deployment or development reload ends such a run after a minute (`endsBackgroundTasksAt` on the phase record) and the next turn says why. While a run has live tasks the session keeps a record under `.beebox/chat-run-ended/`; every server-initiated end (maintenance, shutdown, hung eviction, a restart or model change) stamps a cause, the close handler stamps "ended on its own", and an unstamped record from an earlier server process means that server crashed or was killed. The next turn reads it as a `<run-ended>` element in its `<chat-app>` snapshot (`ended-note.ts`, [plan](../implemented-plans/chat-termination-notes.md)). Docs refresh is ordinary box work and never closes the box ([plan](../implemented-plans/maintenance-live-tasks.md)).
- **The busy-flip ordering.** On `result`, the phase advances to `ready`
  (`isBusy()` → `false`) **before** `<chat-app>` feature deltas are applied, so a
  `features-changed` listener can call `setFeature()` without hitting the
  in-flight guard. `afterTurnResult` encodes this.
- **Close-window race.** `run.closed` flips and the consume loop's `finally`
  both fire when the message iterator ends. `startRun()` only starts from `idle`;
  during the brief window where the handle is closed but the phase hasn't reached
  `idle`, a `send()` returns `false`/rejects rather than racing a second run onto
  the session.

## Run plumbing

`ChatSession` drives each SDK run through `pumpSessionRun`
(`src/core/chat/session/run/consume.ts`). It wraps the `pumpChatRun` skeleton:
iterate the run's messages, adapt each with `adaptBackendMessage`
(`src/core/chat/session/messages.ts`), hand it to the session, report iterator
errors, and tear down in a `finally`. The per-message body holds `result` until
the transcript is flushed, records turn markers, and drains the queue.

A second class, `ChatThreadSession`, served external chat threads. The Telegram
removal (`da6d70df9`) deleted it; the
[shared-core issue](../../../issues/closed/code-quality/2026-07-06-chat-session-shared-core.md)
records the history.
