---
title: "A temp dir per dev checkout, inherited by its boxes"
status: draft
workstream: opencode-browse-research
issues:
  - ../../../issues/code-quality/2026-11-22-dev-agent-scripts-leave-folders-in-system-tmp.md
---
# A temp dir per dev checkout, inherited by its boxes

Developer agent sessions, and the dev boxes they drive, write temp files to the
shared system temp dir (`/var/folders/<id>/T` on macOS). Nothing removes what a
script leaves there, and Spotlight indexes it. This plan sets `TMPDIR` for each
dev checkout (the main checkout or a worktree) to a directory that the checkout's
own lifecycle removes, and that a daily sweep keeps from growing. Production
boxes already have a private, self-clearing `/tmp`; the plan records that and
changes nothing there.

**Issues addressed:** `issues/code-quality/2026-11-22-dev-agent-scripts-leave-folders-in-system-tmp.md`.
Related: `issues/closed/docs-and-chores/2026-08-03-one-temp-file-convention-for-agents.md`
(explicit scratch for box agents). Searched `bin/issues search --all` for "temp
directories left behind tmpdir", "spotlight indexing".

**Revision 2 (2026-11-22), after cross-model review round 1.** Revision 1 gave
each box a temp dir under the state dir. A disposable box (the smoke test's, a
culled worktree's clone) disappears before its own sweep runs, so its temp dir
leaked; moving the migration lock under a home dir could leave the production
scheduler's lock dir root-owned (`deploy/add-box.sh:561-566` runs `bbx` as root
with that home); and `serve.ts` missed the pass, backup, and direct-server entry
points. Revision 2 drops per-box temp dirs: dev boxes inherit their checkout's,
and production keeps systemd's per-unit `/tmp`.

## Design

No design section: no person using a box sees a change.

## Smallest fix and budget

Smallest fix: export `TMPDIR` in `bin/lib/launch-session.sh`. It moves launched
sessions' files but never removes them, which repeats the leak one directory over.

Chosen design: four tracks. Estimate: source and tests ~350 changed lines (TS
~180, shell ~60, tests ~110), docs ~40, generated 0. New module
`bin/lib/checkout-tmp.ts`; changed: `launch-session.sh`, the scheduled-run spawn
(`bin/lib/schedules-workstream.ts:319-322`), one SessionStart hook, the router's
`childEnv` (`workstreams-app/src/router/core/worktree-start.ts:71-90`), worktree
teardown, `bin/workstreams sweep`, `schedules/disk-hygiene`.

## Stated preferences this plan trades against

- Boxholder, 2026-11-22: "should we use some other process to figure out where the
  files should go, or store them somewhere proper automatically?" and "yes,
  presumably we should set TMPDIR in boxes too." Dev boxes get the checkout's temp
  dir (Track 2); production boxes already have a per-box `/tmp` that systemd
  clears (see *What already exists*). Per-box separation in dev is not added: dev
  boxes share the host temp dir today and will share their checkout's after this.
- Root `AGENTS.md`: agent guidance grows only when pruned. No `AGENTS.md` line; the
  environment carries the rule.
- Memory "Stop over-engineering rare failures": the migration-lock split in dev is
  accepted, not engineered around (see *Failure modes*).

## What already exists

- **Dev launchers.** `bin/lib/launch-session.sh` generates one `launch.sh` for both
  agents: Claude `cd "\$wt_path"` (`:101`) then `claude …` (`:115,117`); Codex
  `cd "\$wt_path"` (`:181`) then `codex …` (`:211-218`). Callers:
  `bin/launch-worktree-session:301-316`, `bin/workstreams:523-541`.
- **Scheduled runs.** `bin/lib/launch-headless.sh:143-146` only prints argv; the
  spawn is `execChild({ file, args }, { cwd, env, … })` in
  `bin/lib/schedules-workstream.ts:319-322` with `env = scheduleEnv(…)`. A
  `worktree: false` schedule runs in the main checkout (`:271`).
- **Claude Code env from hooks.** A SessionStart hook can append `export X=Y` to
  `$CLAUDE_ENV_FILE`; Claude Code sources it before each Bash command
  (code.claude.com/docs/en/hooks, "Persist environment variables"). Subagents: not
  documented. Claude Code's own temp files default to `/tmp` on macOS whatever
  TMPDIR says (`CLAUDE_CODE_TMPDIR`, code.claude.com/docs/en/env-vars).
- **Codex with a custom TMPDIR**, run 2026-11-22:
  `TMPDIR=<dir> codex exec --skip-git-repo-check -s read-only 'Reply with exactly: ok'`
  exited 0, printed `ok`, wrote its own `.tmp*` files into `<dir>`.
- **Dev router children.** `worktree-start.ts:71-90`:
  `childEnv = { ...readEnvFile(<wt>/beebox/.env), ...process.env, … }`, the `env`
  of both the hub/no-hub server spawn (`generation.ts:125,142`; entries in
  `backend-entry.ts:22-28`) and vite (`generation.ts:174,193`). The hub passes
  TMPDIR to each box's `engine serve` (`beebox/src/hub/supervisor/child-env.ts:52-54,111-122`),
  and box children inherit it (`beebox/src/lib/subprocess-allowlist.ts:52-54`,
  `script-env/core.ts:174-213`). So today every dev box uses the router's TMPDIR —
  that of the shell that started the router.
- **Production boxes.** `beebox/deploy/systemd/box-sandbox.conf:40` `PrivateTmp=yes`,
  installed for `beebox-box@`, `beebox-pass@` (`box-sandbox.conf:3-4`) and
  `beebox-backup@` (`deploy/deploy.sh:745`). TMPDIR is set nowhere in `deploy/`
  and kept out of `box.env` on purpose (`hub/box-env-file.ts:22-25`), so box
  processes use `/tmp`, private to the unit and removed when it stops. Box units
  restart on every deploy.
- **Teardown and sweep.** `bin/lib/worktree-teardown.sh`: `wt_scratch_retain`
  (`:533-560`), `wt_scratch_prune` (`:566-581`, to trash), box-clone teardown
  (`:459`). `bin/workstreams sweep` (`:1040-1063`) runs on every session start and
  end in the main checkout. Its satellite orphan test is "`WT_ROOT/<basename>`
  exists" (`:983-989`). Daily host job: `schedules/disk-hygiene/` (`cadence: 1d`).
- **Worktree names.** `wt_paths_valid_name` (`bin/lib/worktree-paths.sh:117-122`):
  `^[a-zA-Z0-9_-]+$`, no length limit. Longest existing: 24 bytes.
- **Socket length.** tsx makes `<TMPDIR>/tsx-<uid>/<pid>.pipe`. With TMPDIR
  `~/.cache/beebox/tmp/<name>` on this machine: 57 bytes + the name for a 3-digit
  uid and 7-digit pid; the macOS limit is 103. Measured: 81 bytes for
  `opencode-browse-research`.
- **Code that derives a temp path on its own** (breaks only when cooperating
  processes have different TMPDIRs): `beebox/src/lib/state-migration.ts:65-69`
  (migration lock under `os.tmpdir()`); `transcript-paths.ts:187` (Claude task
  outputs must be under `/tmp`; on macOS Claude Code writes there regardless).
  Paths passed explicitly keep working (`id-file.ts:60`, `schedule/memory.ts:69`,
  `browser/host/namespace.ts:152`).

## Prior art (external)

macOS's per-user `/var/folders/<id>/T` and systemd's `PrivateTmp` both scope temp
files to an owner and clear them with it. This plan applies the same rule to a dev
checkout. Evaluated-only.

## Ontology

- **Checkout temp dir** — `<WT_STATE_DIR>/tmp/<checkout>`, where `<checkout>` is a
  worktree name or `main`. Holds a `.checkout` file with the checkout's absolute
  path. Set as `TMPDIR`/`TMP`/`TEMP` for the checkout's agent sessions, scheduled
  runs, and router children (and so its dev boxes). Not `scratch/` (kept output).
  `WT_STATE_DIR` is `${BBX_STATE_DIR:-$HOME/.cache/beebox}` (`worktree-paths.sh:36`).

## Tracks / scope

### Track 1 — the checkout temp dir, set where sessions start

- **What:** one module owns the path; every session entry point ensures the
  directory and sets the three variables.
- **Direction:**
  - `bin/lib/checkout-tmp.ts`: `checkoutTempDir(checkoutPath)` (name from the path:
    `…/beebox-worktrees/<name>` → `<name>`, the main checkout → `main`);
    `ensureCheckoutTempDir(checkoutPath)` (`mkdir -p`, mode 0700, writes
    `.checkout`, throws `CheckoutTempPathTooLongError` when
    `<dir>/tsx-<uid>/<7 digits>.pipe` exceeds 103 bytes); a CLI
    `node bin/lib/checkout-tmp.ts ensure <checkout path>` printing the dir.
  - `bin/launch-worktree-session` refuses a new name over 40 bytes, so the socket
    check cannot fail for a realistic home path.
  - `launch-session.sh`, both branches after `cd "\$wt_path"`:
    `tmp="\$(node "$LS_MONO/bin/lib/checkout-tmp.ts" ensure "\$wt_path")" || exit 1`,
    then `export TMPDIR="\$tmp" TMP="\$tmp" TEMP="\$tmp"`.
  - Scheduled runs: `schedules-workstream.ts` merges the three variables from
    `ensureCheckoutTempDir(cwd)` into `env` before `execChild` (`:319-322`).
  - SessionStart hook (hand-started Claude sessions): run the same CLI on
    `$CLAUDE_PROJECT_DIR`, then append the three exports to `$CLAUDE_ENV_FILE`.
- **Not covered:** a Codex session started by hand (Codex fires no session hooks,
  `.claude/hooks/auto-sweep.sh:15`); a hand-started Claude session's subagents if
  `CLAUDE_ENV_FILE` does not reach them (undocumented). Launched sessions are
  covered either way: the variables are set before `claude`/`codex` start.
- **Depends on:** Codex with a custom TMPDIR (run above); `launch-session.sh` and
  the scheduled spawn (read, cited above).
- **First chunk:** the module + tests (name from path, `main`, the length error, the
  `.checkout` file), the launcher, and one launched session that runs
  `node -e 'require("fs").mkdtempSync(require("path").join(require("os").tmpdir(),"calib-"))'`
  starting from an absent dir.

### Track 2 — router children (and so dev boxes)

- **What:** each worktree's hub, vite, and no-hub server get the checkout temp dir.
- **Direction:** `worktree-start.ts` `childEnv` sets `TMPDIR`/`TMP`/`TEMP` after
  `...process.env` from `ensureCheckoutTempDir(wt.root)` (imported from
  `bin/lib/checkout-tmp.ts`).
- **Depends on:** the hub and box children pass TMPDIR through (cited above).
- **First chunk:** the change, a `childEnv` unit test, and a dev box chat turn whose
  agent prints `os.tmpdir()`.

### Track 3 — cleanup

- **What:** a checkout temp dir goes with its checkout; idle entries in live ones
  go after 7 days.
- **Direction:**
  - Teardown (`worktree-teardown.sh`, beside `wt_remove_satellites`): trash the
    worktree's checkout temp dir. No retention.
  - `bin/workstreams sweep`: trash a checkout temp dir whose `.checkout` path no
    longer exists (or which has no `.checkout`). The marker names the owner, so a
    name change or a hand-deleted worktree cannot fool it.
  - Daily (`schedules/disk-hygiene`): in each live checkout temp dir, trash a
    top-level entry (file or directory) whose newest mtime is older than 7 days.
    "Newest" covers the entry itself and, for a directory, every descendant, walked
    with `lstat` (a symlink is a leaf, never followed). Not the box `_tmp/` sweeper
    (`beebox/src/core/housekeeping.ts:143-169`): it follows links and ignores a
    directory's own mtime.
- **First chunk:** the age walker as a pure function over an injected `lstat`, with
  tests for: a symlink into a fresh tree (entry still stale, link not followed), a
  directory created today holding old-mtime files (kept), a flat stale file
  (removed); a teardown test in `bin/test/lib/`.

### Track 4 — docs

`scratch/README.md` (temp vs scratch), `bin/AGENTS.md` lifecycle line,
`beebox/src/lib/box-tmp.ts` header (production boxes: unit-private `/tmp`; dev
boxes: the checkout temp dir), the issue.

## Could this be simpler?

Simplest: the launcher export alone. It never cleans up.

Per-box temp dirs (revision 1) separate dev boxes from each other but need a
cleanup owner that outlives a disposable box, and an entry-point list that keeps
growing (serve, pass, backup, direct server, CLI). The checkout already owns every
dev box it runs, and production already isolates boxes; per-box dirs buy
separation that no observed failure needs.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| Socket path too long under the checkout temp dir | Planned | `CheckoutTempPathTooLongError`; new names capped at 40 bytes | Clear |
| Teardown never runs (worktree deleted by hand) | Planned | Sweep: `.checkout` path gone | — |
| Daily sweep removes an entry in use whose newest file is 7 days old | No | No | Silent |
| Two checkouts migrate the same per-user state at once; the migration lock is split | No | No | Silent |
| A hand-started Claude session's subagent writes to the system temp dir | Verify in chunk | Launcher covers launched sessions | Silent |

> **Accepted risks:** the 7-day rule matches macOS's own temp cleanup. The migration
> lock split happens only in dev, only when two checkouts run a first-time state
> migration at once; this machine migrated long ago, and production is unchanged.

## Agent-flow / user-flow edge cases

Walk — the observed leak: a launched session's script calls
`mkdtempSync(join(tmpdir(), "calib-"))` 555 times.
1. `launch.sh` ensures `~/.cache/beebox/tmp/<wt>/` and exports TMPDIR; `claude` starts.
2. Each folder lands there (outside git and Spotlight).
3. Seven days after its last write, the daily sweep trashes each folder; removing
   the worktree trashes the whole dir sooner.

Walk — dev box: router `childEnv` → hub → `engine serve` → agent child (`buildEnv`
passes TMPDIR) → `mktemp` lands in the checkout temp dir.

Walk — smoke test: `smoke-external-box.ts` runs from a session; its box's temp files
land in the session's checkout temp dir; deleting the smoke box leaves them for the
daily sweep or the checkout's removal.

Walk — production: unchanged; `engine serve`, pass, and backup each use their unit's
private `/tmp`.

- Stored state that never clears: the `.checkout` marker, removed with its dir.
- Transition state: none; each track works alone.

## NOT in scope

- Per-box temp dirs in dev: no failure needs them; revisit if two dev boxes collide.
- Production TMPDIR: already unit-private and cleared on stop.
- Moving the migration lock: production is unchanged, and a home-dir lock risks
  root-owned parents (`deploy/add-box.sh:561-566`).
- Spotlight settings: the checkout temp dir is under `~/.cache`, already excluded.

## Open design questions

None.

## Knowledge audits

No agent-facing concept: agents keep `scratch/` for files they keep; implicit temp
moves without them.

## What will hold this after it ships

Unit tests: `checkout-tmp.ts` (name, `main`, length error, marker), router
`childEnv`, the age walker's three shapes. Shell: teardown trashes the checkout temp
dir; sweep trashes one whose `.checkout` path is gone.

## Implementation order

1. Track 1 (module first). 2. Track 2. 3. Track 3. 4. Track 4. Commit per track.

## Rollout shape

First acceptance test (review round 1): in a launched session with the checkout temp
dir absent, create a `calib-` folder, remove the worktree, and confirm the folder is
gone without any other run. Then: a scheduled run and a dev box agent each report
the checkout temp dir from `os.tmpdir()`; `mdfind -onlyin <dir>` finds a known file
there zero times; the daily walker passes its three shapes.
