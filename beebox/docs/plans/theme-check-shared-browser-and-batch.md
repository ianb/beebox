---
title: "theme-check: workers as tabs in one Chrome, and batched steps"
status: draft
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
  `--session`, and refuse host = own session). Then:
  1. Require the host's daemon to be running (`daemonRunning(socketDir, host)`);
     else `BrowseConfigError("--browser-of: session <host> is not running; open it first")`.
  2. Read its URL: `run(["get", "cdp-url"], { env: { AGENT_BROWSER_SESSION: host } })`.
     Accept only `ws://127.0.0.1:<port>/devtools/browser/…` or `ws://localhost…`.
  3. Set `AGENT_BROWSER_CDP` and `AGENT_BROWSER_PIN_TAB=1` for every child.
  4. If the worker's own daemon is not running, run `tab new` before anything
     else (the probe included), so its first bound tab is its own.
  5. On `close` for a worker: `tab close` first (its pinned tab), then `close`.
  The host's profile carries the browse-key cookie; the cookie step runs as for
  any session (cookies are per profile, so workers share it).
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
  set, `spawnArgs` adds `--browser-of <host>`. `runJobs`: before workers start,
  `host = new BrowseSession(\`theme-check-${id}-host\`)`, `await host.open("about:blank", { noWait: true })`;
  workers pass `{ browserOf: host.session }`; after `Promise.allSettled`, close
  the host in a `finally` (workers already closed in theme-check's own `finally`).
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
  - The report screenshot after each contrast step joins the step's restore
    `eval` (`contrast.ts:390`) only if that does not change `auditContrast`'s
    contract; otherwise leave contrast steps alone. Decide in the chunk by reading
    `restoreAndMarkScript` and the report screenshot order.
  Batched commands skip bin/browse's per-command work (settle wait, sidecar,
  drain). theme-check reads neither sidecars nor runtime-lint lines; it waits for
  the page itself.
- **Depends on:** `batch` output shape (verified above). theme-check reads no
  `.png.json` sidecar: searched `theme-check*.ts` and `tour-lib/contrast*.ts` for
  `sidecar` and `.png.json`, no hits.
- **First chunk:** `batch` + `openStudio`; measure the call count again.

## Could this be simpler?

Simplest: Track 2 without Track 1 — theme-check calls raw agent-browser with
`--cdp`. It fails on worktree isolation (the wrapper's key seeding and URL rewrite
are lost) and on `launch-options.ts:45`'s rule. The flag keeps the wrapper's
contract and costs one small module.

Track 3 could be skipped: Chrome is the larger cost. It stays because 251 calls
at ~0.12 s CPU each is ~30 s, and `openStudio` alone is 6 of every 7-call job
prologue.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| Host not running when a worker starts | Planned | `BrowseConfigError` | Clear |
| Host Chrome dies mid-run | No | Worker commands fail (CDP closed) → theme-check error | Clear |
| `get cdp-url` returns a non-local URL | Planned (pure URL check) | Refused | Clear |
| Worker's tab closed by something else | No | `--pin-tab` → `tab_gone` error | Clear |
| Worker tabs left open after a crash | No | Host `close` ends Chrome; reaper as today | Silent until host closes |
| A batch entry fails | Planned | `BrowseError` with that command | Clear |

## Agent-flow / user-flow edge cases

Walk — `bin/theme-check --jobs 3`:
1. `runJobs` opens host `theme-check-<id>-host` (`about:blank`): its daemon
   launches Chrome under `profiles/<host>`.
2. Worker 1's first call: `bin/browse --session …-1 --browser-of …-host set viewport …`
   → cli.ts: host running → `get cdp-url` → env set → worker daemon not running →
   `tab new` → probe → cookie → `set viewport`.
3. Workers run jobs in their own tabs.
4. Each worker's `finally`: `close` → `tab close`, `close` (disconnect).
5. `runJobs` `finally`: host `close` → Chrome exits; reap on `close` as today.

- Two agents in one session: unchanged.
- Stored state that never clears: none added (tab ids live in upstream's session files).
- Transition state: none; the flag is opt-in, only theme-check passes it.

## NOT in scope

- Session count from machine load (the issue's third direction): not endorsed yet; revisit after measuring this.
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

Done when browse tests, typecheck, and lint pass; `bin/theme-check --jobs 3` exits
with the same miss lines as the run before the change; the sampler shows one
Chrome process tree; Chrome CPU and the call count are reported before and after.
