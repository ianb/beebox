---
title: "bin/browse per-command cost"
status: draft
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
the same.

## Smallest fix and budget

Smallest fix: Track 2 alone (spawn the native client, not the `node` shim). It saves
~40 ms × 5–10 calls per command and touches one function.

Chosen design: four tracks below. Estimate: source and tests ~400 changed lines
(about 120 of them mechanical `.js` → `.ts` import specifiers), authored docs ~30,
generated 0. Signature changes: `resolveBinary()` (1 caller file,
`runner.ts`); `getUrl` callers in `browse/src` (3 sites: `cli.ts` ×2, `act.ts` ×1)
move to a per-command memo. `screenshot.ts:44` keeps a fresh `getUrl()`.

## Stated preferences this plan trades against

- Root `AGENTS.md`: "Write code in TypeScript; a `.js` or `.mjs` file is only a thin
  loader for TypeScript." Node's built-in type stripping keeps the source the only
  artifact. A bundle (the `beebox/bin/bbx` precedent) would add a generated file and
  a staleness check.
- Boxholder, 2026-11-22: "catching a key removed from .env quickly is not necessary."
  Track 3 relies on this.
- Boxholder, 2026-11-22: "We can use a different wrapper than node if it helps."
  Measured: it does not help enough to pay for a rewrite (see *Could this be simpler?*).
- Memory: bias toward strict; fail closed. The native-binary lookup fails over to the
  shim only where the platform has no native binary; it never hides a missing file
  on darwin.

## What already exists

- `bin/browse:126` — `exec "$TSX" "$REPO_DIR/browse/src/cli.ts" "$@"`. Rebuild: becomes `node`.
- `bin/browse:50-73` — `BBX_BROWSE_API_KEY="$(node -e '… parseEnv …' "$browse_env_file")"`.
  One extra Node start (~58 ms measured) on every command. Move into TypeScript.
- `browse/packages/agent-browser-typed/src/runner.ts:14` —
  `cachedBinary = join(pkgDir, "bin", "agent-browser.js");` and `:112`
  `spawn("node", [binary, ...args], …)`. Rebuild: spawn the native file.
- `…/agent-browser/bin/agent-browser.js` (upstream 0.41.0) — the shim's
  `getBinaryName()` maps platform/arch (and musl on Linux) to
  `agent-browser-<os>-<arch>`. Reuse its naming rule.
- `browse/src/cli.ts:84-93` `refreshAuthCookie` — "Re-seed it on every command while
  the browser is on a page the key covers." Rebuild: re-seed only when stale.
- `browse/src/cli.ts:101-110` `daemonAnswers` — `run(["get", "url"], { timeoutMs: PROBE_TIMEOUT_MS })`.
  Reuse as the one URL read.
- `browse/src/cli.ts:112-131` `waitForReady` — its own `getUrl()`. Reuse the memo.
- `browse/src/act.ts:75-81` `onOwnPage` — its own `getUrl()`. Reuse the memo.
- `browse/src/cli.ts:141-147` `reapSupersededDaemons` — runs `reclaimWorktreeBrowsers`
  (`bin/process-cleanup.ts:479`, which spawns `ps` via `psRows()`) on every command.
  The comment: "Upstream's daemon stops serving its socket on idle but never exits,
  so without this they accumulate one per generation."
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

Upstream calls per command, logged with a `node` shim on `PATH`:
`snapshot -i` → `get url` ×4, `cookies set`, `wait --fn`, `snapshot -i`, ui-scan `eval`,
`get attr`, drain `eval` (10). `eval` → `get url` ×2, `cookies set`, `eval`, drain
`eval` (5).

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
- **Native client** — `agent-browser-<os>-<arch>[.exe]` beside `agent-browser.js` in
  the pinned package. Exists upstream; new name in our code: `nativeBinaryName()`.
- **Page URL memo** — the URL the browser reported at the start of this `bin/browse`
  process, read once. Not a navigation target. Cleared by any page-changing command
  in the same process. New: `pageUrl()` / `forgetPageUrl()` in `browse/src/page-url.ts`.
- **Browse-key stamp** — `<socketDir>/<session>.browse-key`, JSON
  `{ "pid": <daemon pid>, "seededAt": <epoch ms> }`. Records when this process last
  seeded the cookie into which daemon's browser. Not the key; holds no secret. New.
- **Daemon generation** — the pid in `<session>.pid`. A different pid after a command
  means the command started a new daemon. Uses existing `daemonRunning` file.

## Tracks / scope

### Track 1 — native client, and an upstream-call trace

- **What:** `runner.ts` spawns the native binary directly. `BROWSE_TRACE=1` prints one
  stderr line per upstream call: `browse-trace: <subcommand> <ms>`.
- **Why:** each call pays ~40 ms of Node start for a shim that only picks a file name.
  The trace is how this plan proves its call counts, and it closes the trace half of
  `2026-10-31-browse-runner-has-no-fake-upstream-or-trace.md`.
- **Direction:** `export function nativeBinaryName(platform, arch, musl): string | null`
  (pure; mirrors upstream `getBinaryName`, `null` for an unknown pair).
  `resolveBinary()` returns `{ command: <native path>, args: [] }` when the file exists,
  else `{ command: "node", args: [shim] }` only when `nativeBinaryName` returned null.
  A known pair with a missing file throws (a broken install, not a fallback case).
  musl detection: `process.report.getReport().header.glibcVersionRuntime === undefined`
  on Linux. The trace prints `args[0]` and, for `get`/`cookies`, `args[1]` — never
  values (a `cookies set` carries the key).
- **Vocabulary lock-ins:** `BROWSE_TRACE`.
- **Depends on:**
  - The shim only selects and execs the binary: read `agent-browser.js` 0.41.0
    `main()` — it resolves the binary, `chmod`s it if needed, and spawns it with
    `stdio: 'inherit'`, forwarding the exit code. The `chmod` matters only on a fresh
    install; the pnpm install leaves the darwin binary executable (`ls -la` shows `x`).
  - `killTree` still works: with no shim, the client is the direct child; `pgrep -P`
    finds no children and the pid is killed (`runner.ts:91-105`).
  - Callers of `resolveBinary`: searched `browse/` — only `runner.ts:110,140`.
- **First chunk:** `nativeBinaryName` + test, `resolveBinary` switch, trace. Run the
  20-command benchmark and `BROWSE_TRACE=1 bin/browse snapshot -i`.

### Track 2 — plain `node` instead of `tsx`

- **What:** `bin/browse` runs `node browse/src/cli.ts`. `.env` reading moves into
  TypeScript. `bin/process-cleanup.ts` leaves the static import graph.
- **Why:** `tsx` start-up is ~200–390 ms per command, and the `.env` read is another
  Node start.
- **Direction:**
  - Rewrite relative import specifiers in `browse/src`, `browse/test`,
    `browse/packages/agent-browser-typed/{src,test}` from `.js` to `.ts`. Add
    `"allowImportingTsExtensions": true` to `browse/tsconfig.json` (it already has
    `noEmit: true`). `erasableSyntaxOnly` is not added: the browse program includes
    `tap-check` sources that use parameter properties (probe: TS1294 only in
    `../tap-check/…` and `../beebox/src/lib/…`, none in `browse/`). Node itself
    rejects non-erasable syntax at load, and the smoke test in *Rollout* loads every
    hot-path module.
  - `worktree.ts` `browseKey()`: env first; else read `${BROWSE_REPO_DIR}/beebox/.env`
    with `util.parseEnv` (the router's parser, per the `bin/browse:52-57` comment), only
    when a key is needed.
  - `cli.ts` replaces the static `reclaimWorktreeBrowsers` import with
    `const { tsImport } = await import("tsx/esm/api")` on the reap path (Track 4).
  - `bin/browse`: drop the `tsx` lookup and the `node -e` block; `exec node …`.
    `browse/package.json` `cli` script → `node src/cli.ts`.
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
- **First chunk:** specifier rewrite + tsconfig; `node browse/src/cli.ts --version` runs;
  `pnpm typecheck`, `pnpm lint`, `pnpm test` in `browse/` pass.

### Track 3 — one URL read; cookie seeding only when stale

- **What:** each process reads the page URL once. The cookie is seeded on `open` (as now)
  and otherwise only when the stamp is missing, older than 15 minutes, or names
  another daemon pid.
- **Why:** 3 of the 5–10 calls are repeated `get url`; 1 is `cookies set`.
- **Direction:** `page-url.ts`: `pageUrl(opts?: { probe: boolean }): Promise<string | null>`
  memoized per process; the first call when a daemon runs uses `PROBE_TIMEOUT_MS`
  and becomes `daemonAnswers`. `forgetPageUrl()` runs after `open` navigates and
  after any `PAGE_CHANGING` command, before `waitForReady` reads it again.
  `browse-key-stamp.ts`: `needsReseed({ stamp, daemonPid, now }): boolean` (pure;
  15-minute threshold against the 30-minute expiry in `authCookieArgs`),
  `readStamp`/`writeStamp`. A missing key writes no stamp.
- **Vocabulary lock-ins:** `<session>.browse-key` file name.
- **Depends on:** the 30-minute expiry, `worktree.ts:189`:
  `Math.floor(Date.now() / 1000) + 30 * 60`. The sign-out this re-seeding fixed
  (`cli.ts:80-83`, "signed out halfway … exactly 30 minutes after the walker's only
  `open`") stays fixed: a re-seed happens at most 15 minutes after the last one.
- **First chunk:** `needsReseed` + test; memo; trace shows `eval` = 3 calls, `snapshot -i` ≤ 6.

### Track 4 — reap only when a new daemon starts

- **What:** read `<session>.pid` before and after the command. Reap when it changed, or
  after `close`.
- **Why:** the reap spawns `ps` and needs `process-cleanup.ts`'s graph on every
  command; superseded daemons appear only when a new one starts.
- **Direction:** `daemonGenerationChanged(before, after)` (pure). On true, `tsImport`
  `bin/process-cleanup.ts` and call `reclaimWorktreeBrowsers` (best-effort, as now).
- **Depends on:** a new daemon writes `<session>.pid` before the client call that
  started it returns. Ran 2026-11-22 on 0.41.0: pid file `82726`; `bin/browse close`
  removed the file; native `get url` started a daemon and returned; the file then read
  `39740`, the only `agent-browser-darwin-arm64` process. The daemon's command line is
  the native path under `…/node_modules/agent-browser/bin/`, which the reaper's match
  `/(\/\S+)\/node_modules\/agent-browser\//` (`bin/process-cleanup.ts:487`) still finds.
  The `browse-key` stamp must live under a name the `knownSessions` scan
  (`launch-options.ts:115`, `.endsWith(".pid")`) does not pick up: `.browse-key` does not.
- **First chunk:** `daemonGenerationChanged` + test, then the switch.

## Could this be simpler?

Simplest: Track 1 alone. It cuts ~40 ms × 5–10 per command and leaves ~350 ms of
`tsx` and `.env` start-up — still ~35× the native client. The fuller plan removes the
start-up, which is the larger share.

A non-Node wrapper (Go/Rust/bash): plain Node start is ~50 ms, and the bundle probe
put the whole wrapper under plain Node at ~0.19 s CPU including `ps` and the shim.
A rewrite would duplicate ~2,200 lines plus `bin/process-cleanup.ts`'s reaper
decisions (shared with the router) for the last ~50 ms. Not worth it now.

A bundle (`bbx` precedent) gets the same start-up as type stripping but adds a
generated file, a staleness check, and the two observed bundling hazards.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| Native binary missing for a known platform | Planned (`nativeBinaryName` + resolve test) | Throws | Clear |
| Non-erasable TS syntax added to a hot-path file later | Planned (smoke test runs `node browse/src/cli.ts --version`) | Node load error | Clear |
| Stamp says seeded, but the profile lost the cookie (profile deleted, same daemon pid) | No | No | Silent until ≤15 min: login wall |
| Page navigated by the app between URL read and `wait` | No | Same as today (one read before wait) | Silent, same as today |
| `tsImport` of process-cleanup fails | No | Caught: best-effort reap | Silent (as today) |
| Upstream later stops rewriting the pid file on a new daemon | No | No: superseded daemons accumulate until router start-up sweep | Silent |

> **Accepted risk:** the deleted-profile case. Deleting a profile kills its daemon in
> practice (`bin/browse close` first), which changes the pid and forces a re-seed.

## Agent-flow / user-flow edge cases

Walk — agent runs `bin/browse snapshot -i` on its own page:
1. `bin/browse` (bash) sets env, `exec node browse/src/cli.ts snapshot -i`.
2. `cli.ts` reads `<session>.pid` (generation before).
3. `pageUrl({ probe: true })` → native `get url` (10 s ceiling). Stuck → wedged message, exit 1 (as `cli.ts:220-223` today).
4. Own origin and `needsReseed` false → no cookie call.
5. `waitForReady` uses the memo → native `wait --fn`.
6. `annotatedSnapshot`: `onOwnPage` uses the memo; `snapshot -i`; ui-scan `eval`; `get attr` only for unplaced refs.
7. Drain `eval`. Pid file unchanged → no reap. Exit.

Way out — `bin/browse close`: drain, `close`, `waitForDaemonExit`, reap via `tsImport`.
The stamp file remains; the next daemon has a new pid, so the first own-origin command
re-seeds.

- Wrong tag / wrong field: not applicable — no agent-written vocabulary.
- Stale ref: unchanged (`noteAction`, ref table).
- Two agents touching the same session: two processes may both re-seed; the cookie write is idempotent. ADDRESSED.
- Hand-edit drift: `.env` parsing uses the router's parser. ADDRESSED.
- Fabricated value / validation UX: not applicable.
- Transition state: none; one commit per track, each leaves `bin/browse` working.
- Stored state that never clears: the stamp. Cleared in effect by a pid change or age;
  never deleted. Harmless: no secret, one small file per session.

## NOT in scope

- A long-lived client per tour session (theme-check issue, direction 1): `bin/browse` stays one process per command; revisit if per-command CPU is still the bottleneck after this.
- `batch` for multi-command steps: tour-lib change, separate.
- Session count from machine load (theme-check issue, direction 2).
- The box agents' browser (`beebox/src/core/browser/host-process/agent-browser.ts`): separate code path.
- Converting `bin/process-cleanup.ts` and `beebox/src/lib` to `.ts` specifiers.

## Open design questions

- 15-minute re-seed threshold vs. raising the cookie life (e.g. 12 h) and seeding only
  on `open`. Lean: keep 30 minutes and the stamp; a key in a persistent profile should
  stay short-lived.

## Knowledge audits

No new agent-facing concept. `BROWSE_TRACE` is a debug switch documented in
`.claude/skills/browse/references/timing-and-recovery.md`, which also loses its two
`tsx` troubleshooting lines.

## What will hold this after it ships

Unit tests (tap, `browse/test`) for the pure decisions: `nativeBinaryName`,
`needsReseed`, `daemonGenerationChanged`, page-URL memo invalidation. A smoke test that
spawns `node browse/src/cli.ts --version` holds the "loads under plain node" property.
No new test tier.

## Implementation order

1. Track 1 (runner). Commit.
2. Track 2 (imports, tsconfig, `.env` move, `bin/browse`). Commit.
3. Track 3 (memo, stamp). Commit.
4. Track 4 (verify premise, reap switch). Commit.
5. Rerun the benchmark; append results to the theme-check issue; update the browse skill reference.

## Rollout shape

Done when: browse tests, typecheck, and lint pass; `BROWSE_TRACE=1` shows `eval` = 3
upstream calls and `snapshot -i` ≤ 6; the 20-command benchmark shows client CPU under
3 s (from 11.2 s); a manual walk on test1 (`open /`, `snapshot -i`, `click`,
`screenshot`, `close`) behaves as before; one `bin/theme-check` case passes.
No data migration.
