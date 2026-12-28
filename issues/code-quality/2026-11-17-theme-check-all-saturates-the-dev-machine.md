---
title: "bin/theme-check --all saturates the dev machine: one process chain per browser command, several sessions at once"
workstream: unattached
area: beebox
labels: [themes, theme-check, tours]
filed-by: agent
discovered-by: Ian
discovered-in: worktree-theme-check-gate — the developer reported the machine as slow during a theme-check --all run
---

A `bin/theme-check --all` run makes the whole dev machine slow while it runs.
Other sessions, the hourly full suite, and the desktop all compete with it.
The next theme workstream should take this up before it relies on
`--all` as a landing gate.

## Observed

2026-11-17, 12-core Mac. Load average 78 (one-minute) during a run in the
`theme-check-gate` worktree, about 7 minutes into the run. The run used at
least five browser sessions (`theme-check-<pid>-<id>-2` … `-5`). The default
for `--jobs` is 3 (`beebox/test/tours/theme-check.ts`), so the run had a
higher value.

Split by source at one sample (`ps`, CPU percent summed over processes):

| Source | CPU | Processes |
|---|---|---|
| theme-check-gate (tsx, node, agent-browser CLI) | ~167% | 26 |
| Chrome for Testing (agent-browser) | ~117% | 84 |
| full suite (scheduled, concurrent) | ~144% | 10 |

The full suite was a coincidence of schedule. The theme-check share was the
largest and the developer named it as the cause they noticed.

## Why each command is expensive

`BrowseSession.run` and `.eval` (`beebox/test/tours/tour-lib/browse.ts`) spawn
`bin/browse` for every command. Each command then starts this chain:

1. `bin/browse` (bash)
2. `tsx browse/src/cli.ts` (node, with a TypeScript transform at start-up)
3. `node …/agent-browser/bin/agent-browser.js`
4. the `agent-browser-darwin-arm64` native binary

A theme check sends many short commands per case (`wait`, `scrollintoview`,
`click`, `eval` for geometry and contrast, `screenshot`). Thus most of the CPU
goes to Node and tsx start-up, not to the browser work. The comment on
`runJobs` says "each browse call mostly waits"; that holds for the browser, not
for the process chain that sends each call.

## Directions

- Keep one long-lived client per session. Send commands to the agent-browser
  daemon directly from the tour process, or batch the commands for one step into
  one `bin/browse batch` call (`bin/browse --help`: "Execute multiple commands
  sequentially (args or stdin)").
- Choose the session count from machine load, not only from `--jobs`. For
  example, cap it from `os.availableParallelism()` and the current load
  average. `bin/host-pressure.ts` reads memory pressure only, not CPU load.
- Measure before and after: wall time and summed CPU seconds for one `--all`
  run at `--jobs 3`.

Related: `issues/code-quality/2026-08-09-test-suite-per-file-cost-floor.md`
(the same Node + tsx start-up cost, paid per test file).

## Measured 2026-11-22: the cost is the wrapper, not the daemon

From [research/opencode-browse-review.md](../../research/opencode-browse-review.md),
worktree-opencode-browse-research. 20 sequential commands (10 `snapshot -i`, 10
`eval document.title`) on one `test1` page, three runs:

| Mode | Wall (s) | Client CPU (s) |
|---|---|---|
| `bin/browse` | 10.6–11.0 | 11.2–11.3 |
| agent-browser native client, own session | 0.17–0.20 | 0.08–0.13 |

Daemon and Chrome CPU stayed under 0.4 s in both. One `bin/browse snapshot -i` spawns the
agent-browser client 10 times (`get url` ×4, `cookies set`, `wait`, `snapshot`, a ui-scan
`eval`, `get attr`, the runtime-lint drain `eval`); `bin/browse eval` spawns it 5 times.
Each spawn goes through `node agent-browser.js` before the native binary
(`browse/packages/agent-browser-typed/src/runner.ts`). Candidate cuts, cheapest first:
spawn the native binary directly; seed the cookie only on `open` or when it is near
expiry; fold the `get url` calls into one; send a step's commands as one `batch`.

## Per-command cost cut 2026-11-22 (plan:browse-per-command-cost)

Branch `worktree-opencode-browse-research`, not yet merged. `bin/browse` now runs
under plain `node` with a compile cache, spawns agent-browser's native client
directly on macOS, and reaps superseded daemons only when a command started a
new one.

| Run | Before | After |
|---|---|---|
| 20-command warm benchmark, client CPU | 11.2 s | ~1.9 s |
| `bin/theme-check --jobs 3` (default case, every screen), wall | 170 s | 93 s |
| same, client CPU (user+sys of the run and its children) | 208 s | 41 s |

Both theme-check runs reported the same 5 rule-coverage misses. Load average was
higher during the "before" run (15–25 against 7–15), so the wall-time figure is
loose; CPU is the firmer one. Not measured: `--all`, and Chrome's own CPU, which
this change does not touch. The session-count direction above is still open.
Running theme-check in this worktree needed a workaround:
[theme-check session socket path too long](../closed/bugs/2026-11-22-theme-check-session-socket-path-too-long.md).

## Two directions from OpenCode Browse (2026-11-22)

From [research/opencode-browse-review.md](../../research/opencode-browse-review.md);
the developer marked both worth pursuing.

- **Workers as tabs in one Chrome, not one Chrome per worker.** Browse runs one
  relay and one browser; each agent works in its own tabs. theme-check starts a
  daemon and a whole Chrome per session (84 Chrome processes for ~5 sessions in
  the observation above), and the per-command fix did not touch Chrome's share.
  Constraint: an agent-browser session has one active tab, and commands cannot
  name a tab per call (`agent-browser --help`: `tab [new|list|close|<n>]`,
  `--pin-tab` binds a session to its tab). So workers cannot share one session.
  Untested route: one Chrome with a remote-debugging port, N sessions attached
  with `--cdp`, each on its own `tab new` with `--pin-tab`. Check that emulation
  (viewport, color scheme) stays per tab, since theme-check sets the viewport.
- **One call per step, not one process per command.** Browse gives non-OpenCode
  clients an `execute` tool that runs a script of many actions inside the relay.
  The agent-browser analogue is `batch` (JSON on stdin, `--bail`, `--json`
  results in order). `BrowseSession` could send a step's commands as one
  `bin/browse batch`; bin/browse's own pre/post work (URL check, cookie, settle
  wait, drain) would then run once per batch, not per command.

## Outcome of the 2026-11-22 directions

From plan:theme-check-shared-browser-and-batch.

- **Workers as tabs/windows in one Chrome: tried and reverted.** No CPU or wall
  gain on theme-check (Chrome CPU is page rendering); it halved Chrome processes
  and cut peak Chrome memory from 4.2 GB to 2.9 GB at `--jobs 3`, but needed
  lifecycle machinery with several failure modes. Details in the plan's Outcome.
- **One call per step: shipped for the studio prologue** (251 → 209 calls in the
  default run, ~1% of CPU).
- **Where the cost is now:** `--all --jobs 3` on today's code (aborted after 50
  jobs by a `net::ERR_ADDRESS_INVALID` navigation error, 1128 s) used ~1.45 cores
  of Chrome and ~0.64 cores of client chain on a 12-core Mac. The saturation in
  the original observation came from the old per-command chain (~167% CPU) and
  more than 3 sessions. Session count from machine load looks unnecessary at
  `--jobs 3`; it would matter only for larger `--jobs`.

## Re-encounter 2026-12-21: `--all` does not finish

Four `--all` runs at the default `--jobs 3` in `worktree-chat-sender-label` each
exited 2. The first stopped during the contrast jobs with `CDP error
(Runtime.evaluate): Promise was collected` (load average above 200 from other
sessions). The other three finished all 50 contrast jobs and stopped in the
screen jobs: twice `theme studio did not render #bbx-theme-studio-scroll ...
within 30 seconds`, once `net::ERR_ADDRESS_INVALID`, the last at load averages
near 10. The cause is not established. A crash saves no `last-run.json`, so
`--failed` cannot resume. Running each catalog case as its own invocation
(`--system`, `--system-stock`, `--card`, `--card-stock`) completed all 25 with
no retry; rule coverage then has to be combined across the 25 outputs by hand.

## Re-encounter 2026-12-22 and 2026-12-24

Two more `--all` runs exited 2: one with `theme studio did not render` for the
last theme, which passed when run alone, and one with `net::ERR_ADDRESS_INVALID`.
One entry asks theme-check to retry a failed navigation.

- `focus-callouts-tab-arrows/20261222T215925Z-landed.md`
- `code-accounting-survey/20261224T024411Z-landed.md`

## Re-encounter 2026-12-26

`bug-burn-down/20261226T184212Z-landed.md`: one `--all` run crashed when the
display slept, a second ended on the studio render timeout after 14 minutes, and
a third was stopped by the boxholder. A crash also skips the rule-coverage report, the
summary and `last-run.json`, which come last; one real miss was found only by a
single-theme run. The entry asks for results saved per job, so that a crash can
resume, and for the coverage report before the long backdrop pass. A failed case
has been run again in a new session since 2026-12-26
([theme misses](../bugs/2026-12-21-theme-check-all-reports-misses-on-main-themes.md));
no full run has confirmed it.
