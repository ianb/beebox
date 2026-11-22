---
title: "theme-check: workers as tabs in one Chrome, and batched steps"
status: implemented
workstream: opencode-browse-research
issues:
  - ../../../issues/code-quality/2026-11-17-theme-check-all-saturates-the-dev-machine.md
---
# theme-check: workers as tabs in one Chrome, and batched steps

A `bin/theme-check` run starts one Chrome per worker session, and sends 251
separate `bin/browse` commands for the default case. Chrome is now ~70% of the
run's CPU. This plan lets worker sessions share one Chrome as tabs, and sends
theme-check's fixed command sequences as one `bin/browse batch` each.

**Issues addressed:** `issues/code-quality/2026-11-17-theme-check-all-saturates-the-dev-machine.md`
(the two directions added 2026-11-22: "Workers as tabs in one Chrome" and "One
call per step"). The third direction there, session count from machine load, is
not in this plan (see *NOT in scope*). Searched `bin/issues search --all` for
"shared chrome", "cdp", "batch", "tab per worker": no other match.

## Outcome (2026-11-22)

Track 3 shipped. Tracks 1 and 2 were built, measured, and reverted
(commits 799d3d05c and bcf8b699b, reverted in dd9a48f47 and 912fc2ca1).

- Workers sharing one Chrome saved no CPU on theme-check. Default case,
  `--jobs 3`, alternating runs: Chrome CPU 62–64 s shared against 62–70 s
  separate; wall 68–70 s against 68–69 s. The spike's 39% saving was Chrome
  start-up on short work; theme-check's Chrome CPU is page rendering, which
  sharing does not reduce. What it did save: Chrome processes 20 against 40, and
  peak Chrome memory 2.9 GB against 4.2 GB.
- It also needed a window per worker (a background tab is hidden and throttled:
  a 50 ms timer took 388 ms, runs were ~34% slower), the host's own profile on
  the URL query (agent-browser relaunched the host's Chrome otherwise), and a
  `close` fallback. Cross-model code review then found more: the host daemon's
  5-minute idle timeout ended the shared Chrome mid-`--all` (seen: the run failed
  after 12 jobs), a worker whose daemon idled out re-attached without its
  viewport, any launch-setting difference relaunched the host, and the `close`
  fallback could signal another process. Each fix added machinery for a
  memory-only gain, so the tracks were reverted.
- Track 3: 251 → 209 `bin/browse` calls in the default run. The `--all`
  before/after in *Rollout shape* was not run for Track 3 alone: it saves ~5 calls
  of ~25 per job, about 1% of a job's CPU, below run-to-run noise.

## Design

No design section: dev tooling only. theme-check's report and screenshots stay
the same.

## Smallest fix and budget

Smallest fix: Track 1 + Track 2 (shared Chrome). The spike measured Chrome CPU
25.7 s → 15.8 s for three workers doing the same work, with no wall-time cost.

Track 3 (batch) is separate and smaller per command, but theme-check spends
~30 s of client CPU on 251 commands per default run.

Estimate: source and tests ~350 changed lines (browse ~150, tour-lib ~60,
theme-check ~60, tests ~80), docs ~20, generated 0. Signature changes:
`BrowseSession` constructor gains an optional options object (callers:
`theme-check.ts:198`, `tour-lib/runner.ts:77`, `bin/smoke.ts:291`; only
theme-check passes it).

## Stated preferences this plan trades against

- Boxholder, 2026-11-22: "okay, tabs and execute sound good. I'm not that
  concerned about allowedOrigins." Both directions are in; no origin guards.
- `browse/src/launch-options.ts:45` refuses `--cdp`: "bin/browse drives its own
  local browser, and seeds it with the browse key". Track 1 keeps that: a worker
  attaches only to another session of the same worktree, named by session, never
  by URL. The caller never passes a CDP URL.
- Memory "Minimize invented concepts": one new flag, `--browser-of <session>`.
  No registry, no new daemon; the host is an ordinary session.
- `bin/process-cleanup.ts` must still see every process: issue
  `2026-08-14-hand-launched-chrome-for-testing-unreapable.md` (a hand-launched
  Chrome burned 21 h of CPU). The shared Chrome is the host session's
  agent-browser-launched Chrome, so reaping is unchanged.

## What already exists

- `bin/theme-check` default run, measured 2026-11-22 (load ~6): exit 0, 80 s
  wall; Chrome CPU ~71 s across 39 processes (3 sessions), client chain ~30 s
  (`/usr/bin/time` user+sys).
- 251 `bin/browse` invocations per default run (temporary counting line in
  `bin/browse`, removed): eval 110, screenshot 76, wait 26, scrollintoview 10,
  set 8, open 8, mouse 8, close 3, click 2.
- `beebox/test/tours/theme-check.ts:198` — `new BrowseSession(\`theme-check-${id}-${String(i + 1)}\`)`,
  one per worker; `:229` `await session.close()` in `finally`.
- `theme-check.ts:99-118` `openStudio`: `open`, then `wait --fn`, `wait .bbx-app-nav`,
  `wait <callout>`, `scrollintoview <callout>`, `mouse move 0 0`, `eval <marker>`,
  each its own call, each with its own error message.
- `tour-lib/contrast.ts:362-394` `auditContrast`: per scroll step `eval` (collect),
  `screenshot` to a temp file (read back with Sharp), `eval` (restore and mark).
  Then `theme-check.ts:138` takes a second `screenshot` per step for the report.
- `tour-lib/browse.ts:47-70` `BrowseSession.run` spawns `bin/browse --session <name> …`.
- `browse/src/cli.ts`: `batch` is not in `TARGET_COMMANDS`, `WAIT_BEFORE`, or the
  drain's `PAGE_COMMANDS` (`runtime-lint-drain.ts:20-24`), so it is a passthrough
  after the probe and cookie refresh.
- agent-browser 0.41.0, verified 2026-11-22:
  - `get cdp-url` prints the session's browser WebSocket URL
    (`ws://127.0.0.1:62618/devtools/browser/…`).
  - `AGENT_BROWSER_CDP=<url>` attaches a session to that browser (a session `c3`
    with only the env var read the host's tab: `"https://example.com/?host"`).
  - An attached session starts on the browser's active tab; `tab new` gives it
    its own; `AGENT_BROWSER_PIN_TAB` keeps it there (`--help` line 263/360).
  - `close` on an attached session leaves the host's Chrome running; `close` on
    the host session ends every Chrome process (`pgrep -f profiles/tchost` → 0).
  - `batch --json --bail` with JSON on stdin returns
    `[{command, error, result, success}, …]`, stops at the first failure, exits 1.
- Spike, 2026-11-22, raw agent-browser, three parallel workers (viewport, cookie,
  open studio, 8 × scroll eval + screenshot):

  | | Separate Chromes | One Chrome, 3 tabs |
  |---|---|---|
  | Wall | 8.3 s | 8.1 s |
  | Chrome CPU | 25.7 s, 38 processes | 15.8 s, 19 processes |
  | Per-worker viewport, URL, screenshot size | kept | kept |

  Background tabs in the shared headless Chrome rendered (screenshot read back).

## Prior art (external)

- OpenCode Browse: one relay, one browser, agent work in tabs; `execute` runs many
  actions in one call. `research/opencode-browse-review.md`. Adapted (the shape,
  not code); ACKNOWLEDGEMENTS entry in the landing commit.
- agent-browser `batch` and `--cdp` are upstream features; no external premise
  beyond the verified behavior above.

## Ontology

- **Host session** — an ordinary `bin/browse` session whose daemon launched the
  shared Chrome. Identified by its session name. Does no page work itself.
- **Worker session** — a `bin/browse` session started with `--browser-of <host>`:
  its daemon attaches to the host's Chrome over CDP and works in its own pinned
  tab. Identified by its own session name; has its own socket and pid file.
- **`--browser-of <session>`** — the new `bin/browse` flag. Names a host session
  of the same worktree. Not a URL, not a profile.
- **Batch** — `bin/browse batch --json --bail` with a JSON array of commands on
  stdin. Existing upstream command.

## Tracks / scope

### Track 1 — `bin/browse --browser-of <host>`

- **What:** a worker session attaches to its host session's Chrome in its own tab.
- **Why:** each session launching its own Chrome costs ~39% more Chrome CPU (spike).
- **Direction:** new module `browse/src/shared-browser.ts`. In `cli.ts`, after
  `--session` is hoisted: hoist `--browser-of <host>` (refuse it without
  `--session`). Both names go through `fitSessionName` before any comparison or
  pid lookup (a long worktree shortens them; review round 1). Refuse host = own
  session. Then:
  1. **Attach, only when the worker session has never started** (no
     `<worker>.pid` file; `close` removes it, a crash leaves it): require the host's
     daemon (`daemonRunning(socketDir, fittedHost)`), else
     `BrowseConfigError("--browser-of: session <host> is not running; open it first")`;
     read its URL with `run(["get", "cdp-url"], { env: { AGENT_BROWSER_SESSION: fittedHost } })`;
     accept only `ws://127.0.0.1:<port>/devtools/browser/…` or `ws://localhost:…`;
     run `tab new` with `AGENT_BROWSER_CDP` and `AGENT_BROWSER_PIN_TAB=1` before any
     other call (the probe included), so the worker's first bound tab is its own.
  2. **Every later command:** no lookup and no CDP env. Verified 2026-11-22: after
     attach, `eval location.href` with no env returned the worker's tab
     (`"https://example.com/?worker"`), the worker's pid file was unchanged, and no
     second Chrome started.
  3. **A worker never re-attaches:** if `<worker>.pid` exists but names a dead
     process, fail before any page work with `--browser-of: session <worker> lost
     its shared browser (its daemon exited)`; a fresh tab would have no viewport
     and could pass as the job's screen (review round 2). If the `daemonPid` read
     before a command differs from the one after (reap.ts already reads both), the
     daemon was replaced and launched its own Chrome: fail with the same message.
  4. **`close` for a worker:** plain `close` (disconnect), with no host lookup, so
     shutdown works after the host is gone. Its tab stays in the host's Chrome
     until the host closes; theme-check closes the host at the end of the run.
  The host's profile carries the browse-key cookie; the cookie step runs as for
  any session.
- **Vocabulary lock-ins:** `--browser-of`.
- **Depends on:** verified facts in *What already exists*; `run` accepts `env`
  (`runner.ts` `RunOptions.env`). `tab close` + `close` on a pinned worker, run
  2026-11-22: worker 1's page left `/json/list`, worker 2 still read
  `"https://example.com/?w=2"`. Each attach leaves one extra `about:blank` page in
  the host's Chrome; the host's `close` ends them with the browser.
- **First chunk:** the module, the flag, unit tests for the pure parts (argument
  hoisting, URL check), and a manual two-worker run.

### Track 2 — theme-check uses one host per run

- **What:** `runJobs` opens a host session, workers use `--browser-of` it.
- **Direction:** `BrowseSession` constructor gains `{ browserOf?: string }`; when
  set, `spawnArgs` adds `--browser-of <host>`. Use the shared browser only when
  `Math.min(workers, jobs.length) > 1`. `runJobs`: before workers start,
  `host = new BrowseSession(\`theme-check-${id}-host\`)`, `await host.open("about:blank", { noWait: true })`;
  workers pass `{ browserOf: host.session }`; after `Promise.allSettled`, close
  the host in a `finally` (workers already closed in theme-check's own `finally`).
  Also: take the job index once at dequeue (`const index = next++`) and build the
  marker from it, not from the shared `next` after awaits (review round 1: two
  workers could build the same marker).
- **Depends on:** `theme-check.ts:192-235` (`runJobs`), `tour-lib/browse.ts:43`
  (`spawnArgs`). theme-check sets no colour scheme or other per-browser emulation;
  it sets the viewport per worker (`:205`), which the spike showed stays per tab.
- **First chunk:** the change; one default run with the sampler: Chrome processes
  and CPU, report unchanged apart from run ids.

### Track 3 — batched steps in theme-check

- **What:** `BrowseSession.batch(commands)`, and theme-check's fixed sequences use it.
- **Direction:** `batch(commands: readonly (readonly string[])[]): Promise<BatchResult[]>`
  spawns `bin/browse batch --json --bail` with the JSON on stdin; on a failed
  entry it throws `BrowseError` naming that command and its error. Use it in:
  - `openStudio`: the six calls after `open` become one batch; the failing
    index picks the existing error message.
  Contrast captures stay on the existing screenshot path: the wrapper's settle
  wait and capture timeout guard them, and `restoreAndMarkScript` does not wait
  for the app to settle (review round 1).
  On a failed entry, `--bail` exits 1 with the results on stdout, so
  `BrowseSession.run` rejects first: `batch` decodes the stdout carried on the
  `BrowseError` too, only to add the failed entry's command and error to the
  thrown error. A rejected `run` always stays rejected, even when stdout decodes
  as all-successful entries (a wrapper failure after upstream finished, such as a
  lost shared browser); missing or malformed stdout keeps the original error.
- **Depends on:** `batch` output shape (verified above). theme-check reads no
  `.png.json` sidecar: searched `theme-check*.ts` and `tour-lib/contrast*.ts` for
  `sidecar` and `.png.json`, no hits.
- **First chunk:** `batch` + `openStudio`, with a test that a failure in the middle
  of the prologue keeps the navigation-specific message; measure the call count.

## Could this be simpler?

Simplest: Track 2 without Track 1 — theme-check calls raw agent-browser with
`--cdp`. It fails on worktree isolation (the wrapper's key seeding and URL rewrite
are lost) and on `launch-options.ts:45`'s rule. The flag keeps the wrapper's
contract and costs one small module.

Track 3 could be skipped: Chrome is the larger cost, and with contrast captures
left alone it saves 40 of 251 calls in the default run (5 per studio open). It
stays because it is one small method and the prologue runs once per job, so the
saving scales with `--all`.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| Host not running when a worker starts | Planned | `BrowseConfigError` | Clear |
| Worker daemon replaced mid-run (would launch its own Chrome) | Planned (pure check) | Fails the command | Clear |
| Host gone when a worker closes | Planned | `close` needs no host | Clear |
| Worker daemon died between jobs | Planned (pure check) | Fails before page work; never re-attaches | Clear |
| Batch stdout all-success but wrapper exits non-zero | Planned | Stays rejected | Clear |
| Host Chrome dies mid-run | No | Worker commands fail (CDP closed) → theme-check error | Clear |
| `get cdp-url` returns a non-local URL | Planned (pure URL check) | Refused | Clear |
| Worker's tab closed by something else | No | `--pin-tab` → `tab_gone` error | Clear |
| Worker tabs left open (workers only disconnect) | No | Host `close` ends Chrome; reaper as today | Silent until host closes |
| A batch entry fails | Planned | `BrowseError` with that command | Clear |

## Agent-flow / user-flow edge cases

Walk — `bin/theme-check --jobs 3`:
1. `runJobs` opens host `theme-check-<id>-host` (`about:blank`): its daemon
   launches Chrome under `profiles/<host>`.
2. Worker 1's first call: `bin/browse --session …-1 --browser-of …-host set viewport …`
   → cli.ts: host running → `get cdp-url` → env set → worker daemon not running →
   `tab new` → probe → cookie → `set viewport`.
3. Workers run jobs in their own tabs.
4. Each worker's `finally`: `close` (disconnect; its tab stays until step 5).
5. `runJobs` `finally`: host `close` → Chrome exits; reap on `close` as today.

- Two agents in one session: unchanged.
- Stored state that never clears: none added (tab ids live in upstream's session files).
- Transition state: none; the flag is opt-in, only theme-check passes it.

## NOT in scope

- Session count from machine load (the issue's third direction): deferred, not dropped; measure this plan first, then decide its shape. The issue keeps it open.
- Tours and smoke: they use one session per viewport; adopt later if useful.
- A general `execute`-style script tool in bin/browse: `batch` covers theme-check.

## Open design questions

None.

## Knowledge audits

No agent-facing concept. `--browser-of` is documented in `browse/README.md`.

## What will hold this after it ships

Unit tests in `browse/test` for the pure parts (flag hoisting and refusals, URL
check). theme-check itself is the integration check; run it once per track.

## Implementation order

1. Track 1. Commit.
2. Track 2. Measure. Commit.
3. Track 3. Measure. Commit.
4. Append results to the issue.

## Rollout shape

Done when browse tests, typecheck, and lint pass, and a before/after of
`bin/theme-check --all --jobs 3` (the issue's gate) shows: the same per-job
results and miss lines, one Chrome process tree during the run, and wall time,
client CPU, and Chrome CPU for each. A two-worker manual check confirms distinct
URLs and viewport sizes per worker. No data migration.
