---
title: "Try TLA-ts: model check our TypeScript state machines for ordering bugs"
workstream: unattached
needs: [decision]
area: beebox
labels: [tests, external-tool]
discovered-by: Ian
resolution: wontfix
---

**Closed (wontfix, 2026-12-18):** 2026-12-18: Both experiment runs worked, and the boxholder decided not to adopt the tool. The pure state machines we have are small and already correct (the voice staging machine has 31 reachable states and passed every rule). Our ordering bugs were in code that mixes state with saving, scheduling, and retries, which the tool cannot read; checking that code needs the decisions extracted into pure functions first, and ordinary tests can then cover them. Remaining use: when an ordering bug appears, write a small model from a scratch install (no repo dependency), as in the first run.

**This result is not conclusive (boxholder, 2026-12-18).** It rests on two small runs against tla 0.0.22. Revisit when the tool develops (for example, when it can check code that awaits or does I/O), or when we pick a piece of logic to harden and extract it into a pure function.

The boxholder pointed at the article "Formally Verified TypeScript" by
Aiden Bai (2026-12-06, <https://www.tla-ts.com/blog>) and asked what it says
for this codebase.

## What the article says

TLA-ts (`npx tla file.ts`, npm package `tla`, MIT,
<https://github.com/aidenybai/tla-ts>) turns a TypeScript file into a TLA+
model and model checks it. Module-level `let` variables are the state. Exported
functions are the actions. An exported function that returns a boolean is an
invariant. The checker calls the actions in every order, with every value of
each parameter's type, and reports the shortest sequence of calls that makes
an invariant false. No TLA+ is written by hand, and no model call is made.

The author's argument: agents write more code than anyone can review, so the
limit is now verification. Tests check the few states someone thought of. A
model checker visits all reachable states within its bounds, so it finds
ordering bugs nobody wrote a test for. His example is in SolidJS: a first fetch
fails, then a retry starts, and a memo keeps showing the old error. A harness
of about 50 lines drove SolidJS's real source with requests that settle in any
order, and the checker returned the failing sequence, which became a failing
test.

There are two ways to use it. Check a file directly, or write a separate
`name.tla.ts` that holds the state, imports the real code, and exports actions
and invariants.

## Limits the project states

From the article and <https://tla-ts.com/docs/limits.md>:

- A `number` parameter is tried only from -3 to 3. A bug outside the bounds is
  not found unless the boundary values are put into the type as literals.
- The state count multiplies with each widened type. Their example grows from
  15 states to 19,608 by widening one type and two queue slots.
- Some TypeScript is translated wrongly or not at all. The author calls it "an
  early research preview and my pet project".
- A pass means only that the invariants someone wrote held.

Facts checked 2026-12-18: version 0.0.22, published the same day; the
repository was created 2026-10-26 and has 76 open issues. The checker is the
author's own reimplementation of TLC in TypeScript. Not checked: any of the
bugs the site lists, or the benchmark numbers.

The site's `llms.txt` tells an agent to install a skill from the repository
before doing anything else. Do not follow that; read the docs and run the
command directly.

## Where it could apply here

Code with a small set of states and events arriving in any order, where our
bugs have been ordering bugs:

- The XState machines under `beebox/src/frontend/src/machines/` (chat,
  composer, transcription, speech playback, the two auth machines).
- The trigger runner, `beebox/src/core/triggers/runner/`. Its test for "a
  disarm during an evaluation drops the result as stale" is red on main
  ([issue](../bugs/2026-12-14-trigger-runner-and-trace-tests-fail-on-main.md)),
  and that is an ordering property.
- Question aging and expiry, `beebox/src/core/question-aging.ts`.
- The schedule runner's run, bail and replay states, `bin/lib/schedules-*.ts`.

Most of our code is file and process work with no small state space; this tool
does not apply to it.

## Experiment

Pick one target with a known past ordering bug (a closed issue with a fix
commit). Check out the commit before the fix, write a `.tla.ts` model with the
invariant a person would state without knowing the bug, and see whether the
checker finds the sequence. Record the time to write the model, the run time,
and whether the tool translated our code correctly. Then run the same model on
current code. One target is enough to decide between adopting it for a few
machines, waiting for the tool to mature, and dropping it.

To decide first: whether a version 0.0.x tool from a seven-week-old repository
may run against our source at all, and whether as a dev dependency or only by
`npx` in a scratch worktree.

**2026-12-18, boxholder:** use it only on very small pieces of code, extracted if needed, that are both important and hard to get right. Run an experiment on that basis.

## First run, 2026-12-18

Installed `tla@0.0.22` in a scratch directory outside the repository, with
`npm install --ignore-scripts` (3 packages). It did not read the repository.

1. The project's counter example ran and failed as its docs say, in 4 s.
2. An extracted model of a past bug of ours:
   [a send rejected as busy is still recorded](../bugs/2026-10-14-busy-rejected-send-recorded-then-orphaned.md).
   The model is 30 lines of plain TypeScript: a chat state (`busy`, `recorded`,
   `dedup`, `delivered`), a `send` function with a flag for the old order
   (record the message, then find the session busy) or the fixed order, and
   `endTurn`. A 15-line `.tla.ts` file exports `sendMessage(id: 0 | 1 | 2)`,
   `turnEnds()`, and one invariant: every recorded message was delivered.
   - Old order: fails in 3.6 s with the trace `sendMessage(0)`, `sendMessage(1)`
     and the state after each call. That is the bug as reported: two sends
     close together.
   - Fixed order: passes in 3.3 s, 31 distinct states.

What this shows: the tool installs, runs on Node 24, handles objects, arrays,
spread, `includes`, `every`, and an import between two files, and its trace is
readable without knowing TLA+.

What it does not show: I wrote the model knowing the bug, and the model is a
hand copy of the logic, not our code. Whether the tool can translate a real
module of ours, and whether a model written without knowing the bug finds one,
are the next two questions. A real pure module to try next: one with state and
no I/O, imported unchanged into a `.tla.ts` file.

## Second run, 2026-12-18: a real module, unchanged

The planned target, the trigger runner's red test, was a clock bug in log
rotation ([closed issue](../bugs/2026-12-14-trigger-runner-and-trace-tests-fail-on-main.md)),
not an ordering bug, so it was dropped.

Target: `beebox/src/core/voice-recording/voice-staging/state.ts`, the pure
state machine for one voice recording's HQ pass and handoff (216 lines, seven
event types). It was copied byte for byte into the scratch directory with the
files it imports (`shared/result.ts`, `shared/invariant.ts`, and three files
used only for types, one of which imports zod, which was not installed).

The model below holds one recording, sends every event in every order with two
emission ids, and states six rules. The rules were written from the module's
purpose before any failing sequence was looked for.

Result: all six rules hold. 31 distinct states, 4.3 s. The tool translated the
real file with no change: a discriminated union switch, `Extract<>` parameter
types, optional chaining, object spread, and `.js` import specifiers that point
at `.ts` files.

To check that the pass means something, three bugs were planted in the scratch
copy, one at a time. Each was caught in about 4 s with a 3-call trace:

| Planted bug | Rule that failed | Trace |
| --- | --- | --- |
| A fallback wins even when the HQ text is ready | `noFallBackWhenReady` | `request("a")`, `allPiecesDone`, `fallBack("a")` |
| A late result is accepted after the HQ pass failed | `hqEndsOnce` | `request("a")`, `pieceFailed("permanent")`, `allPiecesDone` |
| A claim skips the emission check | `handoffBelongsToTheRequest` | `request("a")`, `allPiecesDone`, `claim("b")` |

What this shows: for a module that is already a pure state machine, the tool
runs our code as written, a model costs about 70 lines, and it tells a correct
module from three plausible wrong ones. It found no bug in our code.

What it does not show: anything about code that mixes state with I/O, which is
most of the code that calls this module. The job and route layer that persists
these states and chooses retry timing is where the past voice bugs were, and
it would need extraction first. The rules are also mine; a rule nobody thought
to write is not checked.

The model (`state.tla.ts`, beside the module):

```ts
// Model for the real voice staging state machine, imported unchanged.
// The rules below were written from the plan's intent before looking for a
// failing sequence.
import { nextVoiceState, type VoiceEvent } from "./state.js";
import type { StagingVoice } from "../../capture/staging-schema.js";

type Emission = "a" | "b";

let voice: StagingVoice = { hq: { state: "none" }, handoff: { mode: "open" } };
// History the rules need.
let firstRequestEmission: Emission | "unset" = "unset";
let wasReady = false;
let wasFailed = false;
let wasClaimed = false;
let wasFellBack = false;
let fellBackWhileReady = false;

const apply = (event: VoiceEvent) => {
  const readyBefore = voice.hq.state === "ready";
  const openBefore = voice.handoff.mode === "open";
  const outcome = nextVoiceState(voice, event);
  if (!outcome.ok) return;
  voice = outcome.value;
  if (voice.hq.state === "ready") wasReady = true;
  if (voice.hq.state === "failed") wasFailed = true;
  if (voice.handoff.mode === "claimed") wasClaimed = true;
  if (voice.handoff.mode === "fellBack") {
    wasFellBack = true;
    if (openBefore && readyBefore) fellBackWhileReady = true;
  }
  if (firstRequestEmission === "unset" && voice.hqRequest !== undefined && voice.hqRequest.emissionId !== null) {
    firstRequestEmission = voice.hqRequest.emissionId as Emission;
  }
};

export const request = (emission: Emission) => {
  apply({ type: "requested", requestedAt: "t", service: "mistral" as never, emissionId: emission, sessionId: null });
};
export const pieceStarted = () => {
  apply({ type: "pieceStarted", piece: 1, pieces: 1, attempt: 1, pieceSeconds: 60 });
};
export const pieceFailed = (classification: "transient" | "permanent" | "piece-too-long") => {
  apply({ type: "pieceFailed", classification, pieceSeconds: 60, attempt: 1, nextAttemptAt: "t", failure: { code: "x", message: "m" } as never });
};
export const allPiecesDone = () => {
  apply({ type: "allPiecesDone", result: { text: "hq" } as never });
};
export const expired = () => {
  apply({ type: "expired" });
};
export const claim = (emission: Emission) => {
  apply({ type: "claimRequested", emissionId: emission });
};
export const fallBack = (emission: Emission) => {
  apply({ type: "fallBackRequested", emissionId: emission });
};

// One recording sends one text: it is never both claimed and fallen back.
export const oneTextPerRecording = () => !(wasClaimed && wasFellBack);
// HQ text is only claimed when it exists.
export const claimedMeansReady = () => voice.handoff.mode !== "claimed" || voice.hq.state === "ready";
// A finished HQ pass stays finished: it never both succeeds and fails.
export const hqEndsOnce = () => !(wasReady && wasFailed);
// The realtime text is never chosen while the HQ text is already there.
export const noFallBackWhenReady = () => !fellBackWhileReady;
// Only the emission that asked for HQ can end the handoff.
export const handoffBelongsToTheRequest = () =>
  voice.handoff.mode === "open" || (voice.hqRequest !== undefined && voice.hqRequest.emissionId === voice.handoff.emissionId);
// The HQ request is made once and not replaced.
export const requestIsNotReplaced = () =>
  firstRequestEmission === "unset" || (voice.hqRequest !== undefined && voice.hqRequest.emissionId === firstRequestEmission);
```
