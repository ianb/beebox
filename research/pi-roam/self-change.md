# Pi Roam: changing the running app without destroying it

Read at `24110871c`. `R/` is `apps/roam/`. See [README](README.md) for the
claim marks.

## What the agent may change

| Target | Allowed | Takes effect |
|---|---|---|
| A user plugin | Yes | On apply, live |
| A built-in plugin, running from a source checkout | Yes | On apply, live |
| The base (`src/`), running from a source checkout | Yes | On restart, after a check |
| Shipped code in an installed release | Not prevented, not supported; no apply looks at it **[docs]** `R/docs/base.md`, "Apply and restart" | Unclear; the next update replaces it **[inferred]** |

The power required is "Work on This device", which means the session's agent may
run commands on the server's machine. Each call checks it **[code]**
`R/plugins/control/agent-plugins.ts:50-54`. The reasoning is that such an agent
already has a shell there **[docs]** `R/plugins/control/README.md:98`.

## From edit to running code

An edited file changes nothing by itself. The server watches plugin folders and
marks them as changed. Code runs only after *apply*, called by the agent's tool,
by an owner's button, or by `pi-roam apply`. All three use one code path
**[code]** `R/src/applying.ts`, and applies run one at a time
(`R/src/plugin-changes.ts:1-3`).

1. **Discover and judge.** Read every manifest. Refuse a bad one, a reserved
   name, or a name that two folders claim. Refuse the whole apply if a required
   plugin would be missing.
2. **Build** each changed plugin with esbuild.
3. **Rehearse.** Run each new setup, and each affected object's factory, against
   a stand-in that records what it declares. Nothing is opened, bound or
   started.
4. **Commit.** The process switches to the new set in one step.
5. **Restart the affected objects.** Calls already running finish on the old
   code, for at most 5 seconds. Stored tables stay.
6. **Repeat** for each session worker, then publish the new page scripts.

Steps 2 to 5 are **[docs]** `packages/chord/docs/design.md` §21.

The failure rule is per plugin, never all or nothing. A plugin whose new code
fails keeps its old code, and the others proceed. If plugin A was edited
together with plugin B, needs something B now declares, and B failed, then A
stays old too. The authors first rolled back the whole process and replaced
that with this rule (`design.md:3772`).

Apply returns a record and stores it in `server/last-apply.json`. The record
lists each step, each process, what failed there with `file:line:column`, and
which base files need a restart **[code]** `R/src/applying.ts:330-352`,
`R/src/apply-records.ts`. It outlives the caller: an apply that reloads the
control plugin itself still finishes and is recorded.

## What happens when it breaks

| Failure | Result | Who learns |
|---|---|---|
| Does not build, or throws while loading | Old code keeps running | The agent, in the apply's answer, marked as an error |
| Type error | Not detected by apply; only by `npm run check` | The agent, if it runs the check |
| Page script throws while loading | That plugin is missing from the page | The owner's Plugins page; the agent only in its *next* apply |
| A view throws while rendering | An error replaces the view and the frame stays **[code]** `R/plugins/chrome/view-boundary.tsx` | The agent, if it calls the `errors` tool |
| The page's own frame fails | A notice with command-line repair steps **[code]** `R/src/web/no-root.tsx` | Whoever is looking |
| Worker code crashes | That session fails until retried | The session |
| **Server code crashes later** | The supervisor restarts the same code after 1 s, doubling to 30 s, without limit | The log |
| **Server code never returns** | Nothing ends it. A log line names a stall only once the process runs again **[code]** `R/src/stall-watch.ts` | The log |
| A stored-data migration throws | The data stays half-migrated and the old code refuses it | Whoever uses it |
| At start, an ordinary plugin fails | It is left out and logged. There is no old code to keep, because that lived in memory **[docs]** `R/docs/base.md` | `pi-roam status` |
| At start, a required plugin fails | The server does not start | `start.json`, `pi-roam start` |

The two bold rows are the gap. The server installs no handler for uncaught
exceptions; only the worker does **[code]** `R/src/worker.ts:179-180`. Node's
default then ends the server. The supervisor does not know which plugin was at
fault, and never turns one off **[code]** `R/src/supervisor.ts:194-229`.

There is one exception. A plugin update from npm or git that fails to load at a
start is marked, and the next start serves the earlier copy **[code]**
`R/src/plugin-sources/start.ts:55-62`. Folder plugins, which are the ones an
agent writes, have no earlier copy.

## Errors in people's browsers

This is the part Bee Box should study. Every signed-in person's page reports
render errors, uncaught errors, unhandled rejections and errors that code
reports itself **[code]** `R/src/web/page-errors.ts`. The server then
**[code]** `R/src/page-errors-store.ts:1-20`:

- maps each stack frame back to the source file and line;
- attributes the error to the first frame that is in a plugin, passing over
  frames in Roam's own code;
- merges repeats, and counts hits and pages;
- keeps the newest 20 per plugin and limits each reporter to 60 reports a
  minute;
- clears a plugin's errors when an apply publishes its page code again.

The agent reads a line such as:

```text
acme.x: TitleBarView threw (render) TypeError: … at web.tsx:41:22, ×3 in 1 page (Ann, owner), last 12:04:11Z
```

The errors are kept in memory only, and they are not pushed. The agent must
think to ask. The apply tool's description tells it to
(`R/plugins/control/worker.ts`, `applyTool`).

## Restarting for a base change

Before a restart from a checkout, Roam checks that dependencies match the
lockfile, that built files are not older than their sources, and that each
process's code loads **[code]** `R/src/start-check.ts`. If not, it refuses, says
what to run, and keeps running. An installed release skips the check (`:59-61`).

After a start that worked, the supervisor tries a failing start five more times
over about 31 seconds and then gives up. It has no older code to fall back to,
and its own comment says so (`R/src/supervisor.ts:15`).

The developer docs advise working on the base from a second, stable Pi:
working inside the Pi you change "takes down the session that would fix it"
**[docs]** `R/docs/developing.md`, "Two ways to sit".

## How a non-technical person recovers

Mostly they cannot.

- **A bad plugin, server still up:** an owner turns it off on the Plugins page.
  This works well, takes no restart and keeps the plugin's data.
- **A bad plugin that crashes the server:** edit `pi.json` by hand to list it
  under `plugins.off` **[docs]** `R/docs/developing.md`. The command line
  refuses while the server is down, and points to the same file **[code]**
  `R/src/bin.ts:1100`.
- **Undo a change:** ask the agent, or use git if someone made the plugin folder
  a repository. I found no history or revert in the product. `plugin new` writes
  a `.gitignore`, but I found no code that runs `git init`.
- **Undo a data change:** "Pi Roam has no rollback" **[docs]**
  `R/docs/data.md:136`. An automatic restore point is planned and unbuilt.
