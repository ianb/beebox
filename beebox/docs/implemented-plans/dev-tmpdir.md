---
title: "One swept temp dir for development"
status: implemented
workstream: opencode-browse-research
issues:
  - ../../../issues/closed/code-quality/2026-11-22-dev-agent-scripts-leave-folders-in-system-tmp.md
---
# One swept temp dir for development

Developer agent sessions, scheduled runs, and dev boxes write temp files to the
macOS per-user temp dir (`/var/folders/<id>/T`). Nothing removes what a script
leaves there, and Spotlight indexes it. This plan points `TMPDIR` for all
development processes at one short, private directory under `~/.cache`, and a
daily job deletes entries idle for 7 days. Production boxes already have a
private, self-clearing `/tmp`; the plan records that and changes nothing there.

**Issues addressed:** `issues/code-quality/2026-11-22-dev-agent-scripts-leave-folders-in-system-tmp.md`.
Related: `issues/closed/docs-and-chores/2026-08-03-one-temp-file-convention-for-agents.md`.
Searched `bin/issues search --all` for "temp directories left behind tmpdir",
"spotlight indexing".

**Revision history.** R3 was checked in cross-model round 3; its four findings
(fixed root, migration lock across a mixed rollout, handoff files, Spotlight timing)
are folded in. R1 (per-box temp dirs under the state dir) leaked a
disposable box's dir and risked a root-owned migration-lock dir on the server.
R2 (one dir per checkout, marker-based cleanup) let the age sweep delete the
marker and then the orphan sweep delete a live checkout's files; a worktree named
`main` collided with the real main checkout; and a nested publish build pushed
tsx's socket to 112 bytes. Cross-model review rounds 1–2 found these. R3 keeps
one dev root: no keys, no markers, one deletion path.

## Implementation notes (2026-11-22)

Implemented in a6d0efae0, 442b8b830, 899231f24. Departures from the text below:

- The root comes from the account's home (`os.userInfo().homedir`, `~$(id -un)`),
  not `$HOME`: test isolation (`beebox/test/helpers/isolate-user-home.ts`) swaps
  `HOME` for a long temp path that broke the 51-byte cap in every launcher test.
  There is no `BBX_DEV_TMPDIR` override.
- "OS default" is no temp variable set, or exactly macOS's
  `/var/folders/<x>/<y>/T`; the effective temp dir follows Node (`TMPDIR`, else
  `TMP`, else `TEMP`). A subdirectory of the default is a deliberate choice.
- The sweep deletes (no Trash): trashed temp files would still fill the disk.
  Each entry is walked and removed in turn; an unreadable entry is kept; the
  root must resolve to itself (no symlinked parent).
- `BBX_OS_TMPDIR` passes the hub-child and box-subprocess allowlists and is
  excluded from production `box.env`.
- A scheduled run reports an unusable root and runs on its incoming temp dir.
- Docs: `scratch/README.md` and `beebox/src/lib/box-tmp.ts`; `bin/AGENTS.md`
  unchanged (agent-file budget).
- Not verified: Spotlight's exclusion of the root (on this Mac Spotlight did not
  index even a control file in `/var/folders` within 90 s); the live router path,
  which applies after the shared router restarts.

## Design

No design section: no person using a box sees a change.

## Smallest fix and budget

Smallest fix: export `TMPDIR` in `bin/lib/launch-session.sh`. It covers launched
sessions only and never removes anything.

Chosen design: three tracks. Estimate: source and tests ~250 changed lines (TS
~120, shell ~40, tests ~90), docs ~30, generated 0. New: `bin/lib/dev-tmp.ts` and
`bin/lib/dev-tmp.sh` (one rule, two languages; see *Could this be simpler?*).
Changed: `launch-session.sh`, `bin/lib/schedules-exec.ts` `scheduleEnv`, a
SessionStart hook, `workstreams-app/src/router/core/worktree-start.ts` `childEnv`,
`beebox/bin/bbx` (dev mode only), `schedules/disk-hygiene/run.ts`.

## Stated preferences this plan trades against

- Boxholder, 2026-11-22: "should we use some other process to figure out where the
  files should go, or store them somewhere proper automatically?" and "yes,
  presumably we should set TMPDIR in boxes too." Dev boxes get the dev root;
  production boxes already have a per-box `/tmp` that systemd clears. Other
  installations (Docker Compose) are a boxholder decision (*Open design questions*).
- Root `AGENTS.md`: agent guidance grows only when pruned. No `AGENTS.md` line.
- Memory "Stop over-engineering rare failures": per-checkout reclamation (R2) is
  dropped; a worktree's leftovers wait at most 7 idle days.

## What already exists

- **Dev launchers.** `bin/lib/launch-session.sh` writes one `launch.sh` for both
  agents: Claude `cd "\$wt_path"` (`:101`) then `claude …` (`:115,117`); Codex
  `cd "\$wt_path"` (`:181`) then `codex …` (`:211-218`).
- **Scheduled runs.** `bin/lib/schedules-exec.ts:35-47` `scheduleEnv` (spreads
  `process.env`, adds `SCHEDULE_*`) is the env of both the schedule's own script
  (`bin/lib/schedules-runner.ts:281-310`) and a launched agent
  (`bin/lib/schedules-workstream.ts:319-322`). launchd starts the tick with only
  `PATH` (`bin/lib/schedules-launchd.ts:69-70`), so TMPDIR is the OS default.
  `schedules/full-suite/checkout.ts:34` makes `full-suite-XXXXXX` under
  `os.tmpdir()`.
- **Claude Code env from hooks.** A SessionStart hook can append `export X=Y` to
  `$CLAUDE_ENV_FILE`; Claude Code sources it before each Bash command
  (code.claude.com/docs/en/hooks). Subagents: not documented. Claude Code's own
  temp files stay under `/tmp` on macOS whatever TMPDIR says (`CLAUDE_CODE_TMPDIR`,
  code.claude.com/docs/en/env-vars).
- **Codex with a custom TMPDIR**, run 2026-11-22: `TMPDIR=<dir> codex exec
  --skip-git-repo-check -s read-only 'Reply with exactly: ok'` exited 0, printed
  `ok`, and wrote its own `.tmp*` files into `<dir>`.
- **Dev router children.** `worktree-start.ts:71-90` `childEnv = { ...readEnvFile(…),
  ...process.env, … }` is the env of the hub/no-hub server (`generation.ts:125,142`)
  and vite (`:174,193`). The hub passes TMPDIR to each box's `engine serve`
  (`beebox/src/hub/supervisor/child-env.ts:52-54,111-122`); box children inherit it
  (`beebox/src/lib/subprocess-allowlist.ts:52-54`, `script-env/core.ts:174-213`).
- **Direct dev serve.** The developer quickstart runs `pnpm bbx engine serve
  ~/boxes/dev1` from a terminal (`beebox/docs/install/developer.md:110`), through
  `beebox/bin/bbx`, whose default mode is the dev checkout (`bin/bbx` header).
- **A caller that sets its own TMPDIR.** Publication's build runs with
  `TMPDIR`/`TMP`/`TEMP` = its private `bbx-publish-prepare-XXXXXX/tmp`
  (`beebox/src/publish/prepare/core/project.ts:26-28,95`).
- **Production boxes.** `beebox/deploy/systemd/box-sandbox.conf:40` `PrivateTmp=yes`,
  installed for `beebox-box@`, `beebox-pass@`, `beebox-backup@`
  (`box-sandbox.conf:3-4`, `deploy/deploy.sh:745`). TMPDIR is set nowhere in
  `deploy/` (`hub/box-env-file.ts:22-25` keeps it out of `box.env`). Box units
  restart on every deploy.
- **Docker Compose installs.** `beebox/docker/compose.yaml` runs `engine serve`
  (`docker/entrypoint.sh:146`) with `restart: unless-stopped` and no `/tmp` mount:
  `/tmp` lives in the container's writable layer until the container is recreated.
- **Daily host job.** `schedules/disk-hygiene/run.ts` runs daily; its cache prune is
  gated to every 7 days or low disk (`:99`).
- **Socket budget.** tsx makes `<TMPDIR>/tsx-<uid>/<pid>.pipe`. With TMPDIR
  `/Users/<17-byte home>/.cache/beebox/tmp` (35 bytes), the deepest known nesting —
  publication's `<root>/bbx-publish-prepare-XXXXXX/tmp/tsx-501/<7-digit pid>.pipe` —
  is 87 bytes; the macOS limit is 103.

## Prior art (external)

macOS's `/var/folders/<id>/T` and systemd's `PrivateTmp` scope temp files to an
owner and clear them. This plan does the same for development. Evaluated-only.

## Ontology

- **Dev temp root** — `$HOME/.cache/beebox/tmp`, fixed (no override: a pointed-elsewhere
  root would aim the sweep at files Bee Box never created), a real directory owned by
  the user with mode 0700. Set as `TMPDIR`/`TMP`/`TEMP` for development processes when
  their TMPDIR is the OS default. Not `scratch/` (kept output), not a box's `_tmp/`.
- **`BBX_OS_TMPDIR`** — the TMPDIR a process had before the dev temp root replaced it.
  Set alongside the three variables. Read only by the migration lock.
- **OS default temp** — TMPDIR unset, or a path under `/var/folders/`. A TMPDIR
  anywhere else is a caller's deliberate choice and is kept.

## Tracks / scope

### Track 1 — set the dev temp root at every development entry point

- **Direction:**
  - `bin/lib/dev-tmp.ts`: `devTempRoot()`, `isOsDefaultTemp(tmpdir)`,
    `devTempEnv(env): Record<string, string>` (the three variables when
    `isOsDefaultTemp(env.TMPDIR)`, else `{}`), and `ensureDevTempRoot()` (`mkdir -p`,
    mode 0700; refuses an existing root that is a symlink, owned by another user, or not
    0700; throws `DevTempRootTooLongError` when the root exceeds 51 bytes, which keeps
    the nesting above at most 103 bytes — 87 for this machine's 35-byte root).
    `devTempEnv` also sets `BBX_OS_TMPDIR` to the replaced value (or `os.tmpdir()`'s
    platform default when TMPDIR was unset).
  - `beebox/src/lib/state-migration.ts:65-69` `migrationLockPath` uses
    `process.env.BBX_OS_TMPDIR ?? os.tmpdir()`, so a process under the dev root and an
    older checkout still under `/var/folders` take the same lock (review round 3: a
    mixed rollout otherwise split it). Production never sets it.
  - `bin/lib/dev-tmp.sh`: `dev_tmp_export` — the same rule in shell for shell entry
    points (an `ensure` + `export` with no Node start).
  - Entry points:
    1. `launch-session.sh`, both branches, after `cd "\$wt_path"`: `dev_tmp_export`.
    2. `scheduleEnv`: `Object.assign(env, devTempEnv(env))` after `ensureDevTempRoot()`
       — covers schedule scripts and scheduled agents alike.
    3. SessionStart hook (hand-started Claude sessions): `dev_tmp_export`, then append
       the three exports to `$CLAUDE_ENV_FILE`.
    4. Router `childEnv`: `...devTempEnv(childEnv)` after `...process.env`
       (`ensureDevTempRoot()` once at router start).
    5. `beebox/bin/bbx`, dev-checkout mode only (not packed, not `BBX_CLI_PREBUILT`):
       source `$PROJECT_DIR/../bin/lib/dev-tmp.sh` when it exists, then
       `dev_tmp_export`. Covers `pnpm bbx engine serve` from a terminal.
- **Not covered:** a Codex session started by hand outside the launcher (Codex fires
  no session hooks, `.claude/hooks/auto-sweep.sh:15`; but any `bbx` it runs is
  covered by entry 5); a hand-started Claude session's subagents if `CLAUDE_ENV_FILE`
  does not reach them.
- **Depends on:** the files and lines above (read); Codex with a custom TMPDIR (run).
- **First chunk:** `dev-tmp.ts` + tests (OS-default detection: unset, `/var/folders/…`,
  a deliberate path kept; length error), `dev-tmp.sh`, entries 1–2.

### Track 2 — daily sweep

- **Direction:** `schedules/disk-hygiene/run.ts`, every day (not behind the 7-day
  prune gate): delete each top-level entry of the dev temp root whose newest mtime is
  older than 7 days. "Newest" covers the entry itself and, for a directory, every
  descendant, walked with `lstat` (a symlink is a leaf, never followed). The root
  itself is never removed. Exempt: chat session-ID handoff files
  (`bbx-chat-session-*.id`, `beebox/src/core/chat/session/id-file.ts:60`), written
  once and read for the life of a chat subprocess, which can exceed 7 days; their
  owner removes them on subprocess exit. Not the box `_tmp/` sweeper
  (`beebox/src/core/housekeeping.ts:143-169`): it follows links and ignores a
  directory's own mtime.
- **First chunk:** the walker as a pure function over an injected `lstat`, tests for:
  a symlink into a fresh tree (stays stale; link not followed), a directory created
  today holding old-mtime files (kept), a stale flat file (removed), a fresh file next
  to stale ones (only the stale go), an aged handoff file next to an aged ordinary
  file (only the ordinary one goes).

### Track 3 — docs

`scratch/README.md` (temp vs scratch), `bin/AGENTS.md` one line on the dev temp root,
`beebox/src/lib/box-tmp.ts` header (production: unit-private `/tmp`; dev: the dev
temp root), the issue.

## Could this be simpler?

Simplest: launcher export only — never cleans up, misses schedules, dev boxes, and
direct serve.

Per-checkout dirs (R2) reclaim a removed worktree's files immediately, but need an
owner key and a marker, and each added a way to delete a live checkout's files. A
7-day wait is the cost of dropping them.

`dev-tmp.ts` and `dev-tmp.sh` state one rule twice. The shell copy keeps a Node
start out of every `bbx` call and every launch; the rule is two lines (root path and
the `/var/folders/` test). Both get the same table of test cases.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| Root path too long for nested sockets | Planned | `DevTempRootTooLongError` | Clear |
| An in-use entry whose newest file is 7 days old is swept | No | No | Silent |
| An older checkout (OS-default TMPDIR) and an updated one migrate the same state at once | Planned (two TMPDIRs, one lock path) | `BBX_OS_TMPDIR` keeps one lock path | — |
| The root is a symlink or not private | Planned | `ensureDevTempRoot` refuses | Clear |
| A hand-started Claude session's subagent writes to the OS default | Verify in chunk | Launched sessions covered | Silent |
| The two rule copies drift | Planned (shared case table) | No | Silent |

> **Accepted risk:** the 7-day idle rule matches macOS's own temp cleanup.

The migration lock does not split: it keys on `BBX_OS_TMPDIR`, the same
`/var/folders` path every process used before.

## Agent-flow / user-flow edge cases

Walk — the observed leak: a launched session's script calls
`mkdtempSync(join(tmpdir(), "calib-"))` 555 times. The launcher exported the dev
root; each folder lands in `~/.cache/beebox/tmp/` (outside git and Spotlight); the
daily sweep deletes each folder 7 days after its last write.

Walk — dev box: router `childEnv` → hub → `engine serve` → agent child → `mktemp` in
the dev root.

Walk — `pnpm bbx engine serve ~/boxes/dev1` in a terminal: `bin/bbx` dev mode exports
the dev root before `exec node`.

Walk — publication build under a dev box: `project.ts` sets its own TMPDIR (not the
OS default), so nothing replaces it; its tsx socket is at most 103 bytes at the
51-byte root cap, 87 on this machine.

Walk — production: unchanged.

- Stored state that never clears: none.
- Transition state: each entry point works alone.

## NOT in scope

- Per-box or per-checkout temp dirs (R1, R2): see *Could this be simpler?*.
- Production TMPDIR: already unit-private and cleared on stop.
- Moving the migration lock elsewhere: `BBX_OS_TMPDIR` keeps its existing path.

## Open design questions

- **Docker Compose installs (boxholder decision).** `/tmp` survives container
  restarts until recreation (an upgrade recreates it). Options: leave as is (lean);
  add a `tmpfs: /tmp` mount (uses RAM; large temp files such as rendered frames or
  Docling input could exhaust it); or point TMPDIR at a box-volume path swept by
  wakeup housekeeping.

## Knowledge audits

No agent-facing concept.

## What will hold this after it ships

Unit tests: `dev-tmp.ts` (OS-default detection, kept deliberate value, length
error), the same case table run against `dev-tmp.sh`, the walker's four shapes,
`scheduleEnv`, router `childEnv`.

## Implementation order

1. Track 1 (`dev-tmp.ts`/`.sh`, then entries 1–5). 2. Track 2. 3. Track 3. Commit per
track.

## Rollout shape

Acceptance: (1) with the dev root absent, a launched session's first Bash command
runs the `calib-` mkdtemp and the folder's parent is the dev root; (2) a Claude
session started by hand from a shell whose TMPDIR is `/var/folders/…`, with the root
absent, does the same through the hook; (3) a script-only scheduled run reports the
dev root from `os.tmpdir()`; (4) `pnpm bbx engine serve` from a terminal, and a dev
box agent under the router, each report it; (5) Spotlight: `mdfind` finds a uniquely
named control file in an indexed folder, and, after the control file shows up (so
indexing has caught up), finds a uniquely named file in the dev root zero times; (6) the walker's tests pass and one manual run deletes an aged
entry and keeps a fresh one.
