# Developer install (from source)

Setting up beebox from a fresh clone, for hacking on the codebase
itself. This is the from-source path — no personal infrastructure, no
prior box. To *run* beebox without hacking on it (locally or on a
server), the Docker path is simpler: see
[docker-install.md](docker.md).

## Prerequisites

- **Node 24.** Enforced by `engine-strict` (root `.npmrc`) plus the
  `engines` field in the root `package.json` — an install under any other
  major version fails outright. If you use a version manager (nvm, fnm,
  volta, asdf), it will pick up the root `.nvmrc` automatically once you
  `cd` into the repo. After switching Node major versions, rebuild
  `better-sqlite3` from the monorepo root (`cd node_modules/better-sqlite3 &&
  npm run build-release`); a stale binding fails tests with
  `ERR_DLOPEN_FAILED`. On a machine without a version manager (e.g. a bare
  Linux server), install it from NodeSource — the same mechanism
  `deploy/hetzner/cloud-init.yaml` uses:

  ```bash
  # Debian/Ubuntu
  curl -fsSL https://deb.nodesource.com/setup_24.x | sudo bash -
  sudo apt-get install -y nodejs
  ```
- **pnpm**, via [corepack](https://nodejs.org/api/corepack.html):
  `corepack enable` (the root `package.json` pins the exact pnpm version).
- **git-annex** — a hard requirement, not an optional extra. Every box holds
  its assets (images, audio, PDFs) in the annex from its first commit, and
  `bbx init` refuses to create a box without the binary. Once a box exists,
  a machine missing git-annex fails *every* commit on it, not just asset
  commits, because the installed pre-commit hook runs `git annex pre-commit`.

  ```bash
  brew install git-annex          # macOS
  sudo apt-get install git-annex  # Debian/Ubuntu
  ```

- **System binaries** the agent uses for document/image/spreadsheet handling —
  `pandoc`, `imagemagick`, `poppler-utils`, `git-lfs`, an Excel reader
  (`openpyxl` + the `xlsx2csv` CLI, for `.xlsx`), and `fclones` (duplicate
  files). `shellcheck` is for the commit hook and the schedule lint:

  ```bash
  # macOS — openpyxl/xlsx2csv have no brew formula, install them via pip
  brew install pandoc imagemagick poppler git-lfs fclones shellcheck
  python3 -m pip install --break-system-packages openpyxl xlsx2csv

  # Debian/Ubuntu (fclones is not in apt; upstream ships an amd64 .deb —
  # see deploy/hetzner/cloud-init.yaml for the pinned download)
  sudo apt-get install pandoc imagemagick poppler-utils git-lfs python3-openpyxl xlsx2csv shellcheck
  ```

  On Debian/Ubuntu the `imagemagick` package is ImageMagick 6, which ships
  `convert` but not the `magick` command the agent contract and `pnpm run
  doctor` look for. Alias it (the same shim `deploy/hetzner/cloud-init.yaml` applies):

  ```bash
  # Debian/Ubuntu only — Homebrew's imagemagick already provides `magick`
  command -v magick >/dev/null || sudo ln -sf "$(command -v convert)" /usr/local/bin/magick
  ```

  Then register the LFS filters for your user (once per machine):

  ```bash
  git lfs install
  ```

- **Claude Code CLI**, and a subscription login. Install it with the native
  installer (the same one `deploy/hetzner/cloud-init.yaml` uses), then log in:

  ```bash
  curl -fsSL https://claude.ai/install.sh | bash
  claude auth login
  ```

  Authentication is **subscription login only** — `ANTHROPIC_API_KEY` is
  deliberately ignored even if it's set in your environment (stripped in
  `src/cli/entry/bootstrap.ts` and `src/core/script-env/core.ts`, so an API key
  lingering in your shell can't silently take over billing). Loading a
  page works without being logged in; running an agent (chat, reactor)
  needs `claude auth login` completed first.

## Platforms

- **Linux (Debian/Ubuntu)** — the exercised path: `docker/smoke-dev-install.sh`
  walks this document from a bare `debian:bookworm` on every run.
- **macOS** — the Homebrew lines above are what the maintainers run daily;
  the formula/package names are checked against Homebrew and PyPI, but no
  walkthrough from a factory-fresh Mac has been recorded.
- **Windows** — native Windows is not supported (the box server, the agent
  runtime, and the deploy scripts assume a POSIX shell and filesystem). Use
  **WSL2** with a Debian/Ubuntu distribution and follow the Linux steps
  inside it; keep the clone and your boxes on the WSL2 filesystem (not under
  `/mnt/c`, where git and file watching are slow). This is the same path as
  Linux but has not been walked through on a real WSL2 install. The Docker
  path (`docker-install.md`) works from Docker Desktop with the WSL2 backend.

## Quickstart

```bash
git clone <repo-url> && cd <repo>
pnpm install
pnpm run doctor
pnpm --dir beebox build:frontend
cd beebox
pnpm bbx engine init ~/boxes/dev1
(cd ~/boxes/dev1 && pnpm install)      # boxes are packages
pnpm bbx engine serve ~/boxes/dev1
pnpm run doctor
```

Then open the URL `bbx engine serve` prints (default `http://localhost:3210/`).

Notes:
- `pnpm doctor` is shadowed by pnpm's own built-in `doctor` subcommand —
  use `pnpm run doctor` (with `run`), not `pnpm doctor`.
- `bbx engine init` scaffolds a *package* at `~/boxes/dev1` — the box root and the
  operational box are the same directory; it needs its own `pnpm install` to
  replace the scaffold-time symlink before it will run.
- `bbx engine init` defaults the new box's `beebox` dependency to a `link:`
  reference back to this checkout, so edits here are picked up by the box
  without republishing anything.
- From the repo root, `pnpm bbx <args>` also works as a shortcut for
  `pnpm --dir beebox bbx <args>` — optional sugar; every command
  below also works with `cd beebox &&` first, which is the form
  that works from anywhere (including inside `beebox/`).

## Working on the frontend

`bbx engine serve --dev` only watches the backend — it does not run Vite, so
frontend edits won't hot-reload under plain `bbx engine serve --dev`. For a full
edit-and-see loop, run two terminals:

```bash
# terminal 1 — backend, watch mode
cd beebox
pnpm bbx engine serve --dev --port 3211 ~/boxes/dev1

# terminal 2 — frontend, Vite + HMR, proxies /api and /auth to the backend
cd beebox/src/frontend
FRONTEND_PORT=3210 BACKEND_PORT=3211 pnpm dev
```

Open `http://localhost:3210/`. If you're also running this monorepo's
personal dev router (port 3210/3211), pick different ports for one of
the two to avoid a collision.

### First-run account (auth is on, even in dev)

A dev box is authenticated — the first time you open it you'll hit a login
wall. Create your account once with `bbx engine auth create-user` (or open the
`First-run setup: …/auth/setup?token=…` URL the server prints to its console on
first boot). The credential store is home-level (`~/.bbx-auth.json`), so one
account works across every worktree's dev server — you set it up once.

After the owner account exists, its Admin page can issue 15-minute, single-use
member invites; local users can change their own password from Settings. The
Allowed Users list can also issue a 15-minute reset link for an existing member
who forgot their password; the member chooses the replacement password and is
then returned to ordinary login.

Authentication is always on: there is no operator opt-out to run a box
unauthenticated. (An in-process `openAccess` construction option exists purely
as a test seam — no CLI flag, env var, or config field turns it on.)

## Troubleshooting

Anything misbehaves — installs, missing binaries, auth, a stale
frontend build — run:

```bash
pnpm run doctor
```

It checks Node/pnpm versions, the workspace install, the external
binaries above, git-lfs filter registration, Claude Code auth, and
whether the frontend has been built, with a one-line remedy for each
failing check.
