---
title: "Try TLA-ts: model check our TypeScript state machines for ordering bugs"
workstream: unattached
needs: [decision]
area: beebox
labels: [tests, external-tool]
discovered-by: Ian
---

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
