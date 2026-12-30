#!/usr/bin/env bash
set -euo pipefail

# Deploy a git COMMIT to the server via rsync — never the working tree.
#
# The old mechanism rsynced the invoking working tree directly, so a dirty tree
# (or a mid-deploy edit) could ship source that matched no commit and lie in
# deploy-info.json. This version builds from a persistent "build checkout" that
# we reset to the target ref before building, and rsyncs FROM that checkout. The
# user's active working tree is never touched, cleaned, or rebuilt by a deploy.
#
# The build checkout is a standalone local `git clone --shared`, NOT a git
# worktree. A worktree shares the main repo's `.git/worktrees/` bookkeeping,
# which concurrent worktree ops (sessions spinning up, cleanup hooks, sweep,
# Claude Code's own `git worktree remove`) kept corrupting mid-creation, failing
# the deploy — see the Build-checkout lifecycle section below and
# issues/bugs/2026-07-10-deploy-checkout-transient-index-lock.md.
#
# Mechanism:
#   * `--ref <ref>` (default: HEAD of the invoking repo) is resolved to a full
#     SHA immediately, so a commit landed mid-deploy can't produce a mixed ship.
#   * The build checkout lives at <main-repo-root>/.deploy-checkout and is SHARED
#     across every worktree of this repo (keyed to the shared git common dir), so
#     concurrent deploys reuse one clone + one warm node_modules. `--shared`
#     points its object store at the main repo, so a just-committed sha needs no
#     fetch and no object copy.
#   * Per deploy we `checkout --detach <sha>` + `git clean -fdx` (preserving only
#     node_modules and the meta file) so a stale gitignored dist/ from a previous
#     ref can never ship — that clean is the whole point: it kills the "commit-X
#     source, commit-Y artifacts" lie the old design allowed.
#   * node_modules is preserved across deploys so the frozen install stays a fast
#     reconcile; it's wiped only when pnpm-lock.yaml or patches/ changed between
#     the last and current ref (patch-package mutates files inside node_modules,
#     so reuse across such a change is unsafe).
#   * deploy-info.json records a hash GUARANTEED to be exactly what shipped, plus
#     the raw requested ref so a rollback (`deploy.sh --ref <old-sha>`) is
#     recognizable in deploy-history.json.
#
# Only target.env, the failure trap/notify, and the lock/meta files stay keyed to
# the invoking repo; EVERYTHING built or synced comes from the build checkout.
#
# Usage: ./deploy/deploy.sh [--ref <ref>] [--skip-restart]

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"   # beebox within the invoking tree
MONO_DIR="$(cd "$REPO_DIR/.." && pwd)"     # the invoking tree's monorepo root

# Surface failures. This usually runs backgrounded from the post-commit hook,
# with stdout/err going to a per-run log under deploy/.deploy-logs/ (symlinked as
# deploy/.last-deploy.log) that nobody watches — so on any non-zero exit, echo a
# "Deploy failed" line (the poll pattern in deploy/AGENTS.md keys off it) AND
# fire a desktop notification. Skipped when run interactively — you already see
# the output. The notifier is whatever BBX_DEPLOY_NOTIFY names in target.env
# (invoked as `<cmd> <title> <message>`); unset means no notification, which is
# the default on a machine that has no opinion about desktop alerts.
LOG_HINT="beebox/deploy/.last-deploy.log"
notify() {  # $1=title  $2=message
  [ -t 1 ] && return 0
  [ -n "${BBX_DEPLOY_NOTIFY:-}" ] || return 0
  $BBX_DEPLOY_NOTIFY "$1" "$2" >/dev/null 2>&1 || true
}
# shellcheck source=beebox/deploy/deploy-outcome.sh
. "$SCRIPT_DIR/deploy-outcome.sh"

# One JSON line per deploy that took the lock, so "are deploys getting slower"
# has an answer: start, end, outcome, and the downtime window the server
# measured (null when the run never reached activation). Written from the exit
# trap and from the success path; a SIGKILLed run writes nothing, which
# `.last-deployed-sha` below already makes visible.
DEPLOY_RECORD="$SCRIPT_DIR/.deploy-logs/deploys.jsonl"
DEPLOY_STARTED_AT=""
CONTROL_LOG=""
record_deploy() {  # $1=outcome  $2=exit code
  [ -n "$DEPLOY_STARTED_AT" ] || return 0
  local down=""
  if [ -n "$CONTROL_LOG" ] && [ -f "$CONTROL_LOG" ]; then
    down="$(sed -n 's/^Deploy window: down \([0-9][0-9]*\)s .*/\1/p' "$CONTROL_LOG" | tail -n 1)"
    rm -f "$CONTROL_LOG"
  fi
  mkdir -p "$(dirname "$DEPLOY_RECORD")"
  printf '{"startedAt":"%s","endedAt":"%s","sha":"%s","outcome":"%s","exit":%d,"downSeconds":%s}\n' \
    "$DEPLOY_STARTED_AT" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "${SHA:-}" "$1" "$2" "${down:-null}" \
    >> "$DEPLOY_RECORD" || true
}

# Progress lines carry a UTC time, so a slow step can be located in the log.
step() {
  echo "[$(date -u +%H:%M:%SZ)] $*"
}

# The trap also releases the deploy lock (LOCK_HELD is set only after the lock
# is actually taken, further below). If a held deploy fails after a newer request was
# recorded, it still hands off to that request: otherwise the non-blocking lock
# loser has already exited successfully and nobody remains to deploy the newest
# ref. The failed attempt remains explicit before the chained attempt begins.
#
# An interrupt is recorded by the signal traps below, not inferred from the exit
# code (see deploy-outcome.sh).
INTERRUPTED_BY=""
deploy_exit() {
  local rc=$?
  trap - EXIT
  if [[ -n "${REMOTE_SCRIPT:-}" ]]; then rm -f "$REMOTE_SCRIPT"; fi
  local held="${LOCK_HELD:-}"
  if [ -n "$held" ]; then
    rm -rf "${LOCK_FILE:-}"
    LOCK_HELD=""
  fi
  if [ "$rc" -eq 0 ]; then
    return
  fi

  local outcome
  outcome="$(deploy_outcome "$rc" "$INTERRUPTED_BY")"
  if [ -n "$held" ]; then record_deploy "$outcome" "$rc"; fi
  case "$outcome" in
    interrupted)
      echo "Deploy interrupted (SIG$INTERRUPTED_BY) — not a failure; the next landing's deploy covers this ref."
      notify "⏸ beebox deploy interrupted" "SIG$INTERRUPTED_BY — the next landing redeploys; see $LOG_HINT"
      ;;
    unreachable)
      echo "Deploy failed (exit 255: the server could not be reached over ssh)"
      notify "❌ beebox deploy FAILED" "server unreachable over ssh — see $LOG_HINT"
      ;;
    *)
      echo "Deploy failed (exit $rc)"
      notify "❌ beebox deploy FAILED" "exit $rc — see $LOG_HINT"
      ;;
  esac

  local newer=""
  if [ -n "$held" ] && [ -n "${REQUESTED_FILE:-}" ] && [ -n "${SHA:-}" ]; then
    newer="$(cat "$REQUESTED_FILE" 2>/dev/null || true)"
  fi
  # An interrupt means an operator or supervisor deliberately stopped the run.
  # Do not turn Ctrl-C/SIGTERM into a fresh full deploy behind their back.
  # Every other failure, including an unreachable server, hands off.
  if [ "$outcome" != interrupted ] && [ -n "$newer" ] && [ "$newer" != "$SHA" ]; then
    echo "Deploy superseded by $newer — chaining after failed attempt."
    if [ -t 1 ]; then
      "$0" --ref "$newer" --chained || true
    else
      "$0" --ref "$newer" --chained >>"$SCRIPT_DIR/.last-deploy.log" 2>&1 || true
    fi
  fi
  exit "$rc"
}
on_signal() {  # $1=signal name  $2=signal number
  INTERRUPTED_BY="$1"
  exit $((128 + $2))
}
trap deploy_exit EXIT
trap 'on_signal INT 2' INT
trap 'on_signal TERM 15' TERM
trap 'on_signal HUP 1' HUP

# The deploy target lives in a gitignored deploy/target.env, and its presence is
# what makes this machine one that deploys at all. Absent, this is not a
# misconfiguration to repair — it is a checkout with no server — so require_
# deploy_target exits with the setup instructions and a pointer at the
# container install path. Stays keyed to the invoking tree: target.env exists
# only in real checkouts, not the (git-clean) build checkout below.
# shellcheck source=beebox/deploy/deploy-target.sh
. "$SCRIPT_DIR/deploy-target.sh"
# NO_FALLBACK: the diagnostics may borrow the main checkout's target from a
# worktree; deploying must not, or `deploy.sh` run from a worktree would ship
# an unlanded branch to production.
BBX_DEPLOY_NO_FALLBACK=1 require_deploy_target "$SCRIPT_DIR"
SSH_TARGET="$BBX_DEPLOY_SSH_TARGET"
INSTALL_DIR="$BBX_DEPLOY_INSTALL_DIR"
# Keepalives on every connection to the server (ssh here, and rsync's ssh).
# Without them a dropped connection (laptop sleep, network change) left the
# control ssh waiting forever with the deploy lock held: the server side had
# already died, and no later deploy could start (twice on 2026-11-12). Now a
# dead connection fails within about two minutes, exit 255, and the EXIT trap
# reports it and releases the lock.
SSH_KEEPALIVE=(-o ServerAliveInterval=30 -o ServerAliveCountMax=4)
ssh() { command ssh "${SSH_KEEPALIVE[@]}" "$@"; }
export RSYNC_RSH="ssh ${SSH_KEEPALIVE[*]}"


# The latest-wins lock below is a lock DIRECTORY holding the owner's pid.
# `mkdir` is atomic on POSIX, and a directory needs no external tool: this used
# to call shlock(1), which is a macOS-only path (flock is the natural choice
# but stock macOS lacks it), so a deploy from anything but a Mac died on
# "shlock: command not found" deep inside the run.
#
# take_deploy_lock is non-blocking and breaks a lock whose owner is gone,
# matching shlock's PID-liveness behavior. Breaking is done by RENAMING the
# stale directory aside before removing it, so two deploys that both judge a
# lock stale cannot have the loser delete the winner's fresh lock — only one
# rename can succeed. A lock with no readable pid is stale too: that is a
# creator that died between the mkdir and the write. (A leftover lock FILE from
# a pre-2026-09 deploy takes the same path and is cleaned up on first use.)
take_deploy_lock() {  # $1 = lock directory
  local lock="$1" owner stale
  if mkdir "$lock" 2>/dev/null; then
    echo $$ > "$lock/pid"
    return 0
  fi
  owner="$(cat "$lock/pid" 2>/dev/null || true)"
  if [ -n "$owner" ] && kill -0 "$owner" 2>/dev/null; then
    return 1
  fi
  stale="$lock.stale.$$"
  if mv "$lock" "$stale" 2>/dev/null; then
    echo "Breaking a stale deploy lock (owner ${owner:-unknown} is gone)."
    rm -rf "$stale"
  fi
  if mkdir "$lock" 2>/dev/null; then
    echo $$ > "$lock/pid"
    return 0
  fi
  return 1
}

# --- Argument parsing -------------------------------------------------------
# --skip-frontend is intentionally gone: it's incompatible with "ref == prod"
# (the frontend build is the price of a truthful deploy, and it's backgrounded
# anyway).
RAW_REF="HEAD"          # the ref as requested, recorded verbatim in deploy-info
SKIP_RESTART=false
CHAINED=false           # internal: set by the end-of-run chain re-exec, never by hand
REQUEST_RECORDED=false  # internal: the main hook already stamped latest intent
while [[ $# -gt 0 ]]; do
  case "$1" in
    --chained)
      CHAINED=true
      shift
      ;;
    --request-recorded)
      REQUEST_RECORDED=true
      shift
      ;;
    --ref)
      if [[ $# -lt 2 ]]; then
        echo "deploy: --ref requires a value" >&2
        exit 1
      fi
      RAW_REF="$2"
      shift 2
      ;;
    --skip-restart)
      SKIP_RESTART=true
      shift
      ;;
    *)
      echo "deploy: unknown argument '$1' (usage: deploy.sh [--ref <ref>] [--skip-restart])" >&2
      exit 1
      ;;
  esac
done

# Resolve the requested ref to a FULL sha immediately, against the invoking repo.
# Everything downstream keys off this sha, so a commit landed mid-deploy can't
# produce a mixed ship. Fail loud if the ref doesn't resolve to a commit.
if ! SHA=$(git -C "$MONO_DIR" rev-parse --verify --quiet "${RAW_REF}^{commit}"); then
  echo "deploy: could not resolve ref '$RAW_REF' to a commit in $MONO_DIR" >&2
  exit 1
fi

# --- Build-checkout location ------------------------------------------------
# The checkout is shared across all worktrees of this repo, so key it to the
# shared git common dir (identical for the main checkout and every linked
# worktree) rather than to MONO_DIR (the invoking tree, which varies). The common
# dir is <main-repo-root>/.git; strip the trailing /.git to get the main root.
GIT_COMMON_DIR="$(git -C "$MONO_DIR" rev-parse --path-format=absolute --git-common-dir)"
MAIN_ROOT="${GIT_COMMON_DIR%/.git}"
CHECKOUT="$MAIN_ROOT/.deploy-checkout"
META_FILE="$CHECKOUT/.deploy-last-sha"   # last-installed sha; drives clean-reinstall + git-clean keep
LOCK_FILE="$MAIN_ROOT/.deploy-checkout.lock"
REQUESTED_FILE="$MAIN_ROOT/.deploy-requested"

# checkout_belongs_to_repo: true iff the persistent checkout's root .git file
# points at a worktree gitdir under THIS repo's common dir. A repo move/rename
# (the exact failure that once bit server-ip) leaves the old absolute gitdir dangling,
# so this catches it and we recreate from scratch below.
checkout_belongs_to_repo() {
  # $CHECKOUT is a standalone local clone (its own `.git` DIR), not a worktree.
  # It belongs to this repo iff its shared object store (alternates) points at
  # the current main repo's objects. A mismatch (repo moved, or a leftover
  # worktree-form `.git` gitlink from the old design) triggers a wipe + reclone.
  [ -d "$CHECKOUT/.git" ] || return 1
  local alt="$CHECKOUT/.git/objects/info/alternates"
  [ -f "$alt" ] || return 1
  local line resolved_alt resolved_want
  read -r line < "$alt" || return 1
  resolved_alt="$(cd "$line" 2>/dev/null && pwd -P)" || return 1
  resolved_want="$(cd "$GIT_COMMON_DIR/objects" 2>/dev/null && pwd -P)" || return 1
  [ "$resolved_alt" = "$resolved_want" ]
}

# --- Locking: latest-wins ---------------------------------------------------
# Record the requested sha (plain overwrite — last writer wins; a manual
# rollback to an OLDER sha is still the LATEST intent, which is why this is
# write-time ordering, not commit ancestry), then try to take the lock. The
# lock is non-blocking, so a loser doesn't queue: it exits, trusting the current
# holder to CHAIN — after finishing, the holder re-reads .deploy-requested and
# re-execs itself (see end of script). This collapses a rapid `main` commit
# burst to at most one extra deploy, always ending on the latest requested ref.
# A stale lock from a crashed deploy is broken by take_deploy_lock's PID
# liveness check.
#
# A CHAINED invocation does NOT stamp the file: it carries no new intent, it
# only relays whatever is currently requested. (If it re-stamped, a stale sha
# read just before the re-exec could clobber a newer concurrent request and the
# final deployed state would silently regress.)
if [[ "$CHAINED" != true && "$REQUEST_RECORDED" != true ]]; then
  echo "$SHA" > "$REQUESTED_FILE"
fi
if ! take_deploy_lock "$LOCK_FILE"; then
  echo "Deploy superseded: $SHA queued; another deploy holds $LOCK_FILE and will chain to it."
  exit 0
fi
LOCK_HELD=1
DEPLOY_STARTED_AT="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
# Deploy the latest REQUESTED sha, not necessarily our own. For a chained run
# this is the main mechanism (pick up whatever is requested right now); for a
# normal run it catches the race where we won the lock against an invocation
# that stamped a newer sha just before losing.
REQUESTED="$(cat "$REQUESTED_FILE" 2>/dev/null || echo "$SHA")"
if [[ -n "$REQUESTED" && "$REQUESTED" != "$SHA" ]]; then
  echo "Latest requested sha is $REQUESTED — deploying it instead of $SHA."
  SHA="$REQUESTED"
  RAW_REF="$REQUESTED"
fi

step "Deploying ref '$RAW_REF' ($SHA) from build checkout $CHECKOUT"

# The per-box layout (one Linux user and socket unit per box) is the only
# server shape this script ships to. Refuse a host that predates it before
# anything is built, uploaded or stopped.
step "Checking server layout..."
ssh "$SSH_TARGET" bash -s <<'LAYOUTCHECK'
set -euo pipefail
if ! id beebox-sched >/dev/null 2>&1 || [[ ! -d /var/lib/beebox ]] || ! getent group beebox-boxes >/dev/null; then
  echo "  FAILED: This host predates the per-box layout (one user and unit per box)." >&2
  echo "  Provision a new host from deploy/hetzner/cloud-init.yaml; the one-time migration script was removed after the last host migrated (2026-10-25)." >&2
  exit 1
fi
LAYOUTCHECK

# First reclaim deploy-owned caches so a previous accumulation cannot lock out
# the cleanup that repairs it. Best-effort here: the hard post-install prune
# below is authoritative, while this recovery pass may be running on a full
# filesystem with partially broken tools.
# The root store is pruned only when disk is low (see ROOT_STORE_PRUNE_BELOW_PCT
# at the post-install prune for why).
step "Pruning deploy package caches before disk gate..."
ssh "$SSH_TARGET" bash -s <<'PREFLIGHTCLEAN'
free_pct=$(df -Pk / | awk 'NR == 2 { print int($4 * 100 / $2) }')
if [[ "$free_pct" =~ ^[0-9]+$ ]] && (( free_pct >= 30 )); then
  echo "  Keeping the root pnpm store (${free_pct}% of / free)"
else
  pnpm store prune || echo "  WARNING: root pnpm store preflight prune failed" >&2
fi
sudo -u beebox -H bash -lc 'cd /home/beebox && pnpm store prune' \
  || echo "  WARNING: Bee Box pnpm store preflight prune failed" >&2
if sudo -u beebox -H bash -lc 'command -v uv >/dev/null 2>&1'; then
  sudo -u beebox -H bash -lc 'cd /home/beebox && uv cache clean' \
    || echo "  WARNING: Bee Box uv cache preflight clean failed" >&2
fi
PREFLIGHTCLEAN

# Refuse to make a low-disk incident worse. This runs before either local or
# remote installs. The 15%-free entry gate stays meaningful across differently
# sized hosts; its 3 GiB floor preserves minimum package/temp/write headroom.
step "Checking server disk headroom..."
ssh "$SSH_TARGET" bash -s <<'DISKCHECK'
set -euo pipefail
read -r total_kib free_kib < <(df -Pk / | awk 'NR == 2 { print $2, $4 }')
if [[ ! "$total_kib" =~ ^[0-9]+$ || ! "$free_kib" =~ ^[0-9]+$ ]]; then
  echo "  FAILED: could not determine free disk space for /" >&2
  exit 1
fi
threshold_kib=$((total_kib * 15 / 100))
floor_kib=$((3 * 1024 * 1024))
(( threshold_kib < floor_kib )) && threshold_kib=$floor_kib
if (( free_kib < threshold_kib )); then
  free_gib=$(awk -v kib="$free_kib" 'BEGIN { printf "%.1f", kib / 1024 / 1024 }')
  threshold_gib=$(awk -v kib="$threshold_kib" 'BEGIN { printf "%.1f", kib / 1024 / 1024 }')
  echo "  FAILED: only ${free_gib} GiB free on /; deploy requires ${threshold_gib} GiB (15% capacity, 3 GiB minimum)." >&2
  echo "  Free disk space, then rerun the deploy." >&2
  exit 1
fi
free_gib=$(awk -v kib="$free_kib" 'BEGIN { printf "%.1f", kib / 1024 / 1024 }')
threshold_gib=$(awk -v kib="$threshold_kib" 'BEGIN { printf "%.1f", kib / 1024 / 1024 }')
echo "  Disk headroom OK: ${free_gib} GiB free (deploy threshold: ${threshold_gib} GiB)."
DISKCHECK

# --- Build-checkout lifecycle (persistent local --shared clone) -------------
# `.deploy-checkout` is a SEPARATE local clone, NOT a git worktree — deliberately.
# A worktree shares the main repo's `.git/worktrees/` bookkeeping, which every
# concurrent worktree op mutates: worktree sessions spinning up, cleanup hooks,
# `bin/workstreams sweep`, AND Claude Code's own `git worktree remove` on session
# exit. Those repeatedly corrupted the worktree mid-creation and failed the prod
# deploy (ENOTDIR on `.git/index`). A clone has its OWN `.git` dir and is immune
# to all of it — no serialization/backoff/lock needed. `--shared` points its
# object store at the main repo via alternates, so a just-committed $SHA is
# visible with no fetch and no object copy; node_modules persists across deploys
# (gitignored; untouched by checkout/clean).
# See issues/bugs/2026-07-10-deploy-checkout-transient-index-lock.md.
CHECKOUT_FRESH=false
if [ ! -d "$CHECKOUT/.git" ] || ! checkout_belongs_to_repo; then
  step "Creating build clone at $CHECKOUT (shared object store)..."
  rm -rf "$CHECKOUT"
  git clone --shared --quiet --no-checkout "$MAIN_ROOT" "$CHECKOUT"
  CHECKOUT_FRESH=true
fi

# Point the clone at $SHA. Objects are shared with the main repo, so a
# just-committed sha resolves with no fetch.
git -C "$CHECKOUT" checkout --detach --quiet "$SHA"

# Clean stale ignored/untracked (notably a previous ref's `dist/`, which must
# never ship) except node_modules and the meta file. Skipped on a fresh clone —
# nothing stale yet, and node_modules doesn't exist until the install below.
if [[ "$CHECKOUT_FRESH" != true ]]; then
  git -C "$CHECKOUT" clean -fdx -e node_modules -e .deploy-last-sha .
fi

# --- Clean-reinstall trigger ------------------------------------------------
# patch-package mutates files inside node_modules, so reusing node_modules across
# a pnpm-lock.yaml or patches/ change (notably a rollback) is unsafe. Wipe all
# node_modules trees (root + workspace members) when the lockfile or patches
# differ between the last-installed sha and this one — or when the meta file is
# missing/invalid (we can't prove the tree is safe to reuse).
NEED_CLEAN_INSTALL=false
if [ -f "$META_FILE" ]; then
  LAST_SHA="$(cat "$META_FILE")"
  if ! git -C "$CHECKOUT" rev-parse --verify --quiet "${LAST_SHA}^{commit}" >/dev/null; then
    NEED_CLEAN_INSTALL=true
  elif ! git -C "$CHECKOUT" diff --quiet "$LAST_SHA" "$SHA" -- pnpm-lock.yaml patches/; then
    NEED_CLEAN_INSTALL=true
  fi
else
  NEED_CLEAN_INSTALL=true
fi
if [[ "$NEED_CLEAN_INSTALL" == true ]]; then
  step "Lockfile/patches changed (or first install) — wiping checkout node_modules for a clean reinstall..."
  rm -rf "$CHECKOUT/node_modules" \
         "$CHECKOUT/personal-vibe-check/node_modules" \
         "$CHECKOUT/tap-check/node_modules" \
         "$CHECKOUT/beebox/node_modules" \
         "$CHECKOUT/beebox/src/frontend/node_modules"
fi

# Reconcile the BUILD CHECKOUT's node_modules to the committed lockfile before
# any build. A just-merged dependency change (added/removed dep) otherwise builds
# the frontend/cards package against stale modules and fails — this has bitten the
# auto-deploy repeatedly. Frozen so it's deterministic and never rewrites the
# lockfile; a no-op when already in sync. HUSKY=0 skips the hook install.
step "Reconciling build-checkout deps..."
(cd "$CHECKOUT" && HUSKY=0 pnpm install --frozen-lockfile --silent)

# Record the sha we just installed against, so the next deploy can decide whether
# node_modules is safe to reuse. Only written after a successful install.
echo "$SHA" > "$META_FILE"

# Build frontend from the checkout (always — no skip). Vite empties its outDir,
# but the git clean above already removed any stale dist as well.
step "Building frontend..."
(cd "$CHECKOUT/beebox/src/frontend" && pnpm --silent build)

# Build the CLI bundle from the checkout before syncing. dist/ is rsynced (not
# excluded), and while the server runs bbx via tsx (not the bundle), it DOES need
# dist/cards/index.js on disk: box-local schema files import `beebox/cards`,
# which package.json `exports` maps to ./dist/cards/index.js (a plain-JS build of
# the card-primitive layer, emitted by build-cli.ts alongside dist/cli.mjs). If
# that file is missing or stale on the server, every box-local schema fails to
# load. Building here keeps dist/ in lockstep with the source we rsync.
step "Building CLI bundle (dist/cli.mjs + dist/cards)..."
(cd "$CHECKOUT/beebox" && node src/scripts/build-cli/build/bundle.ts >/dev/null)
# The type declarations the exports map names (dist/exports/*.d.ts and what
# they import). Nothing at run time reads them; a box's own `tsc` does, to
# check a schema, a trick or a source recipe against `beebox/cards`,
# `beebox/schema` and `beebox/sources`. Without them every such import is
# untyped on the server.
step "Building type declarations for box code (dist/**/*.d.ts)..."
(cd "$CHECKOUT/beebox" && pnpm --silent build:declarations)
# box-docs/ (the engine's reference docs, gitignored) rides along in the rsync
# the same way dist/ does. Any bbx engine activity on the server would rewrite it,
# the per-box docs refresh below runs once per box, so build it once here
# rather than rely on that.
step "Building package reference docs (box-docs/)..."
(cd "$CHECKOUT/beebox" && node --import tsx src/scripts/build-box-docs.ts)
# The page nginx serves while the services are stopped. The server fills in the
# start time when the window opens (deploy/server-bin/bbx-deploy-window).
step "Building deploy page (dist/deploy-page.html)..."
(cd "$CHECKOUT/beebox" && node src/scripts/build-deploy-page.ts)

# Upload separately; activation below runs only after fleet admission drains.
STAGE_DIR="${INSTALL_DIR}.deploy-stage"
# Each deploy installs into its own release beside the live one, and
# /opt/beebox becomes a link to it in one rename (docs/server/deploying.md,
# "Releases"). The helper that builds, switches and rolls back releases runs
# on the server as root, from files this deploy installs.
RELEASE_NAME="$(date -u +%Y%m%dT%H%M%SZ)-${SHA:0:12}"
RELEASE="${INSTALL_DIR}.releases/$RELEASE_NAME"
RELEASES_LIB=/usr/local/lib/beebox/deploy-releases
RELEASES_CLI="$RELEASES_LIB/cli.ts"
# shellcheck disable=SC2029
ssh "$SSH_TARGET" "mkdir -p '$STAGE_DIR'"

RSYNC_OPTS=(-az --delete
  # rsync runs as root over ssh, and -a preserves the sender's (local dev
  # machine's) numeric uid/gid by default. Without this, /opt/beebox ends
  # up owned by the deploying laptop's local uid; the tree belongs to
  # `beebox` (the chown pass below). Box installs never chmod it: each box
  # links a box-owned engine shim (deploy/server-bin/bbx-box-install).
  # --chown isn't available in the local macOS rsync (openrsync, no 3.1+
  # extensions) — --no-owner --no-group plus an explicit chown pass below
  # is the portable equivalent.
  --no-owner --no-group
  --exclude node_modules
  --exclude .git
  --exclude '*.secret.json'
  --exclude '*.state.json'
  --exclude '.last-deploy.log'
  --exclude '.env'
  --exclude '.thinking/'
  --exclude '.claude/'
  --exclude 'deploy-info.json'
  --exclude 'deploy-history.json'
  # target.env and the per-run logs never exist in the git-clean build checkout,
  # so these excludes are belt-and-suspenders — but stated explicitly so the
  # --delete semantics are documented: neither is a build artifact, and neither
  # should ever be pushed to (or deleted from) the server based on the checkout.
  --exclude 'deploy/target.env'
  --exclude 'deploy/server-ip'
  --exclude 'deploy/.deploy-logs'
  # pub-worker is a Cloudflare Worker the box server uploads as the prebuilt
  # dist/pub-worker.js bundle (built above with the CLI); its source is NOT run
  # on the box server. Excluding its dir makes it an absent workspace member on
  # prod, so the root `pnpm install --frozen-lockfile` skips its heavy CF
  # toolchain (workerd, wrangler) — same "partial workspace installs fine" path
  # as browse/agent-browser-typed above. It stays in pnpm-workspace.yaml for local dev.
  --exclude 'pub-worker'
)

# Sync monorepo packages FROM THE BUILD CHECKOUT. These are pnpm workspace
# members linked via `workspace:*` deps, so they must all be present alongside
# beebox on the server for the root `pnpm install` to resolve.
# personal-vibe-check, tap-check and dapple are devDeps of beebox (the
# server install is non-prod because the runtime uses tsx, itself a devDep).
# dapple is also inlined into dist/cli.mjs (`bbx figure run`); syncing it
# keeps the frozen workspace install resolvable and the tsx fallback working.
# browse/agent-browser-typed are deliberately NOT synced — they're dev-only
# tooling and a partial workspace installs fine (pnpm ignores absent members).
# The agent-browser package itself is a beebox dependency (the box browser,
# docs/plans/shared-browser.md), so it installs with beebox.
#
# SHIPPED names every top-level entry a release holds: these directories, the
# workspace-root files below, and patches/. The server builds each release
# from exactly this list (deploy-releases `prepare`), so an entry the stage
# still holds from an older deploy never reaches the live tree.
SHIPPED_DIRS=(personal-vibe-check tap-check dapple beebox)
SHIPPED_FILES=(package.json pnpm-workspace.yaml .npmrc pnpm-lock.yaml)
SHIPPED=("${SHIPPED_DIRS[@]}" "${SHIPPED_FILES[@]}" patches)
for repo in "${SHIPPED_DIRS[@]}"; do
  local_path="$CHECKOUT/$repo/"
  if [[ ! -d "$local_path" ]]; then
    # Fatal, not skipped: beebox's frozen install needs every workspace dep,
    # and it runs after the hub stops. Failing here keeps the site up.
    echo "ERROR: $repo not found at $local_path (renamed? update this list)" >&2
    exit 1
  fi
  step "Syncing $repo..."
  rsync "${RSYNC_OPTS[@]}" "$local_path" "$SSH_TARGET:$STAGE_DIR/$repo/"
done

# Sync the workspace root itself, FROM THE BUILD CHECKOUT. With workspace deps,
# /opt/beebox becomes the pnpm workspace root: the single root lockfile +
# manifest + .npmrc + patches drive one reproducible `pnpm install
# --frozen-lockfile` from there (below). These are individual files, so no
# --delete (it would nuke the synced subdirs).
step "Syncing workspace root..."
rsync -az --no-owner --no-group \
  "${SHIPPED_FILES[@]/#/$CHECKOUT/}" \
  "$SSH_TARGET:$STAGE_DIR/"
rsync -az --delete --no-owner --no-group "$CHECKOUT/patches/" "$SSH_TARGET:$STAGE_DIR/patches/"

# Write deploy info (git hashes + timestamp).
# Build the JSON via node so JSON.stringify escapes subjects correctly —
# commit subjects can contain quotes, backslashes, etc. that break naive
# shell interpolation. Values come through env vars to avoid any shell
# expansion in the node script body. Hash + subject are read from the BUILD
# CHECKOUT at the resolved sha, so the recorded hash is exactly what shipped;
# requestedRef records the raw ref so a rollback is recognizable in history.
DEPLOYED_AT=$(date -u +%Y-%m-%dT%H:%M:%SZ)
BEEBOX_HASH=$(git -C "$CHECKOUT" rev-parse --short "$SHA")
BEEBOX_SUBJECT=$(git -C "$CHECKOUT" log -1 --format=%s "$SHA")
DEPLOY_INFO=$(DEPLOYED_AT="$DEPLOYED_AT" REQUESTED_REF="$RAW_REF" \
  BEEBOX_HASH="$BEEBOX_HASH" BEEBOX_SUBJECT="$BEEBOX_SUBJECT" \
  node -e '
const out = { deployedAt: process.env.DEPLOYED_AT, requestedRef: process.env.REQUESTED_REF, commits: {} };
if (process.env.BEEBOX_HASH) {
  out.commits["beebox"] = { hash: process.env.BEEBOX_HASH, subject: process.env.BEEBOX_SUBJECT };
}
process.stdout.write(JSON.stringify(out, null, 2) + "\n");
')
# It rides in the stage; the server's `prepare` copies it into the release and
# prepends it to the history carried forward from the live release.
# shellcheck disable=SC2029 # STAGE_DIR expands locally, by design
ssh "$SSH_TARGET" "cat > $STAGE_DIR/beebox/deploy-info.json" <<< "$DEPLOY_INFO"

# --no-owner/--no-group above leave everything owned by root (the ssh
# connection user) rather than the sender's uid — still wrong for `beebox`,
# whose `pnpm install` (this box and every box's) needs to own the files it
# might chmod. One pass over the whole tree after every sync is simpler and
# more robust than trying to get every rsync invocation's ownership right.
step "Fixing ownership..."
# INSTALL_DIR must expand locally before the remote command runs.
# shellcheck disable=SC2029
# The install tree is code every box user reads. rsync -a carries the laptop's
# directory modes (the build checkout's box-docs/ was 0700), and a chmod that
# followed a box's .beebox/engine link once made /opt/beebox/beebox 0700 on the
# probe VM (2026-10-24), locking every box user out of `bbx` until the next
# deploy. Open the whole staged tree to read and traverse, every deploy.
ssh "$SSH_TARGET" "chown -R beebox:beebox $STAGE_DIR && chmod -R a+rX $STAGE_DIR"

if [[ "$SKIP_RESTART" == true ]]; then
  echo "Deploy staged at $STAGE_DIR; --skip-restart leaves the running installation unchanged."
  exit 0
fi

# Collect the existing remote phases into one trusted script. The maintenance
# controller remains alive on the server through activation, restart and health.
REMOTE_SCRIPT=$(mktemp)
queue_remote() {
  local input="$1"; shift
  printf '%q ' "$@" >> "$REMOTE_SCRIPT"
  if [[ "$input" == stdin ]]; then
    {
      printf "<<'BBX_DEPLOY_BODY'\n"
      cat
      printf '\nBBX_DEPLOY_BODY\n'
    } >> "$REMOTE_SCRIPT"
  else
    printf '\n' >> "$REMOTE_SCRIPT"
  fi
}
# A queued phase announces itself on the server when it RUNS, with the server's
# UTC time; a laptop-side echo here would print at queue time, minutes early.
queue_step() {
  # shellcheck disable=SC2016 # expanded by the remote bash, at run time, on purpose
  queue_remote command bash -c 'echo "[$(date -u +%H:%M:%SZ)] $0"' "$1"
}
printf 'set -euo pipefail\n' > "$REMOTE_SCRIPT"

# The nginx site is repo-owned (deploy/nginx/beebox.conf), like the systemd
# drop-ins below: setup-server.sh writes it only at provisioning, so without
# this a change to it never reaches a running server. bbx-nginx-site makes it
# the only enabled site and runs `nginx -t` every time. It runs before anything
# stops, so a configuration that fails the test fails the deploy with the site
# still up, and this deploy's own window already gets the page.
queue_step "Installing nginx site file and deploy-window helper..."
queue_remote stdin bash -s "$STAGE_DIR" <<'REMOTE'
set -euo pipefail
stage_dir="$1"
install -m 0755 "$stage_dir/beebox/deploy/server-bin/bbx-deploy-window" /usr/local/sbin/bbx-deploy-window
install -m 0755 "$stage_dir/beebox/deploy/server-bin/bbx-nginx-site" /usr/local/sbin/bbx-nginx-site
/usr/local/sbin/bbx-nginx-site install "$stage_dir/beebox/deploy/nginx/beebox.conf"
REMOTE

# The downtime window: the page goes up before the stop and comes down when
# this script exits, however it exits. A signal becomes an ordinary exit so the
# EXIT trap runs. This is the server's own trap, so a laptop-side failure cannot
# strand the page. PIPE is the one that matters there: when the laptop's ssh
# drops, this script's output pipe closes and its next write raises SIGPIPE,
# whose default action would skip the EXIT trap.
#
# On a non-zero exit the trap also puts production back:
#   - When /opt/beebox already points at this release (the switch happened,
#     whatever failed after it), it rolls back to the previous release unless
#     the helper refuses (a box applied a migration the previous engine does
#     not know, among others). It reinstalls that release's units and
#     restarts the services. It reads the link itself, not a flag, so a
#     failure inside the switch is judged by what is actually live.
#   - Otherwise, when the services are stopped (SERVICES_STOPPED is 1 only
#     between the stop and the normal restart), it starts them on the live
#     release.
# A failure to start cannot replace the original exit code. Markers next to
# this script ("$0") tell the controller the services came back from the trap
# (and whether through a rollback), not from a finished activation.
#
# install_units <install dir> installs the unit files and drop-ins from that
# tree. It is a function so the trap can run it for the restored release.
{
printf 'INSTALL_DIR=%q\nRELEASE=%q\nRELEASES_CLI=%q\n' "$INSTALL_DIR" "$RELEASE" "$RELEASES_CLI"
cat <<'UNITS_FN'
install_units() {
bash -s "$1" <<'BBX_UNITS'
set -euo pipefail
install_dir="$1"
changed=0
backup_timer_changed=0
# Keep existing unit hosts current with the engine's pinned restic contract.
# The installer is version-aware and downloads only when the binary is absent
# or older than the release this checkout requires.
bash "$install_dir/beebox/deploy/install-restic.sh" /usr/local/bin/restic
# The per-box units (docs/plans/per-box-units.md, Track C) are versioned
# files, installed whole: a template socket and service, the pass service, and
# the sandbox drop-in both templates include. The hub and scheduler units are
# installed whole too; the scheduler runs as the scheduler user.
units=(beebox-boxes.slice beebox-box@.socket beebox-box@.service beebox-pass@.service beebox-backup@.service beebox-backup@.timer beebox-hub.service beebox-scheduler.service)
for unit in "${units[@]}"; do
  src="$install_dir/beebox/deploy/systemd/$unit"
  dest="/etc/systemd/system/$unit"
  if ! cmp -s "$src" "$dest"; then
    install -o root -g root -m 0644 "$src" "$dest"
    echo "  installed $unit"
    changed=1
    if [[ "$unit" == beebox-backup@.timer ]]; then
      backup_timer_changed=1
    fi
  fi
done
# /run/beebox and the cache directories come back at every boot from
# tmpfiles.d. A host provisioned before cloud-init carried this entry had none,
# and its first reboot left the hub unable to start (2026-11-11). --create is
# idempotent and also repairs a directory with the wrong owner or mode.
tmpfiles_src="$install_dir/beebox/deploy/systemd/beebox.tmpfiles.conf"
if ! cmp -s "$tmpfiles_src" /etc/tmpfiles.d/beebox.conf; then
  install -o root -g root -m 0644 "$tmpfiles_src" /etc/tmpfiles.d/beebox.conf
  echo "  installed /etc/tmpfiles.d/beebox.conf"
fi
systemd-tmpfiles --create /etc/tmpfiles.d/beebox.conf
# A fresh host has never enabled the hub; an existing one is a no-op.
systemctl enable beebox-hub.service >/dev/null 2>&1 || true
# cloud-init makes a system user without a home; the unit's WorkingDirectory
# and the scheduler's manifest (~/.config/beebox/boxes.json) live there.
install -d -o beebox-sched -g beebox-sched -m 0750 /var/lib/beebox-sched
systemctl enable beebox-scheduler.service >/dev/null 2>&1 || true
# The units' environment directory: the hub owns and writes it, box users read
# it through the group and may not replace it. Reasserted every deploy so a
# host provisioned under the earlier group-writable rule is repaired (review
# round 5, codex gpt-6-sol, 2026-10-24). cloud-init's tmpfiles entry creates it
# with the same owner and mode; the layout preflight guarantees the group.
install -d -o beebox -g beebox-boxes -m 2755 /etc/beebox
# Box users push over ssh with only GitHub's host key in the system file;
# cloud-init writes it on new hosts. A host provisioned before that line had
# it only in ~beebox/.ssh/known_hosts, and every box push failed host-key
# verification once boxes moved to their own users. Keep in step with
# hetzner/cloud-init.yaml.
github_host_key='github.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl'
if ! grep -qxF "$github_host_key" /etc/ssh/ssh_known_hosts 2>/dev/null; then
  printf '%s\n' "$github_host_key" >> /etc/ssh/ssh_known_hosts
  chmod 0644 /etc/ssh/ssh_known_hosts
  echo "  added GitHub's host key to /etc/ssh/ssh_known_hosts"
fi
for unit in beebox-box@.service beebox-pass@.service beebox-backup@.service; do
  dir="/etc/systemd/system/$unit.d"
  mkdir -p "$dir"
  dest="$dir/box-sandbox.conf"
  if ! cmp -s "$install_dir/beebox/deploy/systemd/box-sandbox.conf" "$dest"; then
    install -o root -g root -m 0644 "$install_dir/beebox/deploy/systemd/box-sandbox.conf" "$dest"
    echo "  $unit: installed box-sandbox.conf"
    changed=1
  fi
done
# `all/` goes to every unit; `<unit>/` only to that one. The per-unit split
# exists because ExecStart overrides are necessarily unit-specific — the hub and
# the scheduler run different commands — and the old flat layout copied every
# .conf into both.
for unit in beebox-hub beebox-scheduler; do
  dir="/etc/systemd/system/$unit.service.d"
  mkdir -p "$dir"
  for srcdir in "$install_dir/beebox/deploy/systemd/all" "$install_dir/beebox/deploy/systemd/$unit"; do
    for src in "$srcdir"/*.conf; do
      [[ -e "$src" ]] || continue
      dest="$dir/$(basename "$src")"
      if ! cmp -s "$src" "$dest"; then
        install -m 0644 "$src" "$dest"
        echo "  $unit: installed $(basename "$src")"
        changed=1
      fi
    done
  done
done
if [[ $changed -eq 1 ]]; then
  systemctl daemon-reload
  echo "  daemon-reload done"
fi
# Existing boxes predate the timer guarantee. Converge a timer for every
# enabled per-box socket; the CLI's server-automatic opt-in keeps legacy boxes
# and boxes with backups switched off from taking snapshots.
for home in /var/lib/beebox/*/; do
  [[ -e "$home/box/.git" ]] || continue
  slug=$(basename "$home")
  [[ "$slug" =~ ^[a-z0-9][a-z0-9-]{0,27}$ ]] || continue
  systemctl is-enabled --quiet "beebox-box@$slug.socket" || continue
  systemctl enable --now "beebox-backup@$slug.timer"
  if [[ $backup_timer_changed -eq 1 ]]; then
    systemctl restart "beebox-backup@$slug.timer"
  fi
done
BBX_UNITS
}
UNITS_FN
cat <<'WINDOW'
SERVICES_STOPPED=0
start_services() {
  systemctl start beebox-hub beebox-scheduler || return 1
  local socks
  socks=$(systemctl list-units "beebox-box@*.socket" --all --plain --no-legend 2>/dev/null | awk '{print $1}')
  [ -z "$socks" ] || systemctl start $socks
}
stop_services() {
  systemctl stop beebox-hub beebox-scheduler || return 1
  local units
  units=$(systemctl list-units "beebox-box@*" --all --plain --no-legend 2>/dev/null | awk '{print $1}')
  [ -z "$units" ] || systemctl stop $units
}
on_activation_exit() {
  local rc=$?
  trap - EXIT
  if [ "$rc" -ne 0 ] && [ "$(readlink -f "$INSTALL_DIR")" = "$RELEASE" ] \
      && node "$RELEASES_CLI" rollback --install-dir "$INSTALL_DIR" --boxes-root /var/lib/beebox --from "$RELEASE"; then
    echo "  Activation failed (exit $rc) after the switch; restarting on $(readlink -f "$INSTALL_DIR")..." >&2
    install_units "$INSTALL_DIR" || echo "  WARNING: could not reinstall the restored release's units" >&2
    stop_services || echo "  WARNING: a service did not stop cleanly before the restart" >&2
    if start_services; then
      : > "$0.rolled-back"
      : > "$0.services-restarted-by-trap"
    else
      echo "  WARNING: could not restart beebox-hub/beebox-scheduler; production is down until a restart or a successful deploy" >&2
    fi
  elif [ "$rc" -ne 0 ] && [ "$SERVICES_STOPPED" = 1 ]; then
    echo "  Activation failed (exit $rc) after the services stopped; starting them again on the live release..." >&2
    if start_services; then
      : > "$0.services-restarted-by-trap"
    else
      echo "  WARNING: could not restart beebox-hub/beebox-scheduler; production is down until a restart or a successful deploy" >&2
    fi
  fi
  /usr/local/sbin/bbx-deploy-window close "$rc" || echo "  WARNING: could not close the deploy window" >&2
  exit "$rc"
}
trap on_activation_exit EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 141' PIPE
trap 'exit 143' TERM
WINDOW
} >> "$REMOTE_SCRIPT"
queue_remote command /usr/local/sbin/bbx-deploy-window open "$STAGE_DIR/beebox/dist/deploy-page.html"
queue_remote command /usr/local/sbin/bbx-deploy-window down
# From here until the restart, the EXIT trap starts the services on a failure.
# Set before the stop: a stop that fails halfway has already taken one down.
printf 'SERVICES_STOPPED=1\n' >> "$REMOTE_SCRIPT"
# A freshly provisioned host has neither unit yet (this activation installs
# them), so stop only the units that exist; a stop that fails is still fatal.
# shellcheck disable=SC2016 # the remote bash expands these, by design
queue_remote command bash -c 'for u in beebox-hub beebox-scheduler; do [ -e "/etc/systemd/system/$u.service" ] && systemctl stop "$u"; done; :'
# Every box is a socket unit (docs/plans/per-box-units.md). The sockets stop
# too, so a request arriving during the window cannot wake a box onto a
# half-copied tree; they start again after the units are reinstalled. A host
# with no box yet has no such unit and the glob matches nothing.
# shellcheck disable=SC2016 # the remote bash expands these, by design
queue_remote command bash -c 'units=$(systemctl list-units "beebox-box@*" --all --plain --no-legend 2>/dev/null | awk "{print \$1}"); [ -z "$units" ] || systemctl stop $units'
# The one step that changes what is live: /opt/beebox, a link, is renamed onto
# the release prepared before the services stopped. A process sees the old
# release or the new one, never a partial tree.
queue_step "Switching to release $RELEASE_NAME..."
queue_remote command node "$RELEASES_CLI" switch --install-dir "$INSTALL_DIR" --to "$RELEASE"
# The operator-facing codex command. Internal callers resolve this same
# direct package dependency themselves.
queue_remote command ln -sf "$INSTALL_DIR/node_modules/.bin/codex" /usr/local/bin/codex


# Reconcile each package-layout box's own node_modules against its manifest
# (deploy/server-bin/bbx-box-install: what a box declares, why, and when it is
# reinstalled). Runs after every deploy because a box's package.json changes
# independently: an agent `pnpm add`s a view dependency, a migration rewrites
# the manifest, a fresh `box-packageify` runs. The helper's bytes come from the
# build checkout through stdin, as bbx-host-apt's do.
queue_step "Reconciling box package installs..."
# Each box is /var/lib/beebox/<slug>/box, installed as its own user.
queue_remote stdin bash -s /var/lib/beebox /opt/beebox/beebox \
  < "$CHECKOUT/beebox/deploy/server-bin/bbx-box-install"

# Remove the /usr/local/bin/cb link an earlier deploy made: its target is gone.
queue_remote command rm -f /usr/local/bin/cb
# Every unit's ExecStart is /usr/local/bin/bbx, the installed engine's CLI. The
# old provisioner made that link once; a host from hetzner/cloud-init.yaml and
# provision.sh has none until its first deploy, so the deploy owns it (found on
# the per-box-units VM, 2026-10-24: hub and scheduler crash-looped on 203/EXEC).
# shellcheck disable=SC2029
queue_remote command ln -sfn "$INSTALL_DIR/beebox/bin/bbx" /usr/local/bin/bbx

# Root helpers and the one sudoers entry. bbx-host-apt installs the distro
# packages boxes record; only root runs it, through `bbx host sync` after the
# controller below (docs/plans/box-host-packages.md). The helpers' bytes come
# from the build checkout through stdin, never from $INSTALL_DIR: the hub user
# owns that tree, and rsync's size+mtime check can keep an edited file, which
# this step would then install as root. visudo validates the entry before it
# goes live; a bad entry fails the deploy rather than breaking sudo.
queue_remote stdin install -o root -g root -m 0755 /dev/stdin /usr/local/sbin/bbx-host-apt \
  < "$CHECKOUT/beebox/deploy/server-bin/bbx-host-apt"
# The scheduler's one root path, `bbx-box-run <slug>
# scheduler-pass` (docs/plans/per-box-units.md, Track C), installed the same way.
queue_remote stdin install -o root -g root -m 0755 /dev/stdin /usr/local/sbin/bbx-box-run \
  < "$CHECKOUT/beebox/deploy/server-bin/bbx-box-run"
# Ubuntu's daily upgrade restarts running services, so it runs at 03:20 in the
# boxes' timezone. A failure leaves the old time, which is no reason to fail the
# deploy. A clean environment: it runs commands as box users, who must not see
# this script's secrets, and this script's PATH lacks /usr/sbin (runuser).
queue_remote stdin install -o root -g root -m 0755 /dev/stdin /usr/local/sbin/bbx-upgrade-time \
  < "$CHECKOUT/beebox/deploy/server-bin/bbx-upgrade-time"
queue_remote command bash -c 'env -i PATH=/usr/sbin:/usr/bin:/sbin:/bin /usr/local/sbin/bbx-upgrade-time || echo "Warning: could not set the time of the automatic upgrade (bbx-upgrade-time)" >&2'
queue_remote stdin bash -s <<'SUDOERS'
  set -euo pipefail
  tmp=$(mktemp)
  trap 'rm -f "$tmp"' EXIT
  # The scheduler user's one root path. Box users and the hub user hold no
  # sudo grant.
  echo 'beebox-sched ALL=(root) NOPASSWD: /usr/local/sbin/bbx-box-run' > "$tmp"
  # Absolute path: this runs after `source /home/beebox/.env` (deploy.sh's
  # CONTROL block), whose PATH=/home/beebox/.local/bin:/usr/local/bin:/usr/bin:/bin
  # omits /usr/sbin, so a bare `visudo` fails with "command not found".
  /usr/sbin/visudo -cqf "$tmp"
  install -o root -g root -m 0440 "$tmp" /etc/sudoers.d/beebox-sched
  # The file's name from before every host held this one entry.
  rm -f /etc/sudoers.d/beebox-host-apt
SUDOERS

# Restart services
if [[ "$SKIP_RESTART" != true ]]; then
  queue_step "Converging boxes under maintenance..."
  queue_remote stdin bash -s <<'REMOTE'
    # Each box is /var/lib/beebox/<slug>/box owned by bbx-<slug>; the converge
    # runs as that user with the units' env (docs/plans/per-box-units.md).
    converge() { # converge <user> <envfile> <boxdir>
      local user="$1" envfile="$2" boxdir="$3"
      # sudo normally drops this environment. Pass only the explicit fleet
      # permits into the trusted nested migration command; no repair agents run.
      sudo -u "$user" -H env BBX_MAINTENANCE_PERMITS="$BBX_MAINTENANCE_PERMITS" bash -lc \
        'umask 007; set -a; source "$1" 2>/dev/null; set +a; cd "$2" && timeout 600 bbx engine migrate --sweep --within-maintenance --prepare --json' \
        bbx-sweep "$envfile" "$boxdir" || echo "  $boxdir: convergence incomplete; the box reopens when maintenance releases it, with the record in its health check" >&2
    }
    for home in /var/lib/beebox/*/; do
      [[ -e "$home/box/.git" ]] || continue
      slug=$(basename "$home")
      converge "bbx-$slug" /etc/beebox/box.env "$home/box"
    done
REMOTE

  # Reconfirm the systemd drop-ins before restarting.
  #
  # The hub and scheduler units were written by the old provisioner and are
  # not regenerated here; their drop-ins are, so a setting the running code
  # depends on cannot drift. The per-box units are whole files this deploy
  # installs (below). Anything in deploy/systemd/ is reinstalled on every
  # deploy, and each file documents what it is for.
  #
  # daemon-reload only when something actually changed, so an unchanged deploy
  # stays quiet. The restart below then picks up whatever was reloaded.
  queue_step "Reconfirming systemd units and drop-ins..."
  queue_remote command install_units "$INSTALL_DIR"

  # Web push needs one server-wide VAPID keypair. It is self-generated (no
  # external account, unlike the APNs key), so the deploy seeds it once into the
  # env file both units load. Never regenerated: a new keypair would invalidate
  # every browser subscription. The staged tree's own web-push package does the
  # generating, so no extra install is needed on the server.
  queue_step "Ensuring web push (VAPID) keys..."
  queue_remote stdin bash -s "$INSTALL_DIR" <<'REMOTE'
set -euo pipefail
install_dir="$1"
env_file=/home/beebox/.env
if [[ -f "$env_file" ]] && grep -q '^BBX_VAPID_PRIVATE_KEY=' "$env_file"; then
  echo "  VAPID keys already present"
else
  keys=$(cd "$install_dir" && node -e '
const webPush = require("web-push");
const k = webPush.generateVAPIDKeys();
process.stdout.write(`BBX_VAPID_PUBLIC_KEY=${k.publicKey}\nBBX_VAPID_PRIVATE_KEY=${k.privateKey}\n`);
')
  umask 077
  # A trailing newline: a later append to the file must not glue onto the key.
  printf '\n# Web push (VAPID) keypair, generated by deploy on %s. Do not regenerate.\n%s\n' \
    "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$keys" >> "$env_file"
  chown beebox:beebox "$env_file"
  echo "  VAPID keys generated and written to $env_file"
fi
REMOTE

  queue_step "Restarting services..."
  # shellcheck disable=SC2016 # the remote bash expands these, by design
  queue_remote command bash -c 'systemctl restart beebox-hub beebox-scheduler || exit 1; echo "Services restarted"; socks=$(systemctl list-units "beebox-box@*.socket" --all --plain --no-legend 2>/dev/null | awk "{print \$1}"); [ -z "$socks" ] || { systemctl start $socks && echo "Box sockets started"; }'
  # The restart succeeded (set -e would have exited above otherwise): the EXIT
  # trap must not start the services a second time if a later check fails.
  printf 'SERVICES_STOPPED=0\n' >> "$REMOTE_SCRIPT"

  # The box browser's host pieces: passt, Chrome for Testing, the launcher's
  # unshare copy and its AppArmor profiles, then a check that Chrome keeps its
  # sandbox (docs/plans/shared-browser.md, Track F). After the restart, so a
  # first install's download does not lengthen the downtime window; a failure
  # here fails the deploy with the services up. Bytes from the build checkout
  # through stdin, as for the other root helpers.
  queue_step "Installing the box browser..."
  queue_remote stdin bash -s "$INSTALL_DIR/beebox" \
    < "$CHECKOUT/beebox/deploy/server-bin/bbx-browser-install"

  # Codex's sandbox: bubblewrap, limited to box users, and the AppArmor grant
  # that lets it create user namespaces on Ubuntu 24.04, then a check as a box
  # user. Without it prompt-only Codex runs fail before running anything.
  queue_step "Installing Codex's sandbox..."
  queue_remote stdin bash -s "$INSTALL_DIR/beebox" \
    < "$CHECKOUT/beebox/deploy/server-bin/bbx-codex-sandbox-install"

  # Figures render headlessly with Dawn, which needs a Vulkan driver: Mesa's
  # software one, then a check that Dawn finds an adapter as a box user inside
  # the box sandbox. Without it every `bbx figure run` fails.
  queue_step "Installing the figure renderer's Vulkan driver..."
  queue_remote stdin bash -s "$INSTALL_DIR/beebox" \
    < "$CHECKOUT/beebox/deploy/server-bin/bbx-figure-gpu-install"

  # The host's TURN relay for calls (docs/plans/self-hosted-turn.md): coturn
  # configured from the master store's turn-server entry and checked with a
  # two-client relay, or stopped when there is no entry.
  queue_step "Configuring the call relay..."
  queue_remote stdin bash -s "$INSTALL_DIR/beebox" \
    < "$CHECKOUT/beebox/deploy/server-bin/bbx-turn-install"

  # Verify the deploy at two depths, on the server (localhost + local key):
  #   1. Hub /healthz returns a verdict of "ok" — the hub is up AND no box is
  #      crash-looping. The hub blocks on startAll() before it listens, and a
  #      failing box launch blocks ~30s on its readiness timeout, so the hub
  #      genuinely may not answer for ~30s+ precisely when a box is broken —
  #      hence the 180s window (the old 30s raced the cold boot and reported a
  #      false failure during the 2026-07-16 ABI incident). A body of
  #      status:"unhealthy" is a HARD fail, not something to keep polling.
  #   2. /healthz/canary cold-starts ONE real box and confirms it serves — a
  #      child-level check the passive verdict can't give on a lazy hub where
  #      most boxes rest "stopped". A fleet-wide startup break (e.g. a native-
  #      module ABI mismatch) makes this 503. Parsed with node (jq isn't on the
  #      server); the box slug + error land in the log on failure.
  # Verify the runtime tools the box shells out to are actually installed.
  # These are declared in hetzner/cloud-init.yaml, but a box provisioned before a tool
  # was added silently 503s the upload/processing path that needs it (qpdf → PDF
  # scan uploads; poppler pdfinfo/pdftoppm → PDF intake; pandoc → doc convert;
  # imagemagick convert → image ops; openpyxl/xlsx2csv → spreadsheet reads;
  # ffmpeg → audio transcode/concat (capture voice); git-annex/git-lfs →
  # assets; fclones → duplicate-file reports) until someone hits it in the
  # wild. Catch a
  # "declared but not installed on this older box" gap at deploy, not at first use.
  queue_step "Verifying required external tools..."
  queue_remote stdin bash -s <<'TOOLCHECK'
    set -uo pipefail
    missing=""
    for t in qpdf pdfinfo pdftoppm pandoc convert xlsx2csv ffmpeg git git-lfs git-annex fclones codex; do
      command -v "$t" >/dev/null 2>&1 || missing="$missing $t"
    done
    python3 -c "import openpyxl" >/dev/null 2>&1 || missing="$missing python3-openpyxl"
    if [ -n "$missing" ]; then
      echo "  FAILED: required runtime tools missing on the server:$missing"
      echo "  Fix: apt-get install the missing packages on the server (the list is in"
      echo "  deploy/hetzner/cloud-init.yaml), then redeploy."
      exit 1
    fi
    # Codex refuses to put its helper binaries under a temporary directory and
    # warns on every run, so the throwaway CODEX_HOME lives in root's cache.
    mkdir -p "$HOME/.cache"
    codex_check_home=$(mktemp -d "$HOME/.cache/bbx-codex-check.XXXXXX")
    trap 'rm -rf "$codex_check_home"' EXIT
    if ! CODEX_HOME="$codex_check_home" codex plugin --help >/dev/null; then
      echo "  FAILED: package-pinned Codex CLI does not support plugins"
      exit 1
    fi
    echo "  Required tools present."
TOOLCHECK

  queue_step "Verifying hub health + box canary..."
  queue_remote stdin bash -s "$INSTALL_DIR" <<'HEALTHCHECK'
    set -euo pipefail
    install_dir="$1"
    KEY=$(grep -E '^BBX_DIAG_API_KEY=' /home/beebox/.env 2>/dev/null | cut -d= -f2- || true)
    # Fail closed: a deploy that can't verify anything must not report success
    # (the whole point of this check). If a server legitimately has no key,
    # set BBX_DIAG_API_KEY in /home/beebox/.env — the hub needs it to gate
    # /healthz anyway.
    if [ -z "$KEY" ]; then
      echo "  FAILED: BBX_DIAG_API_KEY not set in /home/beebox/.env — cannot verify the deploy."
      exit 1
    fi

    # curl caps: --connect-timeout bounds the per-attempt TCP connect so a
    # still-booting hub (000) is retried rather than blocking; --max-time
    # bounds a hub that accepts the connection but never responds (which
    # neither the loop nor `set -e` would otherwise interrupt — the advertised
    # 180s only bounds wall-clock if each attempt is itself bounded).
    CURL="curl -s --connect-timeout 5 --max-time 30"

    # (1) Poll /healthz for up to ~180s for a verdict, then judge it. A 503
    # with verdict "unhealthy" is a hard fail; only 200 + "ok" passes.
    verdict=""
    code=""
    # One deadline for the whole poll: a hub that accepts connections but never
    # answers would otherwise hold each attempt for the full --max-time, and
    # 180 of them kept the boxes closed (and an automatic rollback waiting)
    # for over an hour.
    deadline=$((SECONDS + 180))
    while (( SECONDS < deadline )); do
      attempt_max=$(( deadline - SECONDS ))
      (( attempt_max > 30 )) && attempt_max=30
      (( attempt_max < 1 )) && attempt_max=1
      code=$($CURL --max-time "$attempt_max" -o /tmp/healthz.out -w '%{http_code}' \
        -H "Authorization: Bearer $KEY" \
        http://localhost:3210/healthz 2>/dev/null || echo "000")
      # 200 (ok) or 503 (unhealthy) both mean the hub answered with a verdict;
      # a connection failure (000) means it's still booting — keep polling.
      if [ "$code" = "200" ] || [ "$code" = "503" ]; then
        verdict=$(node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync("/tmp/healthz.out","utf8")).status)' 2>/dev/null || echo "unparseable")
        break
      fi
      sleep 1
    done
    if [ "$code" != "200" ] || [ "$verdict" != "ok" ]; then
      echo "  Hub healthz FAILED (verdict: ${verdict:-no-response}, last code: ${code:-000})"
      [ -f /tmp/healthz.out ] && cat /tmp/healthz.out
      rm -f /tmp/healthz.out
      exit 1
    fi
    echo "  Hub healthz OK: $(cat /tmp/healthz.out)"
    rm -f /tmp/healthz.out

    # (2) Canary: actively cold-start one box and confirm it answers its own
    # /healthz 200 (the route fetches the box's healthz server-side). Require
    # BOTH HTTP 200 and body status:"ok". A refused or dropped connection is
    # asked again for up to 30 s, as in the maintenance controller's
    # verifyHubBox: the server's daily package upgrade can restart the hub for
    # a few seconds here (the deploy of 2026-12-25). Any whole answer is final,
    # and so is a timeout (curl exit 28). An answer cut short can still carry
    # code 200 and a readable body, so a pass also needs curl to succeed.
    canary_deadline=$((SECONDS + 30))
    while true; do
      curl_rc=0
      ccode=$($CURL -o /tmp/canary.out -w '%{http_code}' \
        -H "Authorization: Bearer $KEY" \
        http://localhost:3210/healthz/canary 2>/dev/null) || curl_rc=$?
      if [ "$curl_rc" -eq 0 ] || [ "$curl_rc" -eq 28 ] || (( SECONDS >= canary_deadline )); then break; fi
      sleep 1
    done
    cstatus=$(node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync("/tmp/canary.out","utf8")).status)' 2>/dev/null || echo "unparseable")
    # A host with no box yet (freshly provisioned; add-box.sh adds the first)
    # has nothing to cold-start: the hub says so, and only then is that a pass.
    if [ "$curl_rc" -eq 0 ] && [ "$cstatus" = "no-boxes" ] && ! ls -d /var/lib/beebox/*/box/ >/dev/null 2>&1; then
      echo "  Box canary skipped: no box on this host yet"
      cstatus=ok; ccode=200
    fi
    if [ "$curl_rc" -ne 0 ] || [ "$ccode" != "200" ] || [ "$cstatus" != "ok" ]; then
      echo "  Box canary FAILED (curl exit: $curl_rc, code: $ccode, status: $cstatus) — a box could not start and serve:"
      [ -f /tmp/canary.out ] && cat /tmp/canary.out
      # The canary body names the slug but not why (launch() records the error
      # on the box, not on the returned failure). Re-fetch /healthz — it now
      # reflects the just-attempted box's status + lastError.
      echo "  Current /healthz:"
      $CURL -H "Authorization: Bearer $KEY" http://localhost:3210/healthz 2>/dev/null || true
      echo
      rm -f /tmp/canary.out
      exit 1
    fi
    echo "  Box canary OK: $(cat /tmp/canary.out)"
    rm -f /tmp/canary.out

    # (3) SPA fallback: the frontend build has to be ON the server.
    # `registerSpaFallback` is installed ONLY when src/frontend/dist/index.html
    # exists (beebox/src/webapp/server/app.ts) — without it every page
    # navigation 404s while /healthz and the canary above both stay green. That
    # is the 2026-08-25 escape verbatim
    # (issues/exploration/2026-08-26-post-test-economics-retro.md, incident 3),
    # and it is the half of the smoke tier the local dev-router walk
    # structurally cannot see: in dev, page requests are served by vite and
    # never reach this handler.
    #
    # This asserts the file rather than probing a URL on purpose. An
    # unauthenticated page navigation is redirected to login by the HUB before
    # it ever reaches the child (hub-server.ts's `/*` gate), so a URL probe
    # answers 302 whether or not the child has a fallback — a check that cannot
    # fail for the right reason. The file IS the condition the code branches on.
    spa_index="$install_dir/beebox/src/frontend/dist/index.html"
    if [ ! -s "$spa_index" ]; then
      echo "  SPA fallback FAILED: $spa_index is missing or empty."
      echo "  Every page navigation on this server will 404 — the frontend build"
      echo "  did not ship. /healthz and the box canary cannot see this."
      exit 1
    fi
    echo "  SPA fallback OK: frontend build present ($(wc -c < "$spa_index") bytes)"
HEALTHCHECK
fi

rsync -az "$REMOTE_SCRIPT" "$SSH_TARGET:$STAGE_DIR/.activate-deploy.sh"
rm -f "$REMOTE_SCRIPT"
# The release helper, root-owned, from the build checkout: never from a tree
# the hub user owns (see the root helpers above).
# The activation installs packages, and Ubuntu's automatic upgrade can hold apt's
# lock. Wait here, while the boxes are open: they refuse writes until the
# activation has ended, its installs included. This script's own copy: an older
# ref being deployed again may not have the helper.
step "Checking for a running system upgrade..."
ssh "$SSH_TARGET" bash -s < "$SCRIPT_DIR/server-bin/bbx-apt-wait"

step "Installing the release helper..."
# shellcheck disable=SC2029 # RELEASES_LIB expands locally, by design
ssh "$SSH_TARGET" "mkdir -p $RELEASES_LIB"
rsync -rt --delete --no-owner --no-group "$CHECKOUT/beebox/src/scripts/deploy-releases/" "$SSH_TARGET:$RELEASES_LIB/"
# Root runs this one, so it is a root-owned copy from the invoking checkout: the
# release belongs to `beebox`, and an older ref being deployed may not have it.
ssh "$SSH_TARGET" "install -o root -g root -m 0755 /dev/stdin /usr/local/sbin/bbx-update-boxes" < "$SCRIPT_DIR/server-bin/bbx-update-boxes"
# The control output is also kept so record_deploy can read the measured
# downtime from bbx-deploy-window's "Deploy window: down <n>s" line.
CONTROL_LOG=$(mktemp)
ssh -A "$SSH_TARGET" bash -s "$STAGE_DIR" "$INSTALL_DIR" "$RELEASE_NAME" "$RELEASES_CLI" "${SHIPPED[@]}" <<'CONTROL' | tee "$CONTROL_LOG"
set -euo pipefail
stage_dir="$1"
install_dir="$2"
release_name="$3"
releases_cli="$4"
shift 4
release="$install_dir.releases/$release_name"
# A new gate cannot observe work admitted by an older engine. The first
# rollout therefore requires a deliberate quiet/stop of the legacy units;
# an advisory activity probe alone cannot establish exclusion.
# Either spelling counts: the verb moved to `bbx engine maintenance` when the
# CLI split into the agent surface and everything else, so an engine installed
# before that split answers the bare form and one installed after answers the
# namespaced form. The question here is only "does the installed engine have a
# maintenance gate at all" — asking with one spelling would read every deploy
# after the split as a first rollout and demand the units be stopped by hand.
installed_cli="$install_dir/beebox/dist/cli.mjs"
has_maintenance_gate() {
  timeout 30 node "$installed_cli" engine maintenance --help >/dev/null 2>&1 ||
    timeout 30 node "$installed_cli" maintenance --help >/dev/null 2>&1
}
if [[ -d "$install_dir/beebox" ]] && ! has_maintenance_gate; then
  for unit in beebox-hub beebox-scheduler; do
    state=$(systemctl show "$unit" --property=ActiveState --value)
    group=$(systemctl show "$unit" --property=ControlGroup --value)
    if [[ "$state" != inactive && "$state" != failed ]] || \
       [[ -n "$group" && ( ! -r "/sys/fs/cgroup$group/cgroup.events" || $(cat "/sys/fs/cgroup$group/cgroup.events") == *"populated 1"* ) ]]; then
      echo "First maintenance rollout: $unit or its child processes are still active." >&2
      echo "Let existing box work finish, stop beebox-hub and beebox-scheduler, verify their control groups are empty, then retry this deploy. Uploaded artifacts remain staged." >&2
      exit 1
    fi
  done
fi
# Build the release while the services still run: copy the shipped entries
# out of the stage and install their dependencies into the release's own
# node_modules. Nothing live changes here; a failure leaves production as it
# was, and the next deploy's prepare prunes the partial release.
# A stage from before releases holds a node_modules link to the live tree;
# nothing may install through it again.
if [[ -L "$stage_dir/node_modules" ]]; then
  rm "$stage_dir/node_modules"
fi
# A freshly provisioned host may not have pnpm on PATH yet. corepack ships with
# Node 24; this is idempotent.
if ! command -v pnpm >/dev/null 2>&1; then
  echo "  Bootstrapping pnpm via corepack..."
  corepack enable pnpm
fi
echo "  Preparing release $release_name (dependencies install while the services run)..."
node "$releases_cli" --install-dir "$install_dir" prepare --stage "$stage_dir" --name "$release_name" -- "$@"
# The tree is code every box user reads, and `beebox` must own what a box's
# own `pnpm install` might chmod through its .beebox/engine link.
chown -R beebox:beebox "$release"
chmod -R a+rX "$release"
# The view Markdown check and `bbx view typecheck` run TypeScript 7's Go
# binary, which arrives as an optional per-platform dependency. Prove it runs
# from the release before activating anything.
if ! "$release/node_modules/.bin/tsc" --version >/dev/null; then
  echo "The TypeScript 7 binary did not run from release $release_name; not activating." >&2
  exit 1
fi
boxes=()
for box in /var/lib/beebox/*/box/; do
  [[ -e "$box/.git" ]] && boxes+=(--box "$box")
done
set -a
source /home/beebox/.env
set +a
maintenance_rc=0
trap_marker="$stage_dir/.activate-deploy.sh.services-restarted-by-trap"
rollback_marker="$stage_dir/.activate-deploy.sh.rolled-back"
rm -f "$trap_marker" "$rollback_marker"
node "$release/beebox/dist/cli.mjs" engine maintenance --verify-hub http://localhost:3210 --hub-config /home/beebox/.config/beebox/hub.json "${boxes[@]}" -- bash "$stage_dir/.activate-deploy.sh" || maintenance_rc=$?
if [[ -e "$rollback_marker" ]]; then
  echo "Release $release_name failed activation; production is back on $(readlink -f "$install_dir")." >&2
fi
# Deploy installs are what grow both caches. Prune only after the root workspace
# and Bee Box-owned box installs have finished, so this cannot evict entries a
# later install in the same deploy still needs. Start Bee Box-user cleanup in
# its home so upward config discovery cannot reach /root/uv.toml; `-H`
# separately gives HOME-based tools the Bee Box user's home.
# pnpm 10's `store prune` also deletes every cached registry metadata file, so
# after a prune the server has no warm metadata cache. A migration that runs
# pnpm on the server must not assume one: use `--prefer-offline`, never
# `--offline`.
# The root store is pruned only when less than 30% of / is free. With
# `nodeLinker: hoisted`, a frozen install over an existing node_modules fetches
# every platform's optional binaries (esbuild, sharp, TypeScript 7, oxc) even
# though it installs only this host's, and prune drops them again because no
# project links them. Pruning on every deploy made each install refetch several
# GB with the services stopped; on a slow registry day (2026-11-09) that held
# production down for half an hour. Keeping them costs about 6.5 GB of disk.
# Best-effort here: the services are up again, and the next deploy's preflight
# prune repeats it.
(
set -euo pipefail
free_pct=$(df -Pk / | awk 'NR == 2 { print int($4 * 100 / $2) }')
if [[ "$free_pct" =~ ^[0-9]+$ ]] && (( free_pct >= 30 )); then
  echo "  Keeping the root pnpm store (${free_pct}% of / free)"
else
  pnpm store prune
fi
sudo -u beebox -H bash -lc 'cd /home/beebox && pnpm store prune'
if sudo -u beebox -H bash -lc 'command -v uv >/dev/null 2>&1'; then
  sudo -u beebox -H bash -lc 'cd /home/beebox && uv cache clean'
fi
) || echo "  WARNING: deploy package cache prune failed" >&2
# The distro packages each box recorded since the last deploy (bbx host
# install records them; a sandboxed box cannot install). After the
# controller has reopened the boxes: `bbx host sync` takes ordinary box
# admission, which a closed box refuses (it did, silently, on every deploy to
# the probe VM, 2026-10-24). As root, straight to the wrapper; one refusal
# does not block the others, and apt touches no box state.
#
# Admission resolves the box's Git directory with `git rev-parse`, and root
# holds no `safe.directory` for a box (the box user owns it; git refuses the
# "dubious ownership" otherwise, and admission then reports "requires a Git
# repository", as it did on every production box 2026-10-25). The allowance
# is scoped to this one command through git's environment, never written to
# root's config.
for box in /var/lib/beebox/*/box/; do
  [[ -e "$box/.git" ]] || continue
  box="${box%/}"
  env BBX_UNIT_HOST= GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=safe.directory GIT_CONFIG_VALUE_0="$box" \
    bash -c 'cd "$1" && timeout 900 bbx host sync --box "$1"' bbx-host-sync "$box" \
    || echo "  $box: some recorded host packages did not install; see the lines above" >&2
done
# A box whose convergence failed stays closed for recovery. Repair it now
# instead of waiting for the hourly box-convergence pass
# (deploy/server-bin/bbx-update-boxes). It runs after the controller has released the
# boxes, so the other boxes are already serving; it runs in this script rather
# than detached so a chained deploy waits for it instead of finding the box
# held. No `--yield`: the box is closed, and the bounded drain covers work that
# entered since. The deploy still reports its failure.
if [[ $maintenance_rc -ne 0 ]]; then
  # The repair needs a finished activation with the services up. If activation
  # failed before the restart, the activation script's EXIT trap started the
  # services on the live tree as it stands (marker), or they are still stopped. Either
  # way the engine is half-activated: skip the repair and fail at once.
  if [[ -e "$trap_marker" ]] || ! systemctl is-active -q beebox-hub || ! systemctl is-active -q beebox-scheduler; then
    echo "Activation failed before the services restarted (exit $maintenance_rc); skipping the migration repair." >&2
    exit "$maintenance_rc"
  fi
  /usr/local/sbin/bbx-update-boxes </dev/null || echo "  The migration repair stopped early; the hourly box-convergence pass retries" >&2
fi
exit "$maintenance_rc"
CONTROL

step "Deploy complete."
record_deploy ok 0
DEPLOY_STARTED_AT="" # recorded: nothing after this changes the outcome
# Truthful "what is actually live" marker, written ONLY here — past the upload,
# the restart, and the health verification. Nothing else in this script is a
# safe proxy: `.deploy-last-sha` is written right after `pnpm install` (it is a
# node_modules cache key, not a success record), so a run that dies during the
# build or the upload leaves it claiming a sha that never shipped.
#
# Why it exists: a deploy killed outright (OOM, terminal closed) never runs the
# EXIT trap, so it prints no "Deploy failed", sends no notification, and leaves
# main silently undeployed — observed 2026-08-10, caught only because someone
# happened to ask. `bin/doctor.ts` compares this against main's HEAD so the
# gap becomes visible instead of waiting for the next question.
echo "$SHA" > "$SCRIPT_DIR/.last-deployed-sha"
# Show what shipped (hash + commit subject) rather than the — frankly boring —
# server IP. Both vars are computed above for deploy-info.json.
notify "✅ beebox deployed" "$BEEBOX_HASH $BEEBOX_SUBJECT"
echo "Verify externally: curl -H \"Authorization: Bearer \$BBX_DIAG_API_KEY\" https://box.example.com/healthz"

# --- Finish migrations that need an agent --------------------------------------
# The new engine is live, so a box whose migration is still pending runs new code
# on data that is not ready for it: do not leave that to the hourly pass. It
# comes after the success record because it can take minutes for each box, and
# this machine can sleep meanwhile; the hourly pass picks up what is left. It
# comes before the lock is released so a chained deploy does not find a box held.
if [[ "$SKIP_RESTART" != true ]]; then
  step "Finishing pending box migrations..."
  ssh -n -o ServerAliveInterval=30 -o ServerAliveCountMax=4 "$SSH_TARGET" /usr/local/sbin/bbx-update-boxes --yield \
    || echo "  WARNING: lost the server while finishing box migrations; the hourly box-convergence pass retries" >&2
  step "Pending box migrations checked."
fi

# --- Chain to a newer request (latest-wins, second half) ----------------------
# If a deploy was requested while this one ran, its invocation exited early
# (the lock was held) trusting us to pick it up. Release the lock and re-exec in
# --chained mode (which re-reads .deploy-requested itself rather than trusting
# the sha we read here — see the stamping comment above). Ordering matters:
# release BEFORE the re-check, so a request that lands in the gap either gets
# seen by our re-check or finds the lock free and runs itself — no window where
# a request is silently dropped. --skip-restart is deliberately not propagated:
# the chained request came from a hook wanting a full deploy. (exec does not
# fire the EXIT trap, hence the manual release.)
rm -rf "$LOCK_FILE"
LOCK_HELD=""
NEWREQ="$(cat "$REQUESTED_FILE" 2>/dev/null || true)"
if [ -n "$NEWREQ" ] && [ "$NEWREQ" != "$SHA" ]; then
  echo "A newer deploy ($NEWREQ) was requested during this run — chaining."
  if [ -t 1 ]; then
    exec "$0" --ref "$NEWREQ" --chained
  else
    # Backgrounded (hook) case: our stdout is run N's per-run log, but anyone
    # polling follows the .last-deploy.log symlink, which the newer request's
    # hook already repointed at ITS log. Send the chained run's output through
    # the symlink so "Deploy complete/failed" lands in the log being watched.
    exec "$0" --ref "$NEWREQ" --chained >>"$SCRIPT_DIR/.last-deploy.log" 2>&1
  fi
fi
