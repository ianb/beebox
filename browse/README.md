# browse

Thin wrapper around the upstream [`agent-browser`](https://github.com/vercel-labs/agent-browser) Chromium CLI, tailored for this monorepo.

`bin/browse` (at the monorepo root) is the access point. Everything passes through to the upstream binary except for these additions:

- **Worktree-aware URL rewriting** — `bin/browse open /dashboard` resolves to `http://localhost:3210/<this-worktree>/<box>/dashboard`.
- **Self-describing screenshots** — `bin/browse screenshot` writes a sidecar `<image>.json` with `{url, title, timestamp, takenInWorktree}`.
- **Indexed default path** — `bin/browse screenshot` with no path saves to `.claude/screenshots/NNNN-<slug>.png`.
- **Bounded settle wait** — `open`, `snapshot`, and `screenshot` wait for the app's React Query activity to quiet down (`<body data-bbx-loading="false">`), but only on this worktree's own origin, and only for `BROWSE_READY_TIMEOUT_MS` (default 15000) before proceeding with a note on stderr. `--no-wait` skips it. The wrapper passes the bound as `wait --timeout`, which keeps a page that never sets the marker — `about:blank`, any other site, the login wall — from hanging the command.
- **Always muted** — the browser launches with `--mute-audio`, so a page's sound never plays through the developer's speakers. The box agents' own browser (`beebox/src/core/browser/host-process/agent-browser.ts`) is muted the same way.
- **Per-session Chrome profiles** — each `--session <name>` gets `profiles/<name>` under the worktree's browse cache, because Chrome refuses to open a profile another live instance holds.
- **Long session names fit** — a `--session` name that would push `<socket dir>/<name>.sock` past 103 bytes runs under a shortened name (a prefix plus a hash of the whole name), the same on every call.
- **Shared browser** — `bin/browse --session <worker> --browser-of <host> …` works in its own pinned tab of the host session's Chrome instead of launching one. The host is any running session of this worktree. A worker attaches on its first command and never re-attaches; if its daemon exits, its commands fail. `close` on a worker only disconnects; its tab ends when the host closes. theme-check uses this for its parallel workers.
- **Upstream-call trace** — `BROWSE_TRACE=1` prints one `browse-trace:` line per upstream call to stderr.

Cheat sheet: [`.claude/skills/browse/SKILL.md`](../.claude/skills/browse/SKILL.md).

Scrolling is page-scoped by default. For an inner pane, pass its CSS selector
explicitly; the upstream command supports this form and the wrapper forwards
it unchanged:

```bash
bin/browse scroll down 500 --selector ".scroll-container"
```

Do not infer an active pane from the page. Discover the intended scrollable
element from the snapshot or its geometry, then target that selector. A bare
`scroll` can report success while leaving an inner pane at the same position
when the document itself has no scroll range.

**`BROWSE_BASE_URL`** overrides the router-derived base for a driver that owns its own server instead of going through the shared dev router (beebox's field-test harness starts a dedicated `bbx serve` on a free port). It moves both the `/`-leading path rewrite and the browse-key cookie's host, so `BROWSE_BASE_URL=http://127.0.0.1:4711/box bin/browse open /` drives that server's box and authenticates it with the short-lived cookie in this worktree's isolated profile. Unset (normal use) changes nothing.

### `runtime-lint:` lines

After a page command (and before `open`, `reload`, `back`, `forward`, `close`, which leave the page), `bin/browse` takes the app page's runtime-lint buffer and prints each record to stderr as `runtime-lint: <check> k=v …`, plus `runtime-lint: <n> dropped` if the buffer overflowed. They report a broken runtime invariant the app detected (for example a card body replaced while shown); see [client debug log](../beebox/docs/client-debug-log.md). Nothing prints when the app has no lint installed, the page is off this worktree's origin, or the browser did not answer. The drain does not change the exit code.

## Layout

```
src/                                  CLI entry, worktree detection, screenshot enhancement
packages/agent-browser-typed/         Typed TS interface to the upstream CLI surface
  src/commands/                       One typed function per upstream subcommand
  help/                               Checked-in `agent-browser <cmd> --help` snapshots
  src/scripts/verify-help.ts          Diffs captured vs current; reports drift
```

## Adding a typed command

1. Add `packages/agent-browser-typed/src/commands/<cmd>.ts` with a single exported function.
2. Re-export from `packages/agent-browser-typed/src/exports/agent-browser-typed.ts`.
3. Capture the help snapshot: `node_modules/agent-browser/bin/agent-browser-darwin-arm64 <cmd> --help > packages/agent-browser-typed/help/<cmd>.txt`.
4. `pnpm verify-help` to confirm it matches.

## Verifying upstream hasn't drifted

```bash
pnpm verify-help              # diff captured vs current; exits non-zero on drift
pnpm verify-help -- --update  # rewrite snapshots (do this only after also updating types)
```
