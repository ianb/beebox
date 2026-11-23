# Browse (OpenCode / Anomaly) vs `bin/browse`

*2026-11-22. Snapshot of [anomalyco/browse](https://github.com/anomalyco/browse) at
`@opencode/browse` 0.1.5 stable / 0.1.6-dev.256 (product page
`opencode.ai/product/browse`). MIT. Repository created 2026-10-27; 202 npm versions in
four weeks; ~1K stars; maintained by the OpenCode team, who state "We don't take pull
requests." Method: read the README, `rust/PLAN.md` and relay source from a shallow clone;
ran the dev build hands-on against a throwaway Chrome for Testing profile and an
isolated relay; measured it against `bin/browse` on this worktree's `test1`.
Not related to the community `opencode-browser` plugins, which did not matter here.*

## What it is

An MCP server plus a Chromium extension that let an agent drive **the person's own
browser**: their tabs, logins and extensions. It does not launch a browser.

- **Relay** (`browse serve`, Rust, ~5 MB native binary): a long-lived local HTTP server on
  `127.0.0.1:19988`. Keeps agent tabs, captures, recordings, and runs `execute` scripts in
  an embedded QuickJS. Started on demand; exits after 30 minutes idle.
- **Extension**: connects to the relay over a WebSocket and executes CDP commands through
  `chrome.debugger`. Chrome shows its "started debugging" bar while attached.
- **Clients**: `browse mcp` is a stdio proxy to the relay. Every tool is also a CLI command
  (`browse navigate <url>` prints a tab id; `browse snapshot --tab <id>`). The CLI is the
  native binary talking HTTP to the relay, so a command costs one small process.
- **Handles**: tabs, not sessions. `navigate` opens a background tab in a collapsed tab
  group and returns its id; tabs idle for 10 minutes close. Tabs can carry
  `allowedOrigins`, `readOnly`, and a stable chosen id.
- **Snapshot**: Playwright's injected `ariaSnapshot` script in an isolated world, refs
  `e1…`, iframes included. Scopes to `<main>` by default and says what it left out.
- **Tools**: navigate, snapshot, click/fill/type/press/select/hover/drag/scroll, eval,
  wait_for, dialog, upload, screenshot/screenshot_diff (with numbered labels), network and
  console capture, tab recording, emulate, WebMCP, plus `handoff` (person does a login or
  2FA step, clicks Continue) and `demonstrate` (records a person's clicks as a flow).
  Non-OpenCode MCP clients get only `execute`/`status`/`tabs` by default; `execute` runs JS
  with a Playwright-style `page` shim.
- **Stealth**: never enables the CDP domains pages can detect, "human-like" mouse curves
  and paced typing on by default. Bot walls are reported and handed to the person.
- **Auth/profile**: whatever the browser is signed into. Pairing is a one-time code
  entered in the extension's options page, exchanged for a per-browser key (ECDH).
- **Updates**: the relay checks hourly and installs new releases by default
  (`OPENCODE_BROWSER_AUTO_UPDATE=off` disables). `browse install` edits the config files
  of every selected agent, `~/.claude.json` included.

## Hands-on

Installed into a scratch npm prefix; XDG data/state/config pointed at scratch; port pinned
to 19977; auto-update off; never ran `browse install`. Loaded the dev extension unpacked
into **headless** Chrome for Testing 150 with a scratch `--user-data-dir`, and paired by
driving the options page with agent-browser over CDP.

- Pairing and connection worked headless. Navigate, snapshot, eval and emulate worked.
- The dev app needed the browse key. Browse restricts cookie writes to the tab's host, and
  there is no cookie command; I set a non-HttpOnly cookie through `eval`. Our wrapper sets
  an HttpOnly cookie through CDP (`browse/src/worktree.ts`), which page JS cannot read.
- **Screenshots hung** in headless Chrome: every `screenshot` timed out at 60 s with
  `screenshot.nudge` retries in the relay log, on a visible tab, with or without a viewport
  override. Headed mode was not tried. The product targets a headed, person-owned browser.
- Snapshot of the `test1` chat page: Browse 1,046 bytes (scoped to `<main>`; skips the
  nav bar's 8 controls and element ids); `bin/browse snapshot -i` 3,368 bytes, with
  `id=bbx-…` annotations that tours and agents use as selectors.

### Measurement: 20 sequential commands

10 × snapshot + 10 × `eval document.title` on the same `test1` page, three runs each.
Client CPU is user+sys of the command chain; daemon and Chrome CPU stayed under 0.4 s in
every mode and is omitted.

| Mode | Wall (s) | Client CPU (s) | Per command |
|---|---|---|---|
| `bin/browse` | 10.6–11.0 | 11.2–11.3 | ~530 ms |
| `bin/browse --no-wait` | 9.8–9.9 | 10.4–10.5 | ~490 ms |
| agent-browser native client, own session | 0.17–0.20 (one 1.3) | 0.08–0.13 | ~10 ms |
| Browse CLI | 0.21–0.36 | 0.09–0.15 | ~12 ms |

The agent-browser daemon is as fast as Browse's relay. The cost is in our wrapper. A
`node` shim that logged `agent-browser.js` invocations showed that one
`bin/browse snapshot -i` spawns the agent-browser client **10 times** (`get url` ×4,
`cookies set`, `wait --fn …bbxLoading`, `snapshot -i`, a ui-scan `eval`, `get attr`, the
runtime-lint drain `eval`), and `bin/browse eval` spawns it 5 times. Each spawn is
`node agent-browser.js` → native binary
(`browse/packages/agent-browser-typed/src/runner.ts`), on top of `bin/browse`'s own
`node` (to parse `.env`) and `tsx` start-up (~170 ms alone).

## Comparison with agent-browser as we use it

| Concern | agent-browser + `bin/browse` | Browse |
|---|---|---|
| Browser | Its own Chrome for Testing, headless, scratch profile per worktree and per `--session` | The person's real browser through an extension |
| Concurrency | One daemon + Chrome per session; worktrees fully isolated by socket dir and profile | One relay per port, many tabs in one browser; isolating worktrees would need one relay, one port, one browser profile and one manual pairing each |
| Per-command cost | Native client ~10 ms; our wrapper ~500 ms | ~12 ms |
| Headless | Works, including screenshots | Screenshots hang (headless CfT 150) |
| Auth for dev URLs | HttpOnly browse-key cookie seeded via CDP | No cookie command; page JS only |
| Setup | `pnpm install` | Extension + pairing code per browser; `install` edits agent configs |
| Reproducibility | Pinned in `package.json`; `verify-help` catches CLI drift | Self-updates hourly by default |
| Worth borrowing | — | `handoff`, labeled screenshots, `<main>` scoping, `screenshot_diff`, tab recording |

What our wrapper adds that any replacement would need: `/`-path rewrite to this
worktree's router URL, browse-key cookie seeding, the `data-bbx-loading` settle wait,
indexed screenshots with URL/title sidecars, runtime-lint drain, muted audio, per-session
profiles, superseded-daemon reaping, the Clerk extension build, and stuck-daemon
detection.

## Recommendations

| Idea | Disposition | Traced to |
|---|---|---|
| Replace agent-browser in `bin/browse`, tours, theme-check | **reject** — needs a headed, paired, person-owned browser; headless screenshots hung; no per-worktree isolation without manual pairing per relay; self-updating | `browse/`, `beebox/test/tours/tour-lib/browse.ts` |
| Use for box agents' browser | **reject** — same reasons; box agents run without a person present | `beebox/src/core/browser/host-process/agent-browser.ts` |
| Cut the wrapper's per-command process chain (spawn the native binary, not the `node` shim; fold the preflight `get url`/`cookies set`/drain calls; keep one client per tour session) | **adapt** — the measurement shows the daemon is not the cost | appended to [theme-check --all saturates the dev machine](../issues/code-quality/2026-11-17-theme-check-all-saturates-the-dev-machine.md) |
| Real-browser path with `handoff` for logged-in or bot-walled sites | **later** — Claude in Chrome already covers agent use of the person's browser here; revisit with the stealth-fetcher decision | [fetch-blocked-pages](../issues/features/2026-10-04-fetch-blocked-pages.md) |
| Snapshot scoped to `<main>` with an "N controls not shown" note; numbered labels on screenshots | **later** — token savings are real but our `id=bbx-…` annotations and nav controls matter to tours | [browse snapshot scoped to main](../issues/features/2026-11-23-browse-snapshot-scoped-to-main.md) (`annotatedSnapshot`) |
