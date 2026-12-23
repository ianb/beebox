# Pi Roam: the runtime

Read at `24110871c`. `R/` is `apps/roam/`. See [README](README.md) for the
claim marks.

## Processes

| Process | Runs | Ends or restarts |
|---|---|---|
| Supervisor | Starts the server as a child; holds one socket so `pi-roam stop` always finds it **[code]** `R/src/supervisor.ts:1-26` | Ends when the server stops cleanly |
| Server | Every plugin's `server.ts`, the store, HTTP and WebSocket | Restarted by the supervisor after a crash |
| Session worker | One forked Node process per chat session: the agent, and every plugin's `worker.ts` **[code]** `R/plugins/runner/worker-process.ts:148-159` | Stopped when idle. A crash fails that session until someone retries **[docs]** `R/README.md`, "Session workers" |
| `pi-env` | A Rust daemon for files, commands and terminals on This device or a remote machine **[docs]** `packages/env/README.md` | Terminals outlive a server restart |
| Page | Every plugin's `web.tsx`, in each person's tab | Takes new scripts without a full reload |

The language is TypeScript on Node 26.15.1 or newer, with React on the page.
Two in-repo libraries carry most of the weight:

- **Chord** serves live objects (state plus methods) between processes, and
  loads and reloads plugins.
- **Durable** runs the agent, so that a run continues after its worker
  restarts.

A session's agent runs in the worker, not in the server. An agent that crashes
its own process does not take the app down.

## What an app is

An app is a plugin that fills the page. A plugin is a folder
**[docs]** `R/docs/plugins.md` §1:

```text
plugin.json     name, title, description, icon, requires, version
plugin.ts       the maker of every name it declares
contract.ts     what other plugins may use
server.ts       once per Pi, trusted
worker.ts       once per session, as its agent
web.tsx         once per tab, as the person
```

All parts except the manifest are optional in principle; the file name decides
where the code runs. The base (`R/src/`) holds only what must exist before
plugins load. Everything else ships as 44 built-in plugins, including the
coding app, the title bar and the Settings pages.

Six built-in plugins are required, because the base cannot do its job without
them: sign-in, chrome, things, host-bridge, control and runner **[code]**
`R/src/required-plugins.ts`, `BASE_REQUIRED`. A discovery that lacks one is
refused: an apply ships nothing, and a start fails.

User plugins come from three places **[docs]** `R/docs/plugins.md`,
`R/docs/writing-plugins.md` §9:

- The Pi's own plugin folder, `~/.config/pi/server/<name>/plugins/`.
- A folder shared by every Pi on the machine, `~/.config/pi/plugins/`.
- A listed source: an npm package, a git repository, or a folder anywhere.

A copy of an npm or git source is staged and inspected before anything in it
runs. The names `pi.*` and `earendil.*` are reserved for shipped plugins.

## Loading and isolation

The server compiles each part with one esbuild call. It does no type check
**[docs]** `packages/chord/docs/plugin-authoring.md`, "How the app builds it".
Server and worker code then runs in the host process itself, through
`runInThisContext` **[code]** `packages/chord/src/node/plugins/evaluate.ts:50`.

There is no isolation between plugins:

- Server code runs "with access to all of this Pi's data", in the words of the
  install dialog **[code]** `R/plugins/chrome/messages.ts:220`.
- Workers inherit the server's whole environment **[code]**
  `R/plugins/runner/worker-process.ts:153`.
- Page code shares the page's origin, where the sign-in token is kept in
  `localStorage` **[code]** `R/src/web/page.tsx:153`.

Two things are isolated. The agent's code mode runs scripts in QuickJS with a
64 MB heap **[code]** `R/plugins/harness/codemode.ts:20-31`, although the tools
those scripts call have real power. HTML widgets run in a sandboxed iframe
([guidance.md](guidance.md)).

The launch post says so plainly: "We don't ship sandboxing yet. Agents run with
full access to the machines they work on."

## Desktop and server

They share all of the product code. The desktop apps are native shells around
the same page.

- **Mac:** a Swift app that carries its own Node and Roam. It copies them out
  of the bundle to a folder named by their hash, then runs the normal
  `pi-roam start` **[code]** `apps/roam-mac/PiKit/Sources/Pi/LocalPiState.swift:166-193`.
  If a server already answers, the app attaches to it. The server is detached
  and can outlive the app.
- **Windows:** a WebView2 viewer. It contains no server and starts none
  **[docs]** `apps/roam-windows/README.md`.
- **Linux:** the server and a browser. There is no desktop app.

## Browsers and phones

One WebSocket at `/chord` carries live state to every tab, and each tab counts
as one presence **[code]** `R/plugins/sessions/presence.ts:1-4`. A lost link
retries after 250 ms, up to every 5 s, and at once when the tab becomes visible
**[code]** `packages/chord/src/surfaces/connection.ts`. The service worker
keeps only the app shell, so offline a person sees the app without content.
Phones use the same pages.
