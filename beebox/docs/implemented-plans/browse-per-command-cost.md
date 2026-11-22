---
title: "bin/browse per-command cost"
status: implemented
workstream: opencode-browse-research
issues:
  - ../../../issues/code-quality/2026-11-17-theme-check-all-saturates-the-dev-machine.md
---
# bin/browse per-command cost

Each `bin/browse` command costs about 0.5 s of CPU. A native agent-browser client
call costs about 10 ms. This plan removes most of the difference without changing
what a `bin/browse` command does for its caller.

**Issues addressed:** `issues/code-quality/2026-11-17-theme-check-all-saturates-the-dev-machine.md`
(the per-command half; the session-count half stays open). Related, not resolved:
`issues/code-quality/2026-10-31-browse-runner-has-no-fake-upstream-or-trace.md`
(Track 1 adds the trace half), `issues/code-quality/2026-08-09-test-suite-per-file-cost-floor.md`
(same tsx start-up cost, different caller). Searched `bin/issues search --all` for
"browse slow", "agent-browser spawn", "tsx startup".

## Design

No design section: dev tooling only. The output of every `bin/browse` command stays
the same, with one deliberate exception: a native client ended by a signal now reports
the signal (exit 128+n from `runPassthrough`, a rejection from `run`). Through the shim,
a signal to the native child made the shim exit 0 (`agent-browser.js` forwards
`code ?? 0`), so a killed `screenshot` looked like success.

## Smallest fix and budget

Smallest fix: Track 1 alone (spawn the native client, not the `node` shim). It saves
~40 ms × 5–10 calls per command and touches one function.

Chosen design: two tracks, which remove the two costs the boxholder named. Benchmark
after each.

Estimate: source and tests ~300 changed lines (about 120 of them mechanical `.js` →
`.ts` import specifiers), authored docs ~30, generated 0. Signature changes:
`resolveBinary()` (1 caller file, `runner.ts`).

## Stated preferences this plan trades against

- Root `AGENTS.md`: "Write code in TypeScript; a `.js` or `.mjs` file is only a thin
  loader for TypeScript." Node's built-in type stripping keeps the source the only
  artifact. A bundle (the `beebox/bin/bbx` precedent) would add a generated file and
  a staleness check.
- Boxholder, 2026-11-22: "catching a key removed from .env quickly is not necessary."
  Not needed after review: per-command cookie seeding stays, because with the native
  client it costs one ~10 ms call, and a stamp would change the exported-key override
  contract (`bin/browse:56`, "An already-exported value wins over the file").
- Boxholder, 2026-11-22: "We can use a different wrapper than node if it helps."
  Measured: it does not help enough to pay for a rewrite (see *Could this be simpler?*).
- Memory: bias toward strict; fail closed. The native fast path is used only when the
  file is executable; every other case goes through upstream's shim, unchanged.

## What already exists

- `bin/browse:126` — `exec "$TSX" "$REPO_DIR/browse/src/cli.ts" "$@"`. Rebuild: becomes `node`.
- `bin/browse:50-73` — `BBX_BROWSE_API_KEY="$(node -e '… parseEnv …' "$browse_env_file")"`.
  One extra Node start (~58 ms measured) on every command. Move into TypeScript.
- `browse/packages/agent-browser-typed/src/runner.ts:14` —
  `cachedBinary = join(pkgDir, "bin", "agent-browser.js");` and `:112`
  `spawn("node", [binary, ...args], …)`. Rebuild: spawn the native file when possible.
- `…/agent-browser/bin/agent-browser.js` (upstream 0.41.0) — `getBinaryName()` maps
  platform/arch (musl on Linux; x64 fallback on Windows ARM64) to
  `agent-browser-<os>-<arch>`, and repairs a missing execute bit. Reuse as the fallback.
- `browse/src/cli.ts:84-93` `refreshAuthCookie` — `getUrl()`, then `cookies set` when
  the key covers the page. Keep; take its URL from the probe.
- `browse/src/cli.ts:101-110` `daemonAnswers` — `run(["get", "url"], { timeoutMs: PROBE_TIMEOUT_MS })`.
  Runs immediately before `refreshAuthCookie` (`cli.ts:221`, then `cli.ts:252`), with
  only `drainRuntimeLint` (before-drain, an `eval` on leave-page commands) between.
- `browse/src/cli.ts:112-131` `waitForReady` and `browse/src/act.ts:75-81` `onOwnPage`
  — fresh `getUrl()` reads that decide whether to wait, annotate, or check a target.
  Keep fresh: the page can redirect between reads.
- `browse/src/cli.ts:141-147` `reapSupersededDaemons` — runs `reclaimWorktreeBrowsers`
  (`bin/process-cleanup.ts:479`, which spawns `ps` via `psRows()`) on every command.
  The comment: "Upstream's daemon stops serving its socket on idle but never exits,
  so without this they accumulate one per generation."
- `bin/process-cleanup.ts:315-330` `classifyAgentBrowser` — spares an unvouched daemon
  younger than `MIN_ORPHAN_AGE_SEC` and any daemon whose parent is not pid 1.
- `browse/src/launch-options.ts:125` `daemonRunning(socketDir, session)` reads
  `<session>.pid`. Reuse to detect a new daemon generation.
- Precedent for plain-node type stripping: `beebox/tsconfig.json:40-44` — "runs under
  plain `node` (native type stripping, which resolves `./x.ts` literally and never
  remaps `./x.js`), so it imports its TypeScript siblings with the `.ts` extension".
  `beebox/package.json:68` runs `node src/scripts/build-cli/build/bundle.ts`.

### Measured (2026-11-22, this worktree, test1 chat page)

| Step | Wall |
|---|---|
| `node -e 0` | 49–63 ms |
| `tsx -e 0` | 202–386 ms |
| `bash` + `node` reading `.env` | 58 ms |
| `node agent-browser.js get url` (warm, idle page) | 50–120 ms |
| native `agent-browser-darwin-arm64 get url` | 10–22 ms |
| `bin/browse --version` | 474–507 ms |
| esbuild bundle of `cli.ts` under plain node, `--version` | 200–240 ms wall, 0.19 s CPU |

Upstream calls per command on this fixture (warm daemon, own page, every ref placed
by name except one), logged with a `node` shim on `PATH`: `snapshot -i` → `get url` ×4,
`cookies set`, `wait --fn`, `snapshot -i`, ui-scan `eval`, `get attr`, drain `eval` (10).
`eval` → `get url` ×2, `cookies set`, `eval`, drain `eval` (5). `snapshot` adds one
`get attr` per unplaced interactive ref (`act.ts:208-224`).

20 commands (10 `snapshot -i`, 10 `eval`): `bin/browse` 10.6–11.0 s wall, 11.2 s CPU;
native client 0.17–0.20 s wall, 0.1 s CPU.

## Prior art (external)

- Node.js type stripping, unflagged since 23.6 / 22.18; no warning on 24.18 (ran
  `node a.ts` importing `./b.ts`: printed `1`, no warning). Requires erasable syntax
  and literal `.ts` specifiers. Root `package.json` `engines.node` is `>=24.11.0 <25`.
  https://nodejs.org/api/typescript.html — adopted (precedent already in `beebox/`).
- Type stripping refuses files under `node_modules`. `agent-browser-typed` resolves
  through `browse/node_modules/agent-browser-typed -> ../packages/agent-browser-typed`;
  the probe error named the real path `…/browse/packages/agent-browser-typed/src/exports/agent-browser-typed.ts`
  as the importer, so the symlink resolves outside `node_modules` and loads.
- `tsx` exposes `tsImport(specifier, parentURL)` (`tsx/esm/api`) to load one
  TypeScript module graph on demand. https://tsx.is/dev-api/ts-import — adopted for the
  rare reap path.
- Bundling hazard, observed: an esbuild bundle of `cli.ts` set `import.meta.url` of
  `bin/process-cleanup.ts` to the bundle path, so its "run directly" guard
  (`bin/process-cleanup.ts:516`) fired and ran the session-safe sweep (it reclaimed
  nothing). The bundle also resolved `agent-browser` to the root `node_modules` copy
  (0.39.2), not `agent-browser-typed`'s pinned 0.41.0. Evaluated-only; both are
  reasons the plan does not bundle.

## Ontology

- **Upstream call** — one spawn of the agent-browser client (`run`/`runPassthrough`,
  `runner.ts`). Exists.
- **Native client** — `agent-browser-darwin-<arch>` beside `agent-browser.js` in the
  pinned package. Exists upstream. New in our code: the fast path in `resolveBinary`.
- **Daemon generation** — the pid in `<session>.pid`. A different pid after a command
  means the command started a new daemon. Uses the existing file.

No other new nouns.

## Tracks / scope

### Track 1 — native client, and an upstream-call trace

- **What:** `runner.ts` spawns the native binary directly on macOS. `BROWSE_TRACE=1`
  prints one stderr line per upstream call: `browse-trace: <subcommand> <ms>`.
- **Why:** each call pays ~40 ms of Node start for a shim that only picks a file name.
  The trace is how this plan proves its call counts, and it closes the trace half of
  `2026-10-31-browse-runner-has-no-fake-upstream-or-trace.md`.
- **Direction:** `resolveBinary()` returns `{ command, prefix }`. On `darwin` with
  `arm64` or `x64`, when `agent-browser-darwin-<arch>` passes `accessSync(…, X_OK)`:
  `{ command: <native path>, prefix: [] }`. Otherwise `{ command: "node", prefix: [shim] }`:
  upstream keeps owning Linux libc detection, Windows, and execute-bit repair. The trace
  prints `args[0]` and, for `get`/`cookies`, `args[1]` — never values (a `cookies set`
  carries the key).
- **Vocabulary lock-ins:** `BROWSE_TRACE`.
- **Depends on:**
  - The shim only selects, repairs, and execs the binary: read `agent-browser.js` 0.41.0
    `main()` — resolves the name, `chmod`s it when not executable, spawns it with
    `stdio: 'inherit'`, forwards the exit code.
  - `killTree` on a timeout: with no shim, the client is the direct child, and its own
    child may be the browser daemon it just launched (detached into its own session,
    still its child until the client exits). So the native path kills only the client;
    the shim path still kills the shim's children, the pipe-holding client
    (`killsChildren`, found in cross-model code review round 1).
  - Callers of `resolveBinary`: searched `browse/` — only `runner.ts:110,140`.
- **First chunk:** the `resolveBinary` switch + a test of its choice (darwin executable →
  native; non-executable or linux → shim), the trace. Run the 20-command benchmark.

### Track 2 — plain `node` instead of `tsx`; reap only on a new daemon

- **What:** `bin/browse` runs `node browse/src/cli.ts`. `.env` reading moves into
  TypeScript. `bin/process-cleanup.ts` leaves the static import graph, and the reap runs
  only when this command started a new daemon, or after `close`.
- **Why:** `tsx` start-up is ~200–390 ms per command, and the `.env` read is another
  Node start. `process-cleanup.ts` imports `.js` specifiers (`bin/process-cleanup.ts:55-58`)
  that plain node cannot load, so it must load through `tsImport` — which costs a `tsx`
  start, so it cannot stay on every command.
- **Direction:**
  - Rewrite relative import specifiers in `browse/src`, `browse/test`,
    `browse/packages/agent-browser-typed/{src,test}` from `.js` to `.ts`. Add
    `"allowImportingTsExtensions": true` to `browse/tsconfig.json` (it already has
    `noEmit: true`). `erasableSyntaxOnly` is not added: the browse program includes
    `tap-check` sources that use parameter properties (probe: TS1294 only in
    `../tap-check/…` and `../beebox/src/lib/…`, none in `browse/`). Node itself
    rejects non-erasable syntax at load; the smoke test loads every hot-path module.
  - `worktree.ts` `browseKey()`: a non-empty exported `BBX_BROWSE_API_KEY` wins; empty
    or unset falls back to `${BROWSE_REPO_DIR}/beebox/.env` read with `util.parseEnv`
    (as `bin/browse:60` does with `-z`), only when a key is needed. Unreadable or
    unparseable file: no key, as today. One deliberate difference: bash command
    substitution stripped trailing newlines from a quoted file value; `parseEnv` keeps
    them, which matches the router (`bin/browse:52-57`: "The credential must be
    byte-identical everywhere it is compared").
  - `cli.ts`: read `<session>.pid` after session selection and before the first upstream
    call (the health probe can itself replace an idle daemon). Compare in an outer
    `finally` after dispatch and the drains, on every return path including errors.
    Reap when `daemonGenerationChanged(before, after)` (pure: after is a pid and differs
    from before) or the command was `close`. Load the reaper with
    `const { tsImport } = await import("tsx/esm/api")`. Best-effort as today; with
    `BROWSE_TRACE=1`, a load or reap failure prints `browse-trace: reap failed: <msg>`.
  - `bin/browse`: drop the `tsx` lookup and the `node -e` block; `exec node …` with
    `NODE_COMPILE_CACHE` defaulting to `~/.cache/beebox/browse/node-compile-cache`
    (added during implementation: measured `bin/browse eval 1` at 0.18 s CPU without
    the cache and 0.07 s with it; Node validates each entry against the source).
    `browse/package.json` `cli` script → `node src/cli.ts`. The skill reference's two
    `tsx` troubleshooting lines go.
- **Depends on:**
  - Node strips types in `browse/packages/agent-browser-typed` through the symlink:
    the earlier probe loaded `…/packages/agent-browser-typed/src/exports/agent-browser-typed.ts`
    and failed only on its `./runner.js` specifier.
  - Importers of `browse/src` from outside `browse/`: `git grep "browse/src/\|agent-browser-typed"`
    outside `browse/`, `research/`, `issues/`, Markdown. One code importer:
    `bin/browse-auth.test.ts:3` imports `../browse/src/worktree.js`. `worktree.ts` has no
    relative imports today (`worktree.ts:1-3`, `node:` only); keep it that way so that
    test needs no `.ts`-specifier support. Other hits are comments, `deploy.sh`
    (not synced, dev-only), `bin/test-roots.ts:40` (test routing), and tour-lib, which
    spawns `bin/browse` (`beebox/test/tours/tour-lib/browse.ts:16`).
  - `tsx` resolves from `browse/` (hoisted `node_modules/tsx`, `bin/browse:20`).
  - A new daemon writes `<session>.pid` before the client call that started it
    returns. Ran 2026-11-22 on 0.41.0: pid file `82726`; `bin/browse close` removed the
    file; native `get url` started a daemon and returned; the file then read `39740`,
    the only `agent-browser-darwin-arm64` process. Its command line is the native path
    under `…/node_modules/agent-browser/bin/`, which the reaper's match
    `/(\/\S+)\/node_modules\/agent-browser\//` (`bin/process-cleanup.ts:487`) still finds.
  - The superseded daemon is collectable at that moment: it is older than the idle
    timeout (`AGENT_BROWSER_IDLE_TIMEOUT_MS`, default 300000, `bin/browse:83`) and so
    older than `MIN_ORPHAN_AGE_SEC` unless the timeout is overridden below 60 s.
- **First chunk:** specifier rewrite + tsconfig + `bin/browse` + `.env` move +
  generation-gated reap. `bin/browse --version` runs from a clean shell; `pnpm typecheck`,
  `pnpm lint`, `pnpm test` in `browse/` pass. Benchmark.

## Could this be simpler?

Simplest: Track 1 alone. It cuts ~40 ms × 5–10 per command and leaves ~350 ms of
`tsx` and `.env` start-up — still ~35× the native client. Track 2 removes the
start-up, which is the larger share. 

A non-Node wrapper (Go/Rust/bash): plain Node start is ~50 ms, and the bundle probe
put the whole wrapper under plain Node at ~0.19 s CPU including `ps` and the shim.
A rewrite would duplicate ~2,200 lines plus `bin/process-cleanup.ts`'s reaper
decisions (shared with the router) for the last ~50 ms. Not worth it now.

A bundle (`bbx` precedent) gets the same start-up as type stripping but adds a
generated file, a staleness check, and the two observed bundling hazards.

Dropped after review: Track 3 (reuse the probe's URL for the cookie check — saves one
~10 ms call; a probe error or a before-drain between the reads needs a fresh read
anyway), a per-session stamp to skip cookie seeding (changed the
exported-key override contract; saves ~10 ms), and a whole-command URL memo (a
redirect between reads would skip `onOwnPage`'s target checks).

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| Native binary not executable | Planned (`resolveBinary` test) | Shim path repairs it | Clear (works) |
| Non-erasable TS syntax added to a hot-path file later | Planned (smoke test `bin/browse --version`) | Node load error | Clear |
| `tsImport` of process-cleanup fails | Planned (reap-path test with a fake pid change) | Caught: best-effort reap | Visible under `BROWSE_TRACE` |
| The one reap attempt fails (`ps` error, `tsImport` error) | Planned (reap-path test) | No retry until the next generation change, `close`, or router start-up | Visible under `BROWSE_TRACE` |
| Superseded daemon younger than 60 s at the reap (idle timeout overridden below 60 s) | No | Spared; collected by the next generation change or router start-up sweep | Silent |
| Upstream later stops rewriting the pid file on a new daemon | No | No: superseded daemons accumulate until router start-up sweep | Silent |

> **Accepted risk:** the reap rows. Today a failed sweep retries on the next command;
> after this change it waits for the next generation change, `close`, or router
> start-up. Each case needs a rare failure, a non-default configuration, or an upstream
> change, and a lingering daemon is the failure the reaper already accepts
> ("the cost of waiting is one lingering process until the next sweep",
> `bin/process-cleanup.ts:89-90`).

## Agent-flow / user-flow edge cases

Walk — agent runs `bin/browse eval document.title` on its own page:
1. `bin/browse` (bash) sets env, `exec node browse/src/cli.ts eval document.title`.
2. `cli.ts` reads `<session>.pid` (generation before).
3. `daemonAnswers` → native `get url` (10 s ceiling). Stuck → wedged message, exit 1 (`cli.ts:221-224`).
4. `refreshAuthCookie(ctx)` → native `get url` → own origin → `browseKey()` reads env or `.env` → native `cookies set`.
5. Native `eval`. Drain `eval`. Pid file unchanged → no reap. Exit.

Way out — `bin/browse close`: before-drain, `close`, `waitForDaemonExit`, reap via
`tsImport`.

- Wrong tag / wrong field; fabricated value; validation UX: not applicable — no
  agent-written vocabulary.
- Stale ref: unchanged (`noteAction`, ref table).
- Two agents touching the same session: unchanged; reap classification is the existing one.
- Hand-edit drift: `.env` parsing uses the router's parser. ADDRESSED.
- Transition state: none; one commit per track, each leaves `bin/browse` working.
- Stored state that never clears: none added.

## NOT in scope

- A long-lived client per tour session (theme-check issue, direction 1): `bin/browse` stays one process per command; revisit if per-command CPU is still the bottleneck after this.
- `batch` for multi-command steps: tour-lib change, separate.
- Session count from machine load (theme-check issue, direction 2).
- The box agents' browser (`beebox/src/core/browser/host-process/agent-browser.ts`): separate code path.
- Converting `bin/process-cleanup.ts` and `beebox/src/lib` to `.ts` specifiers.
- Fewer cookie writes (stamp or longer cookie life): ~10 ms per command after Track 1.

## Open design questions

None.

## Knowledge audits

No new agent-facing concept. `BROWSE_TRACE` is a debug switch documented in
`.claude/skills/browse/references/timing-and-recovery.md`.

## What will hold this after it ships

Unit tests (tap, `browse/test`) for `resolveBinary`'s choice and
`daemonGenerationChanged`. A smoke test that runs `bin/browse --version` from a clean
environment holds the "loads under plain node" property. A reap-path test drives the
lazy `tsImport` load with a pid-file change in a scratch socket dir. No new test tier.

## Implementation order

1. Track 1 (runner, trace). Benchmark. Commit.
2. Track 2 (imports, tsconfig, `.env` move, `bin/browse`, generation-gated reap). Benchmark. Commit.
3. Rerun the benchmark; append results to the theme-check issue; update the browse skill reference.

## Rollout shape

Done when: browse tests, typecheck, and lint pass; runner tests cover the launch choice
and the trace label (a signaled native client is not tested: driving one needs a live
daemon, and the code that reports the signal is unchanged and already tested); `browseKey` tests cover non-empty env, empty env with
a file key, and no file; reap tests cover the generation decision, the pid-file read, and the reaper
loading under plain node (a live-A → B change through the CLI order is checked by hand:
`close`, then `open` traces a reap; a warm `eval` does not); `BROWSE_TRACE=1` on
the benchmark fixture shows `eval` = 5 upstream calls and `snapshot -i` = 10 (unchanged
counts, each now native); the 20-command warm benchmark shows client CPU under 3 s
(from 11.2 s); a manual walk on test1 (`open /`, `snapshot -i`, `click`, `screenshot`,
`close`) behaves as before. For the theme-check issue: a before/after of the same
`bin/theme-check` subset at fixed `--jobs 3` (wall and summed CPU). Report only what
those runs show. No data migration.
