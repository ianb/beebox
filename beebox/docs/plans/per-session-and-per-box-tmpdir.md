---
title: "A temp dir per dev session and per box"
status: draft
workstream: opencode-browse-research
issues:
  - ../../../issues/code-quality/2026-11-22-dev-agent-scripts-leave-folders-in-system-tmp.md
---
# A temp dir per dev session and per box

Developer agent sessions and box processes write temp files to the shared system
temp dir (`/var/folders/<id>/T` on macOS). Nothing removes what a script leaves
there, and Spotlight indexes it. This plan sets `TMPDIR` so that every
`os.tmpdir()`, `mkdtemp`, `mktemp`, and tool cache (tsx) lands in a directory
owned by one worktree or one box, outside Spotlight, and swept automatically.

**Issues addressed:** `issues/code-quality/2026-11-22-dev-agent-scripts-leave-folders-in-system-tmp.md`.
Related: `issues/closed/docs-and-chores/2026-08-03-one-temp-file-convention-for-agents.md`
(box-agent guidance for explicit scratch; this plan covers implicit temp files).
Searched `bin/issues search --all` for "temp directories left behind tmpdir",
"spotlight indexing".

## Design

No design section: no person using a box sees a change. Box agents keep the
guidance to write explicit scratch to `<box>/_tmp/`.

## Smallest fix and budget

Smallest fix: export `TMPDIR` in `bin/lib/launch-session.sh` for worktree
sessions. It covers the observed leak (agent scripts in a launched session) and
nothing else: not boxes, not router children, not cleanup.

Chosen design: five tracks. Estimate: source and tests ~450 changed lines
(TS ~250, shell ~80, tests ~120), docs ~60, generated 0. Changed signatures:
`migrationLockPath` (1 caller, `state-migration.ts`), `buildEnv` (internal to
`script-env/core.ts`; its 3 wrappers keep their signatures), `boxRootKey` moves
module (callers: `core/browser/paths.ts`; searched `boxRootKey` — that file only).

## Stated preferences this plan trades against

- Boxholder, 2026-11-22: "should we use some other process to figure out where
  the files should go, or store them somewhere proper automatically?" and "yes,
  presumably we should set TMPDIR in boxes too. Go ahead and plan that all out."
- Root `AGENTS.md`: agent guidance files grow only when pruned. This plan adds no
  `AGENTS.md` line; the environment carries the rule.
- `beebox/src/lib/box-tmp.ts:4-10`: per-box data stays out of the shared host
  temp dir, "where multiple boxes on one host would collide". This plan extends
  that from request code to every box child.
- Memory "Minimize invented concepts": one new noun per side (session temp dir,
  box temp dir), each one directory with one path rule.

## What already exists

- **Dev launchers.** `bin/lib/launch-session.sh` generates one `launch.sh` for both
  agents: Claude `cd "\$wt_path"` (`:101`) then `claude …` (`:115,117`); Codex
  `cd "\$wt_path"` (`:181`) then `codex …` (`:211-218`). Only GLM env is set
  (`:37-46`). Scheduled headless runs: `bin/lib/launch-headless.sh` (`claude -p`
  `:66,68`; `codex exec` `:109,120,129`). Both callers of `launch_session_build`:
  `bin/launch-worktree-session:301-316`, `bin/workstreams:523-541`.
- **Claude Code env from hooks.** A SessionStart hook can append `export X=Y` to
  `$CLAUDE_ENV_FILE`; Claude Code sources it before each Bash command
  (code.claude.com/docs/en/hooks, "Persist environment variables"). Subagents:
  not documented. `.claude/settings.json` `env` values are static strings.
- **Claude Code's own temp files.** `CLAUDE_CODE_TMPDIR` sets their base; default
  "`/tmp` on macOS and `os.tmpdir()` on Linux" (code.claude.com/docs/en/env-vars).
- **Teardown and sweep.** `bin/lib/worktree-teardown.sh` `wt_scratch_retain`
  (`:533-560`) and `wt_scratch_prune` (`:566-581`, 14 days, to trash);
  `bin/workstreams sweep` calls the prune (`:1040-1044`). `WT_STATE_DIR` is
  `${BBX_STATE_DIR:-$HOME/.cache/beebox}` (`bin/lib/worktree-paths.sh:36`).
  Daily host hygiene: `schedules/disk-hygiene/` (`cadence: 1d`).
- **Dev router children.** `workstreams-app/src/router/core/worktree-start.ts:71-90`:
  `childEnv = { ...readEnvFile(<wt>/beebox/.env), ...process.env, … }` for the
  worktree's hub and vite (`generation.ts:134-143,189-193`). The router's own
  TMPDIR reaches every worktree today.
- **Box child env.** `beebox/src/core/script-env/core.ts:174-213` `buildEnv(boxRoot, …)`:
  `pickBoxSubprocessEnv(process.env)` (TMPDIR/TEMP/TMP pass through,
  `lib/subprocess-allowlist.ts:52-54`), box server env, then `additions`. Used by
  `buildScriptEnv` (agent runs: `core/agent/invoke/run.ts:233`, chat
  `core/chat/session/run/start.ts:150`, Codex `core/agent/codex-run/core.ts:63`,
  procedures `core/procedure/shell.ts:72`, tricks, views) and
  `buildToolingScriptEnv` (wakeup `core/commands/wakeup.ts:86`, schedules
  `core/schedule/run-action.ts:93`, reactor `core/reactor/engine/subprocess.ts:26`).
- **Hub to box child.** `beebox/src/hub/supervisor/child-env.ts:111-122` copies TMPDIR
  from the hub (allowlist `:52-54`).
- **`engine serve`.** `beebox/src/cli/commands/serve.ts:147` takes `dirs: string[]`
  (one box in production and under the hub; several in hub-less dev).
- **Production units.** `beebox/deploy/systemd/beebox-box@.service` and
  `beebox-pass@.service` run as `bbx-<slug>` with `box-sandbox.conf`:
  `ReadWritePaths=/var/lib/beebox/%i …` (`:39`), `PrivateTmp=yes` (`:40`). TMPDIR
  is set nowhere in `deploy/`; `hub/box-env-file.ts:22-25` keeps TMPDIR out of
  `box.env` on purpose.
- **Per-box state paths.** `BBX_STATE_DIR = ~/.local/share/beebox`
  (`lib/state-dir.ts:15`), per OS user. Box browser files live at
  `<BBX_STATE_DIR>/browser/<boxRootKey>/` (`core/browser/paths.ts:62-92`),
  `boxRootKey` = first 8 hex of sha256(boxRoot) (`:62-64`).
- **Box `_tmp/`.** `<box>/_tmp/`, gitignored, swept by wakeup housekeeping
  (`core/housekeeping.ts:44-79`, 7 days; chat batches removed whole once the
  newest file is stale, `sweepWholeDirs`). The box-agent guide sends explicit
  scratch there (`core/agent-guide/guide.md:362`).
- **Code that breaks if TMPDIR differs between cooperating processes:**
  - `lib/state-migration.ts:65-69` `migrationLockPath`: the cross-process lock is
    `os.tmpdir()/bbx-state-migration-locks-<uid>/<digest>.lock`. Processes of
    different worktrees or boxes that migrate the same per-user state would stop
    sharing it.
  - `core/chat/session/transcript-paths.ts:187`: Claude task outputs must start
    with `/private/tmp/` or `/tmp/`. On Linux, Claude Code would follow a box
    TMPDIR (default `os.tmpdir()`), and the check would refuse them.
  - `transcript-paths.ts:131` `removeTempCwdTranscripts` requires the cwd under
    `os.tmpdir()` of the remover.
  - Paths handed to a child by env stay valid: `core/chat/session/id-file.ts:60`,
    `core/schedule/memory.ts:69`.
- **Socket lengths** (macOS limit 103 bytes + NUL; Linux 107). tsx makes
  `<TMPDIR>/tsx-<uid>/<pid>.pipe` (`node_modules/tsx/dist/client-*.cjs`, `p.join(a.tmpdir(), \`tsx-${P}\`)`).
  Measured with a 7-digit pid:
  - dev session `~/.cache/beebox/tmp/opencode-browse-research/tsx-501/…pipe`: 81
  - box under state dir `~/.local/share/beebox/tmp/abcd1234/tsx-501/…pipe`: 71
  - box under `<box>/_tmp/sys` in this worktree's box clone: 96
  - production `/var/lib/beebox/<28-char slug>/.local/share/beebox/tmp/abcd1234/tsx-998/…pipe`: 100 (Linux)
- tsx's cache dir has no override but TMPDIR (only `TSX_DISABLE_CACHE`); it
  prunes its own entries after ~8 days.

## Prior art (external)

- Per-user `TMPDIR` under `/var/folders` is macOS's own version of this idea; the
  OS cleans it on its own schedule. Evaluated-only.
- systemd `PrivateTmp=yes` already gives each box unit its own `/tmp`
  (box-sandbox.conf:40). Kept.
- Claude Code `CLAUDE_ENV_FILE` and `CLAUDE_CODE_TMPDIR` (docs cited above). Adopted.

## Ontology

- **Session temp dir** — `<WT_STATE_DIR>/tmp/<key>`, one per checkout (`main` or a
  worktree name). Set as `TMPDIR`/`TMP`/`TEMP` for agent sessions and the
  checkout's router children. Not `scratch/` (deliberate, kept output) and not a
  box's temp dir.
- **Box temp dir** — `<BBX_STATE_DIR>/tmp/<boxRootKey>`, one per box. Set as
  `TMPDIR`/`TMP`/`TEMP` for the box's server process and every child built by
  `buildEnv`. Not `<box>/_tmp/` (explicit scratch the agent is told about).
- **Checkout key** — the worktree name, shortened to `<first 31 chars>-<8 hex of
  sha256(name)>` when longer than 40 bytes, so the tsx pipe stays under 103 bytes.
  `main` for the main checkout.

## Tracks / scope

### Track 1 — make cooperating code independent of TMPDIR

- **What:** move the migration lock to a fixed per-user directory; keep Claude
  Code's own temp files where the transcript code expects them.
- **Why:** both break silently once TMPDIR differs per worktree or box.
- **Direction:**
  - `migrationLockPath` → `path.join(os.homedir(), ".cache", "beebox", "locks", "state-migration", \`${digest}.lock\`)`.
    Per user as today (the comment at `:60-64` explains why per user); fixed
    regardless of TMPDIR.
  - `buildEnv` sets `CLAUDE_CODE_TMPDIR` to `/tmp` unless the caller's env already
    has it, so Claude task outputs stay under `/tmp/claude-<uid>/` on Linux as on
    macOS, matching `transcript-paths.ts:187`.
  - `removeTempCwdTranscripts` callers: list them and confirm the creating and
    removing process share one TMPDIR after Track 2.
- **Depends on:** every user that runs `bbx` can write `~/.cache` (the 2026-10-24
  hub crash-loop came from exactly this lock's directory being unwritable):
  - box users: yes — `add-box.sh:380` sets home `$BOX_HOME` and `:384-385` creates
    `.cache` (0700) there; inside `ReadWritePaths`.
  - hub user `beebox`: home `/home/beebox` (`beebox-hub.service:15,19`
    `EnvironmentFile=/home/beebox/.env`); the unit sets no `ProtectHome`.
  - root (deploy): `/root`.
  - scheduler user `beebox-sched`: home `/var/lib/beebox-sched`, owned by that
    user, no `.cache` yet (read-only check on the server, 2026-11-22, with the
    boxholder's yes). `withFileLock` creates the lock's parent directories
    (`lib/file-lock.ts:378-381`).
  - neither `beebox-scheduler` nor `beebox-hub` sets `ProtectHome`,
    `ProtectSystem`, or `PrivateTmp` (`systemctl show`, same check).
  - The server's host `/tmp` holds `bbx-state-migration-locks-<uid>` for uids 0,
    999, 1001 and 2000–2007: box users also run `bbx` outside their units (which
    have `PrivateTmp`), so today an in-unit and an out-of-unit run never share this
    lock. A home-directory lock is shared by both: a fix, not only a move.
- **First chunk:** the lock move with a test that two different TMPDIRs give one
  lock path; the `CLAUDE_CODE_TMPDIR` default with a `buildEnv` test.

### Track 2 — box temp dir

- **What:** every box process and child uses the box temp dir.
- **Direction:**
  - Move `boxRootKey` to `beebox/src/lib/box-root-key.ts`; `core/browser/paths.ts`
    imports it.
  - `boxTempDir(boxRoot): string` in `lib/box-tmp.ts` =
    `path.join(BBX_STATE_DIR, "tmp", boxRootKey(boxRoot))`.
  - `buildEnv` creates it (`mkdir -p`, mode 0700) and sets `TMPDIR`/`TMP`/`TEMP`
    before `additions` (a caller's explicit value still wins, as publish does at
    `publish/prepare/core/project.ts:26-28`).
  - `serve.ts`: when it serves exactly one box, set `process.env.TMPDIR`/`TMP`/`TEMP`
    to that box's temp dir before `startServer`, so in-process `os.tmpdir()`
    (`codex-sdk-session/core.ts:219`, `triggers/eval-child/core.ts:94`,
    `node-view-runtime.ts:75`, …) is per box too.
  - Housekeeping: `cleanupOldTmpUploads` also sweeps the box temp dir with the
    whole-entry rule (`sweepWholeDirs`: an entry goes once its newest file is
    older than 7 days).
- **Not covered, by design:** the hub process and the dev scheduler daemon serve
  several boxes in one process; hub-less dev `serve` with several boxes. They keep
  the inherited TMPDIR (Track 3 in dev). Production box units are covered: they run
  one `serve` per box.
- **Depends on:** `buildEnv` is the only env builder for box children that carry a
  box root — UNVERIFIED for the `agentAllowlistEnv()` callers without a box root
  (gmail `gws`, CLI auth services, git env, `lib/git/env.ts:89`). They inherit the
  serve process's TMPDIR, which `serve.ts` sets; confirm each runs in a single-box
  serve or CLI process.
- **First chunk:** `boxTempDir`, `buildEnv`, `serve.ts`; tests for the path and the
  env; a dev box chat turn whose agent runs `node -e 'console.log(require("os").tmpdir())'`.

### Track 3 — dev router children

- **What:** each worktree's hub and vite get that checkout's session temp dir.
- **Direction:** `worktree-start.ts` `childEnv` adds `TMPDIR`/`TMP`/`TEMP` after
  `...process.env` (the router serves every worktree, so its own TMPDIR is wrong
  for all but one). The path comes from the shared checkout-key module (Track 4).
- **Depends on:** `worktree-start.ts:71-90` (read).
- **First chunk:** the change and a router unit test of `childEnv`.

### Track 4 — dev agent sessions

- **What:** launched sessions, hand-started Claude sessions, and scheduled runs get
  the checkout's session temp dir; teardown and sweep clean it.
- **Direction:**
  - `bin/lib/checkout-tmp.ts`: `checkoutKey(name)` and `sessionTempDir(name)` (one
    implementation), plus a CLI `node bin/lib/checkout-tmp.ts path <name>` for shell
    callers.
  - `launch-session.sh`: in both branches after `cd "\$wt_path"`,
    `export TMPDIR="\$(node … path <name>)" TMP=… TEMP=…` and `mkdir -p -m 0700`.
    `launch-headless.sh`: the same, keyed by the checkout it runs in.
  - SessionStart hook: when `TMPDIR` is not already the checkout's session temp dir,
    append the three exports to `$CLAUDE_ENV_FILE` (covers a hand-started `claude`'s
    Bash commands).
  - Teardown (`worktree-teardown.sh`): move the session temp dir to the trash with
    the rest of the worktree's satellites; no retention (unlike `scratch/`).
  - Sweep (`bin/workstreams sweep`): trash session temp dirs whose checkout no
    longer exists. Daily (`schedules/disk-hygiene`): in live ones, trash top-level
    entries whose newest file is older than 7 days.
- **Not covered:** a Codex session started by hand (Codex fires no session hooks;
  `auto-sweep.sh:15`), and a Claude subagent's Bash if `CLAUDE_ENV_FILE` does not
  reach it (undocumented). Launched sessions are covered either way: the launcher
  exports before `claude`/`codex` start, and children inherit.
- **Depends on:** Codex with a non-default TMPDIR, run 2026-11-22:
  `TMPDIR=<dir> codex exec --skip-git-repo-check -s read-only 'Reply with exactly: ok'`
  exited 0, printed `ok`, and wrote its own `.tmp*` files into `<dir>`.
- **First chunk:** `checkout-tmp.ts` + tests, launcher exports, one launched session
  checking `os.tmpdir()`, `bin/browse eval 1`, and `pnpm test` in `browse/`.

### Track 5 — docs

`scratch/README.md` (temp vs scratch), `bin/AGENTS.md` worktree-lifecycle line,
`lib/box-tmp.ts` header (both box dirs), `docs/box-layout.md` (box temp dir lives in
the state dir), and the issue.

## Could this be simpler?

Simplest: Track 4's launcher export alone. It fails the boxholder's "set TMPDIR in
boxes too", and leaves a session's temp dir never cleaned, which repeats the leak
one directory over.

A box temp dir under `<box>/_tmp/sys` instead of the state dir would reuse the
existing sweep and need no new key, but puts the tsx pipe at 96 bytes in this
worktree's box clone; a worktree name 8 characters longer breaks every tsx run in
the box. The state dir is the browser's precedent for the same problem.

One temp dir per user for all dev work (not per checkout) is simpler but does not
separate worktrees, so teardown cannot clean it.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| A socket under a temp dir exceeds the limit (long name) | Planned (checkout key) | Key shortened; box key is fixed length | Clear (tool error) |
| Two processes split the migration lock | Planned (Track 1) | Lock path no longer uses TMPDIR | — |
| Claude task output refused (Linux) | Planned | `CLAUDE_CODE_TMPDIR=/tmp` | — |
| Daily sweep removes an entry a long-running process still uses (all its files >7 days old) | No | No | Silent until the process touches it |
| Session temp dir missing (deleted by hand) | No | Launcher and `buildEnv` `mkdir -p` | Clear on next launch; a running session's tools fail with ENOENT |
| `CLAUDE_ENV_FILE` does not reach subagents | Verify in chunk | Launcher export covers launched sessions | Silent for hand-started sessions' subagents |

> **Accepted risk:** the 7-day sweep of a long-idle entry in a live dir. macOS's
> own temp cleanup has the same rule; an entry idle for a week is very unlikely to
> be in use.

## Agent-flow / user-flow edge cases

Walk — launched worktree session runs a script that calls `mkdtemp(tmpdir())`:
1. `launch.sh` (`launch-session.sh:101`) `cd`s, exports TMPDIR =
   `~/.cache/beebox/tmp/<wt>`, starts `claude`.
2. The script's folder lands there (Spotlight-excluded, outside git).
3. The worktree is removed: teardown trashes the dir. If the session left it alive
   for a week, the daily sweep removes idle entries.

Walk — dev box chat turn:
1. Router `childEnv` gives the worktree's hub TMPDIR = session temp dir (Track 3).
2. Hub `buildChildEnv` passes it to `engine serve`; `serve.ts` replaces it with the
   box temp dir (Track 2).
3. The agent child gets the box temp dir from `buildEnv`; Claude Code's own files
   stay in `/tmp/claude-<uid>` (`CLAUDE_CODE_TMPDIR`).
4. `bbx wakeup` housekeeping sweeps the box temp dir.

Walk — production box: systemd starts `engine serve` (one box) → `serve.ts` sets the
box temp dir under `/var/lib/beebox/<slug>/.local/share/beebox/tmp/<key>` (inside
`ReadWritePaths`); `PrivateTmp` still isolates `/tmp`.

- Stored state that never clears: none beyond the temp dirs, each with a sweep.
- Transition state: each track leaves everything working; until Track 2 lands, boxes
  inherit the session temp dir in dev, which is still per worktree.
- Hand-edit drift, fabricated values, validation UX: not applicable.

## NOT in scope

- Moving tsx's cache to a shared dir across checkouts: each checkout starts cold once; tsx prunes its own entries.
- The hub and dev scheduler daemon in-process temp use: multi-box processes; revisit if one shows a collision.
- Spotlight settings: with this plan the remaining `/var/folders` writes come from tools we do not launch.
- Docling's full `process.env` spread (`services/docling/core.ts:310`): separate.

## Open design questions

- Checkout-key shortening threshold (40 bytes): lean as stated; the alternative is
  refusing worktree names over 40 bytes at creation.

## Knowledge audits

No new agent-facing concept: agents keep using `scratch/` (dev) and `<box>/_tmp/`
(box) for files they mean to keep or show; implicit temp moves without their
involvement.

## What will hold this after it ships

Unit tests: `checkoutKey` (short, long, `main`), `boxTempDir`, `buildEnv` (sets
TMPDIR/TMP/TEMP and `CLAUDE_CODE_TMPDIR`; a caller's value wins), `migrationLockPath`
independent of TMPDIR, router `childEnv`, housekeeping whole-entry sweep of the box
temp dir. Shell: a teardown test in `bin/test/lib/` that the session temp dir is
trashed.

## Implementation order

1. Track 1. 2. Track 2. 3. Track 4 (`checkout-tmp.ts` first; Track 3 imports it).
4. Track 3. 5. Track 5. Commit per track.

## Rollout shape

Done when the tests above pass; a launched session, its router children, and a dev
box agent each report the expected `os.tmpdir()`; `mdfind -onlyin "$TMPDIR"` finds
nothing for a session; teardown leaves no session temp dir. Production lands with a
normal deploy; check one box's `engine serve` environment after deploy. No data
migration.
