# Docker install (local + VPS)

Run a beebox in a container. The same image and `compose.yaml` serve a
box locally as a developer install and, unchanged, on a cheap VPS as the cloud
install. Everything lives in `beebox/docker/`.

The image bakes in the host requirements that make a from-source install
fiddly: Node 24, the system binaries the agent expects (`pandoc`,
`imagemagick`/`magick`, `poppler-utils`, the Excel reader `python3-openpyxl` +
`xlsx2csv`, `fclones` on amd64, plus `git`/`git-lfs`), the native
Claude Code CLI, and the beebox engine itself. You supply a box (a git
repo you own, bind-mounted at `./data/box`) and a Claude login.

Authentication is Claude **subscription login** (`claude auth login`), the same
as everywhere else in this project. `ANTHROPIC_API_KEY` is ignored by design.

## Prerequisites

- Docker with Compose v2 (`docker compose version` ≥ 2.24 — the `env_file`
  `required: false` form is used).
- A clone of this repo (the image is built from source; there is no published
  image yet).

All commands below run from `beebox/docker/`.

## Local

```bash
cd beebox/docker

# 1. Build the image and initialize a box into ./data/box (one time).
docker compose run --rm box bbx init /data/box

# 2. Authenticate Claude (one time): open the printed URL in a browser, paste
#    back the code it shows. Credentials persist in a named volume.
docker compose run --rm box claude auth login

# 3. Start the server.
docker compose up -d

# 4. Open the box.
open http://localhost:3210/box/
```

The box is served at **`/box/`** — the slug is the basename of the box
directory (`/data/box` → `box`), which is the one root (shapeVersion 3):
package machinery and the underscore content areas together; the entrypoint
serves it for you.

The port maps **loopback-only** (`127.0.0.1:3210:3210`) by default, so nothing
outside the host can reach it until you opt in (see [VPS](#vps-cloud-install)).

### First run

On the first `docker compose up`, the entrypoint runs a one-time box-local
`pnpm install` (a v2 box is a package and needs its own dependencies) before
serving. Give it a minute; subsequent starts are immediate. Follow along with
`docker compose logs -f box`.

If you start the server before initializing a box, the container exits
nonzero and prints the exact `bbx init` command to run — it never serves an
empty volume.

### PWA install

Once the box is open in Chrome/Edge/Safari, use the browser's "Install app" /
"Add to Home Screen" to get a standalone window and (with VAPID keys set) push
notifications. See `.env.example` for `BBX_VAPID_*`.

### Updating

The image is built from source, so an update is a pull + rebuild:

```bash
git pull
docker compose build --pull
docker compose up -d
```

Your box (`./data/box`), Claude credentials, and accounts (the named
volumes) are untouched by a rebuild.

**Upgrading from an install without the `home` volume** (before
2026-10-05): local accounts, stored provider keys, and the Codex login lived
in the container itself, which every recreate discarded. The first start with
the new compose file is one more such recreate. Open the first-run setup link
from `docker compose logs box` to create the owner account again, re-enter
keys in Admin → Secrets, and sign in to Codex again. The box itself and the
Claude login (`claude-auth` volume) carry over. From then on, all of it
survives updates.

**The box converges on start.** Before serving, the container runs
`bbx migrate --sweep` (card data) and `bbx docs refresh` (the box's generated
agent docs, card rules, and managed skills) against `/data/box`, so an engine
update does not leave the box on the old shape. A box with nothing pending
prints nothing; the sweep commits each migration it applies to your box's git
history, skips a box whose tree is dirty until next start, and stops at a
migration that needs a human. None of that can stop the server coming up —
watch `docker compose logs box` for what it did. See
[`migrations.md`](../cards/migrations.md).

Set `BBX_SKIP_CONVERGE=1` to turn it off and run
`docker compose run --rm box bbx migrate --sweep` yourself instead.

## VPS (cloud install)

The same compose project runs on any small VPS (a $5/month box is plenty).
Two ways to expose it: a public domain with automatic TLS (Caddy), or a
private tailnet with zero open ports (Tailscale).

Copy `.env.example` (in the repo, one level up) to `beebox/docker/.env`
and set what you need. For a public deployment set at least:

```bash
PUBLIC_URL=https://box.example.com   # your domain
BBX_DOMAIN=box.example.com            # used by the Caddy profile
```

### Public domain + automatic TLS (Caddy)

1. Point an A/AAAA record for your domain at the VPS.
2. Copy the Caddy config and set the domain:

   ```bash
   cp Caddyfile.example Caddyfile
   # BBX_DOMAIN in .env is substituted into it at runtime
   ```

3. Bring up the box **and** the Caddy front door:

   ```bash
   docker compose run --rm box bbx init /data/box     # once
   docker compose run --rm box claude auth login      # once
   docker compose --profile public up -d
   ```

Caddy binds 80/443, fetches a Let's Encrypt certificate for `BBX_DOMAIN`
automatically, and reverse-proxies to the box (WebSocket upgrades included).
The box stays on its loopback mapping inside the compose network — Caddy is the
only public listener. Without `--profile public`, the `caddy` service is not
started at all.

#### Checklist: proving a fresh public deployment

The compose/Caddy wiring is exercised by `docker/smoke-vps-install.sh`, but
that run uses Caddy's internal CA. A real Let's Encrypt issuance needs a real
domain and public 80/443. On a fresh Debian/Ubuntu VPS with Docker installed
(`curl -fsSL https://get.docker.com | sh`) and an A record `box.example.com`
already pointing at it:

```bash
git clone <repo-url> beebox-mono && cd beebox-mono/beebox/docker
cat > .env <<'ENV'
PUBLIC_URL=https://box.example.com
BBX_DOMAIN=box.example.com
ENV
cp Caddyfile.example Caddyfile
docker compose run --rm box bbx init /data/box          # ~1 min after the image builds
docker compose --profile public up -d
docker compose logs -f box                             # wait for "listening"; note the one-time setup URL
```

Expected, in order:

1. `docker compose logs caddy` shows `certificate obtained successfully` for
   the domain within ~30s (an ACME `http-01`/`tls-alpn-01` challenge over the
   public 80/443). A `failed to get certificate` line with `dns` or
   `connection refused` means the A record or a firewall, not the compose
   file.
2. `curl -sI https://box.example.com/ | head -1` from your laptop (no `-k`)
   prints `HTTP/2 200` or a `302` to the login page — a trusted cert.
3. `curl -sI http://box.example.com/ | head -1` prints a `308` redirect to
   https (Caddy's default).
4. The setup URL from the box log opens in your browser at the real domain
   (it is built from `PUBLIC_URL`), and creating the owner account lands you
   in the box.
5. `docker compose down && docker compose --profile public up -d` comes back
   without a second issuance (`caddy-data` volume kept the cert).

To record the run, keep the `certificate obtained` log line, the two
`curl -sI` first lines, and `docker compose exec box claude --version`.

### Tailscale-only (no open ports)

> **Status: not yet exercised end-to-end.** The smoke harness
> (`docker/smoke-docker.sh`, `docker/smoke-vps-install.sh`) does not cover
> this path. Live proof is tracked in
> [`issues/features/2026-07-19-installation-remaining-work.md`](../../../issues/features/2026-07-19-installation-remaining-work.md)
> item 2 — treat the steps below as unverified until that item records a run.

To reach the box privately over a [tailnet](https://tailscale.com/) with
nothing exposed to the public internet, the box keeps its normal loopback
mapping and Tailscale Serve fronts it with TLS. Which topology applies
depends on where `bbx` runs: on a host with `tailscaled`, `bbx tailscale
setup` drives the setup; in the Docker install, a sidecar container does.

**Host-daemon (from-source or VPS-host install, `bbx` on the same machine as
`tailscaled`):**

1. [Install Tailscale](https://tailscale.com/download) on the host and run
   `tailscale up`.
2. Run `bbx tailscale setup` — it auto-detects the hub port from the hub config
   (`~/.config/bbx/hub.json`); pass `--target <port>` only for a
   non-standard/standalone `bbx serve`. It inspects the real Tailscale and serve
   state and tells you the single next step — logging in, approving the machine,
   enabling tailnet HTTPS — looping until the box is reachable at
   `https://<host>.<tailnet>.ts.net/`. `bbx tailscale status` is the read-only
   version of the same inspection; `bbx tailscale stop` removes the mapping.

   Run `bbx tailscale setup` as the SAME OS account the box server runs as (the
   service account in prod, not root or an admin). The exposure record it writes
   (`~/.config/bbx/tailscale-exposure.json`, or `BBX_TAILSCALE_EXPOSURE_FILE`) is
   bookkeeping for `bbx tailscale status`/`stop` — drift detection and scoped
   teardown of the serve mapping. It does NOT gate server startup (there is no
   unauthenticated mode left to guard); a setup run under a different user just
   records the mapping where `status`/`stop` won't find it.

   On the host-daemon path setup still fails closed: it refuses to expose a
   server that doesn't report an authenticated posture at its `/auth/me`
   (Tailscale membership is never treated as authentication). Current `bbx
   serve`/`bbx hub` are always authenticated — there is no unauthenticated mode
   anymore — so this refusal is a guard against pointing setup at the wrong port
   or at a legacy/foreign server.

**Docker container (`bbx` runs inside the container, which has no
`tailscaled`):** `bbx tailscale setup` cannot drive a host daemon it can't
reach — run inside the container it reports `binary-absent`, which is your
cue to use the sidecar topology instead. `compose.tailscale.yaml` is that
sidecar, following Tailscale's own
[sidecar container](https://tailscale.com/kb/1282/docker) shape: a
`tailscale` service holding the tailnet identity (`TS_AUTHKEY`) and a Serve
config (`tailscale-serve.json`) that terminates HTTPS on the tailnet and
proxies to `box:3210` over the compose network. The box service keeps its
`127.0.0.1:3210:3210` mapping unchanged; only the sidecar is tailnet-facing.

1. In the Tailscale admin console, create an auth key (Settings → Keys;
   reusable is convenient, tagged if you use ACL tags) and put it in
   `beebox/docker/tailscale.env` — its own file, read only by the
   sidecar (`.env` is also fed to the box service, so the key must not go
   there):

   ```bash
   cp tailscale.env.example tailscale.env      # then set TS_AUTHKEY=tskey-auth-...
   ```

   In `.env`, set the box's public URL now — the first-run setup link is
   minted from it on the first start, so it has to be right before step 3:

   ```bash
   PUBLIC_URL=https://beebox.<your-tailnet>.ts.net
   TS_HOSTNAME=beebox          # optional; the machine name on the tailnet
   ```

2. Make sure [HTTPS certificates](https://tailscale.com/kb/1153/enabling-https)
   are enabled for the tailnet (Serve needs them).
3. Bring up the box with the overlay on top of the base file — never the
   overlay alone:

   ```bash
   docker compose run --rm box bbx init /data/box                       # once
   docker compose run --rm box claude auth login                        # once
   docker compose -f compose.yaml -f compose.tailscale.yaml up -d
   docker compose -f compose.yaml -f compose.tailscale.yaml logs -f tailscale
   ```

   The sidecar logs its registration; if the key needs device approval the
   log says so and the admin console shows the pending machine.
4. Open `https://<TS_HOSTNAME>.<your-tailnet>.ts.net/` from any device on the
   tailnet; the setup link in `docker compose logs box` points at the same
   origin.

`docker compose config` with both files is validated; the sidecar has not
yet been run against a live tailnet (the installation issue's ledger tracks
that run).
To change the Serve config, edit `tailscale-serve.json` and restart the
sidecar (a single-file bind mount is not always picked up by Serve's
reload).

**The sidecar path has NO bbx-side guard, by construction.** The sidecar
applies `TS_SERVE_CONFIG` directly; `bbx tailscale setup` never runs and no
exposure intent is written, so setup's posture refusal never gets a chance to
inspect this topology. Authentication is always on, so the box behind the
sidecar still requires a login — but keep the box loopback only
(`127.0.0.1:3210:3210`) so the sidecar stays the only tailnet-facing path, and
rely on the box's own always-on auth wall as the protection here.

### Exposing a local dev environment

The steps above are for a single deployed box (`bbx serve`/`bbx hub`). A
from-source checkout running the shared dev router (`pnpm dev`, monorepo
root) is a different target: `bbx tailscale setup --target <router-port>`
(the router's port, e.g. `3210`) exposes the *whole* router — every worktree
and box it's serving — over the tailnet through one authenticated front door,
rather than a single box. Setup verifies the router's auth gate is actually
live (an anonymous request over Serve must get a `401`) before recording the
exposure, and refuses to expose an ungated router. See `bin/AGENTS.md` for the
router's auth model and `docs/implemented-plans/expose-dev-router.md` for the
full design.

### Box login (on by default)

The box requires a login. Create the first (owner) account with
`docker compose run --rm box bbx engine auth create-user`, or open the first-run setup
URL the server prints to its log. This uses the built-in local password method —
no external service. Credentials are scrypt-hashed in `~/.bbx-auth.json` (mode
0600) in the runtime user's home, the `home` named volume, so they survive
rebuilds and recreated containers.

Once that owner exists, use a box's Admin page to create a 15-minute,
single-use member invite. It can be pinned to an email or left open for the
recipient to enter one, and the recipient sets their own password. Signed-in
local users can change their password from Settings. If a member forgets it,
the owner can issue a reset link beside that member in Allowed Users; the member
chooses the replacement and their existing sessions are revoked. Owner recovery
still uses `bbx engine auth set-password` in the container. Invites, resets, and credentials
are global to this installation, while each accepted invite grants access only
to the box that issued it.

**Google OAuth (optional additional method).** To also allow Google sign-in
(e.g. from more than one device), set a Google OAuth client:

```bash
GOOGLE_OAUTH_CLIENT_ID=...
GOOGLE_OAUTH_CLIENT_SECRET=...
```

(Same vars as `.env.example`; the box's Google connectors reuse them.)

## Claude auth: interactive vs headless

`docker compose run --rm box claude auth login` is the primary path. The
container has no browser, so the CLI prints a sign-in URL
(`https://claude.com/cai/oauth/authorize?...`) and then waits at
`Paste code here if prompted >`:

1. Open the URL on any machine with a browser and approve the sign-in.
2. Anthropic's page then shows a one-time code (it does not redirect back
   to the container). Copy it.
3. Paste it into the waiting terminal and press Enter. The CLI exits on
   success; the login persists in the `claude-auth` named volume.

`docker compose run` allocates a TTY when your terminal has one, which is
what the paste step needs; over a bare SSH pipe or in a script it hangs —
use the token fallback instead. A mistyped code prints `Invalid code` and
keeps waiting; Ctrl-C and run the command again. Confirm with
`docker compose run --rm box claude auth status` (`"loggedIn": true`).

If interactive login is awkward on a headless server, use the **token
fallback**: a long-lived token in the box's secret store.

1. On a machine with a browser, run `claude setup-token` and copy the token.
   It is good for about a year.
2. Store it and grant it to the box:

   ```bash
   docker compose run --rm box bbx secrets set claude-oauth-token   # paste at the hidden prompt
   docker compose run --rm box bbx secrets grant /data/box claude-oauth-token
   ```

   Without a terminal, pipe the token in instead:
   `printf '%s' "$TOKEN" | docker compose run --rm -T box bbx secrets set claude-oauth-token`.
   Admin → Secrets does the same from the browser.

The store lives in the `home` volume. The box hands the token to the agent's
Claude CLI for each run; nothing to restart. When it expires, set it again.
A `CLAUDE_CODE_OAUTH_TOKEN` line in `docker/.env` does not work: the box does
not pass that variable on to the agent.

The check is the box's Admin page, or its health check, which says "signed in
with the box's long-lived token" when the grant is in place.
`docker compose run --rm box claude auth status` checks the interactive login
only. Serving pages needs no login; running an agent (chat, reactor) does.

**Codex** is the other engine. Sign in from the box's Admin → Agents page, or
in a terminal with `docker compose run --rm box codex login --device-auth`
(open the printed URL, enter the code). The login persists in the `home`
volume.

## Data and volumes

- **`./data/box`** — the box package (a git repo you own): cards, config,
  runtime state, and box-authored code. Bind-mounted, so it lives on the host
  and survives everything Docker does. Back this up.
- **`claude-auth`** (named volume) — the Claude login credentials. Survives
  `docker compose down` and rebuilds.
- **`home`** (named volume) — the runtime user's home: local accounts and
  invites, the session signing key, the machine secret store (provider keys),
  the Codex login, and the uv/Docling caches. Survives `docker compose down`
  and rebuilds. On the first start the container fetches Docling (CPU
  PyTorch) and its model weights into it in the background: about 2 GB, a
  minute or two on a fast connection (`docker compose logs box` names the
  log file).

> **Warning:** `docker compose down -v` deletes named volumes, including
> `claude-auth` and `home`. You will need to sign in to Claude and Codex
> again, recreate accounts, and re-enter stored keys. Plain
> `docker compose down` (no `-v`) is safe.

## Ownership note (bind-mount UID)

The container runs as a fixed non-root user (UID 1000) that owns `/app` and
`/data`. The image sets `git config --global --add safe.directory /data/box`,
so git won't complain about the bind-mounted repo even when host and container
UIDs differ. If your host user is not UID 1000 and you hit an ownership error,
override the service user in a compose override (`user: "<uid>:<gid>"`).

## Verifying the whole path

`beebox/docker/smoke-docker.sh` builds the image and runs the full
lifecycle (empty-volume refusal → `bbx init` → serve → HTTP 200 → teardown) on a
throwaway compose project and a non-3210 host port. Run it after changing
anything under `beebox/docker/`.
