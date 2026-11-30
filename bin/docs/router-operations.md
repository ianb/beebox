# Router operations

## Topology

`workstreams-app/src/router/server/listener.ts` composes the gated servers, boot, and
signal handling. Lifecycle lives in `router-core.ts`,
`router-worktree-start.ts`, `router-worktree-teardown.ts`, and
`router-lifecycle.ts`; effects in `router-effects.ts` and
`router-real-effects.ts`; pidfiles in `router-pidfile.ts`; proxy/dispatch in
`router-proxy.ts`, `router-dispatch.ts`, and `router-upgrade.ts`. Dev rendering
lives in `router-docs.ts`, `router-markdown.ts`, and `router-doc-browser.ts`
without lifecycle imports.

Read [the router protocol](router-protocol.md) before lifecycle or pidfile
edits. Its generation and concurrency invariants are authoritative.

One router on port 3210 fronts every checkout. Each worktree gets Vite plus
`bbx hub`; the hub starts one `bbx serve` child per active box.
`BBX_DEV_NO_HUB=1` selects the legacy single-server path.

## Startup failures and automatic retry

A worktree whose start fails is parked as `failed` and serves 503 to every box
under it. `POST /__router/retry/<name>` clears the record and answers 303 to
`/<name>/`; the next request to it (the browser following the redirect) starts
a fresh generation. From a browser it needs the boxholder's owner session; a browse-key
session sees the page but its Retry is refused. It works over the UDS without
an owner session, and `bin/workstreams down <name>` also clears the record.
Either way, from a terminal, follow it with a request to the worktree:

```
curl -X POST --unix-socket ~/.cache/beebox/router.sock http://localhost/__router/retry/main
```

Parking is not always permanent. A failure in the `waitForHttp` phase — the
router asked for a page and nothing answered within 180s — is the host saying
"too busy" rather than the worktree saying "broken", so the router restarts it
by itself up to three times, on a 2s / 8s / 30s backoff, and then parks for
good. Every other phase parks on the first failure (after the port-collision
re-allocation below, for a child that lost its port), because a child that died
(`childExit`), a spawn that never happened, or a pidfile that could not be
written says something about the worktree that restarting will not change.
Requests arriving before a scheduled retry is due get the 503 immediately rather
than queueing behind it.

A child that exits because its port was taken is handled inside the start
itself (`workstreams-app/src/router/core/port-collision.ts`). Vite reports
`Port <p> is already in use` (it runs with `--strictPort`); the hub reports
`EADDRINUSE` with `:<p>`. When `<p>` is that child's own port, the router kills
the attempt, allocates fresh ports, and starts again, up to two times, and the
waiting request gets the result. A third collision parks as `childExit`. The
router log shows `port <p> was taken during startup; re-allocating`.

Child ports come from 20000–32767 (`server/port-alloc.ts`), below the macOS
(49152+) and Linux (32768+) ephemeral ranges. Processes that bind port 0 and
outgoing connections take ports from those ranges, and every observed theft was
one of them.

An explicit retry resets that budget: the boxholder asking is a fresh start, not
the fourth of three. A worktree that reaches `ready` forgets its history, so an
unrelated failure weeks later gets the full budget again.

The failed-startup page says which of these applies in words, including how long
until the next automatic attempt, so a reader does not have to know the phase
vocabulary to tell "the machine was busy" from "this is broken".

A request for a parked worktree answers **503** with
`{"error":"worktree-unavailable","worktree","phase","retry"}`, or the rich page
when the caller asked for HTML. A down worktree is unavailable, not
unauthorized: it used to be reported through whichever authorization reason the
gate happened to produce — `target-box-unresolved`, or `owner-session-required`
once a client fell back to a non-box path — which points a reader at
credentials, sessions, and recent deploys, all plausible and all wrong. The bare
root `/` names no worktree, so it has no liveness fact to report and keeps its
401.

## Logs

Two kinds, both under `$BBX_STATE_DIR/logs/` (`~/.cache/beebox/logs/` by
default).

`<worktree>.log` holds one worktree's child output: Vite and the hub, teed as
they run, with a `=== router start <iso> ===` banner per generation.

`router.log` holds the router's own lines — every `[router <iso>] …` line the
console shows, which before 2026-09-15 existed only in the scrollback of
whoever started the process. Start a post-mortem here. The shapes worth
grepping:

```
[router <iso>] [<worktree>] frontend=<port> backend=<port> base=/<worktree>/
[router <iso>] [<worktree>] ready
[router <iso>] [<worktree>] startup failed in <phase>: <message> (load1 <n>)
[router <iso>] [<worktree>] <vite|fastify> exited code=<n> signal=<s>
[router <iso>] deny <method> <path> route=<kind> reason=<reason>
```

`<phase>` is a closed set — `spawn`, `pidStore.write`, `waitForHttp`,
`childExit` — and it is what distinguishes a machine that was too loaded to
answer in time from a child that died. The `load1` stamp on a failure is the
host's one-minute load average at that moment, so contention is recorded rather
than reconstructed afterwards.

The file is capped at 16MB with one rollover to `router.log.1`; there is no
third file, so two caps bound the disk. Denials are logged once per request, and
WebSocket-upgrade denials are throttled to one line per reason and path per ten
seconds — a client reconnecting on a timer would otherwise bury the log.

## Authentication and exposure

Authentication is always on. Every TCP request authenticates before proxying,
serving dev infrastructure, or cold-starting. Owner sessions guard router
control, the worktree list, and dev infra; box routes use box/session auth.
Tailscale identity headers are never trusted.

The Unix socket at `~/.cache/beebox/router.sock` (or
`$BBX_STATE_DIR/router.sock`) is the unauthenticated trusted-local capability
used by CLI tools. The opt-in machine-wide browse key grants read-only dev
browsing, not worktree-list or control routes.

Login/setup HTML is self-contained and form, OAuth, and redirect targets keep
the worktree prefix. `bbx tailscale setup --target <routerPort>` exposes the
whole router. Before recording exposure it probes `/__router/status` without
credentials and requires `401`; `200` causes refusal and teardown.

## Environment isolation

Each checkout's gitignored `beebox/.env` is parsed with `util.parseEnv` and
merged into Vite, hub, and box children; exported variables win. Every entry,
including `PATH` and `NODE_OPTIONS`, reaches those processes.

The router loads main's file for `BBX_BROWSE_API_KEY`. One router means one
machine-wide key. Worktree creation copies main's file minus `BOXES=` so an
isolated checkout cannot serve real boxes. Older worktrees need the same exact
filter when copying by hand.

Secret stores: each worktree's processes use their own store file. `main`
uses the machine store (`~/.config/beebox/secrets.json`) for the boxes it
serves, except boxes listed in main's `TEST_BOXES=` line (same entry syntax
as `BOXES=`). Each of those gets its own store file under the router state
directory (`secrets/main/<slug>.json`), passed to that box's hub child only,
so a test box never shares an entry with the boxholder's real boxes. A new
test box store starts empty. Each `TEST_BOXES=` entry must also be in
`BOXES=`; an entry that is not fails the start. `TEST_BOXES=` needs the hub:
the no-hub mode refuses to start with it.

## Activity and reloads

Only HTTP cold-starts or refreshes activity. WS upgrades to a cold worktree
return 503 and clients retry. Visible pages send a one-minute HTTP heartbeat;
hidden tabs go quiet, then reload and recover history on focus. HMR uses the
page origin.

Before an idle stop, the router asks the worktree's backend whether agent
work is running (`GET /healthz/work` on the hub, which asks each running box).
A chat turn in flight, a live background task, a local backup, or a wakeup
child keeps the worktree up; the router logs the keep and asks again one idle
period later. No answer (an older build, a wedged backend) stops it as before,
and so does work that has held it eight hours past its last request. The hub
asks the same question before it idle-stops one box. The router mints the
probe key per process and hands it to the backend only
(`workstreams-app/src/router/core/idle-stop.ts`).

Frontend code uses Vite HMR. If an edit does not show, compare `curl` of the
module URL with and without `?t=<now>`; a difference means the file watcher
missed the change (Vite polls on macOS for this reason). The hub runs checkout TypeScript without reload:
backend changes are reported `ready (stale)`; the agent runs
`bin/workstreams down <name>` and the next HTTP request starts fresh code. Bundled box children watch the
exact CLI artifact identity, stop mutations, drain requests/chat/scheduled
delivery, and exit for replacement. Timers re-arm from persisted state. After
ten minutes an incomplete drain reopens mutations and keeps old code with a
warning. Hooks rebuild the bundle only when an input changed. Packed and
`BBX_CLI_PREBUILT` installs do not use this dev reload path.

The global scheduler checks the same bundle identity only between complete
all-box passes; launchd `KeepAlive` replaces it. A standalone foreground
`bbx serve` or scheduler has no safe supervisor, so it exits or stays visibly
stale instead of spawning an overlapping successor.

Never restart the shared router or run `panic` from a worktree without the
boxholder's permission. Isolated tests require both `BBX_STATE_DIR` and
`ROUTER_PORT`. Router/supervisor edits need a main merge and boxholder restart
before they are live; workstreams-app child edits reload independently.

Background: [router exposure design](../../beebox/docs/implemented-plans/expose-dev-router.md).
