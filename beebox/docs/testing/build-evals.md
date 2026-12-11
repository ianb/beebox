# Build evals

A build eval answers one question: can a box agent that knows only the box's
guidance build a working system from a person's plain request? A
[knowledge audit](knowledge-audits.md) asks what the agent knows; a build eval
runs what it built.

The harness is `src/dev/build-eval/`. Each run has two phases:

1. **Build.** Start the scenario's fixture site on an ephemeral
   `127.0.0.1` port. Copy the given box to a temporary directory, remove
   every existing source (its card, its `.attach` store and its `source-*`
   schedule card, so the builder has no example to copy) and commit. Write
   and commit `_config/procedures/build-eval.procedure.card`, one agent step
   that gets the person's request verbatim with `max-turns: 100`, and run
   `bbx procedure run build-eval`. This is a real model call and takes
   several minutes.
2. **Check.** On a second copy of the built box, with no agent, run each
   step: change the site, tick the schedule cards the build added
   (`bbx tick --script <card> --force`, at the step's box time), and compare
   new notices, files, `bbx source status` and the site's request log with
   the step's expectations.

Every `bbx` child runs with `BBX_NOTIFY_FAKE=1` and without
`BBX_NOTIFY_DRY_RUN`, so a notice is written to
`.beebox/notifications.jsonl` and never sent. The harness never runs
`bbx source start`: a source the builder left `operating: building` is
reported on its own line, and its watches only print, so its notice checks
fail. That is the result.

## Commands

From `beebox/`:

```bash
pnpm build-eval list
pnpm build-eval run campsite --box ~/src/box-worktrees/<worktree>/test1 [--runs 3] [--keep] [--out <dir>]
pnpm build-eval check campsite --built <built box>
```

`check` reruns only the check phase against a copy of a box built earlier
(`run --keep` prints its path). It serves the site on the port named in that
box's build procedure, so checks can be developed without paying for a
build. The box's source stores are whatever that box last held.

Output goes to `src/dev/reports/build-eval/` (gitignored): per run,
`result.json`, `build.log`, `ticks.log` and `requests.log`. The table names
the build's outcome (finished, or cut off at the turn limit), the turns
used, engine files the builder read under `node_modules/beebox/dist` or
`src`, the sources and schedule cards it added, and each step with its
evidence. The command exits nonzero when a step failed.

## Scenarios

A scenario is a module in `src/dev/build-eval/scenarios/`, listed in
`scenarios.ts`; the types are in `scenario.ts`. It gives the request as a
function of the site's base URL (the person's words, no hints), the site's
starting files (and, for a query API, a handler), and the steps.

The harness cannot know the card names the builder chooses. A step ticks
`sources` (every added schedule card whose `runs:` holds `bbx source run`),
`watches` (every other added card) or `all` (sources, then watches), each in
name order. A one-time card (`at:`) is never forced. A step with
`due: true` ticks as the scheduler would, so a card past its `until` does
not run.

Step times are offsets from the start of the check phase (`+35m`), so a
scenario works on any date and every tick comes after the box copy was made,
which a new watch needs. Box time reaches the engine only: a trick that
reads the wall clock does not see it. To show that time has passed for such
a check, change a date on the site, as `permits` does.
