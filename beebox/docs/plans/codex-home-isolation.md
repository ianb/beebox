---
title: "A separate Codex home for Bee Box on a developer's machine"
status: partial
workstream: codex-home-isolation
issues: []
---
# A separate Codex home for Bee Box on a developer's machine

Codex keeps every thread in one folder, its "Codex home" (`~/.codex` unless
`CODEX_HOME` says otherwise). On the boxholder's Mac, Bee Box shares that folder
with the ChatGPT desktop app, so the phone app listed a test box's chat. This
plan gives Bee Box its own Codex home on a machine where that folder exists.

**Issues addressed:** none. Searched `issues/` for `codex`, `CODEX_HOME`,
`.codex/sessions`, `remote control`, `codex home`.

## Where it stands

The code and docs are in place: [`src/lib/codex-home.ts`](../../src/lib/codex-home.ts)
chooses the home, and [configuration.md](../server/configuration.md#a-separate-codex-home-on-a-developers-machine)
describes the setup. A chat turn on this worktree's test box wrote its thread in the
new home. A batch agent run there is not recorded. Still to do at landing
([Rollout shape](#rollout-shape), steps 3 to 5): the import of existing chats, the
switch-over of the local box servers and scheduler, and the boxholder's phone check.

## Design

No design section: nothing in the box changes for a person. What goes away is
Bee Box's chats in another app's list.

## Smallest fix and budget

Smallest fix: when `~/.local/share/beebox/codex-home/` exists and `CODEX_HOME` is
not set, Bee Box uses it as the Codex home. Making the folder turns it on.

One track. Source and tests about 100 changed lines; authored docs about 50; generated 0.
`pickBoxSubprocessEnv` has three uses, all in `src/`: `script-env/core.ts:182`,
`script-env/core.ts:252`, `subprocess-allowlist.ts:176`. `codexHomeDir` has two
calling files: `core/codex-usage.ts`, `core/box-backup/run/inventory.ts`.

## Stated preferences this plan trades against

- Boxholder, through the handoff: "yes, for testing and stuff especially. I
  suppose I'm neither here nor there when it comes to cross model reviews. But
  workstreams should work as normally".
- Boxholder, in session: "note again workstreams use the ~/.codex but when
  development does test calls with codex, it shouldn't take that. And cross model
  review could go either way, depending on what's simplest and most straight
  forward".
- Boxholder, in session, on sign-in: chose "Link to your sign-in" over a second login.
- Production must keep working unchanged; nothing writes `~/.codex` without the
  boxholder's yes. The linked sign-in is the one exception, and it was chosen: a
  token refresh writes `~/.codex/auth.json`, as it does today.

## What already exists

- `CODEX_HOME` is on the subprocess allowlist: `src/lib/subprocess-allowlist.ts:67`,
  `"CODEX_HOME", // Keep explicit agent env aligned with auth preflight and plugin installation.`
- `src/services/codex-rollout-model.ts:40` `codexHomeDir(env)` answers "which home":
  the given environment's, or this process's when none is given. Reused.
- `src/lib/state-dir.ts:14` `BBX_STATE_DIR`: "Machine state that belongs to the
  person rather than to any one box". The new folder goes there.
- Tests set `CODEX_HOME` in every process (`test/helpers/isolate-codex-home.ts`).
- `ensure-codex-plugin.ts` installs the plugin into whichever home its
  environment names, and repairs a registration whose checkout is gone.

## Prior art (external)

All evaluated-only, tested against the pinned codex-cli 0.180.0 in throwaway homes
with fake tokens and a local token endpoint:

- A token refresh in a home whose `auth.json` is a symlink writes through it: the
  link stays, and both homes read the new refresh token.
- Two processes that refresh at the same moment collide (the second gets
  "refresh token reused"), in one shared home and across two linked homes alike.
- `codex login` writes through the link. `codex logout` removes only the link and
  leaves the target file. That was tested with an API key; whether a ChatGPT
  logout also revokes the shared token is UNVERIFIED.
- `app-server` has no option for the thread source it records. `thread/list`
  defaults to "interactive sources"
  (`ThreadListParams.sourceKinds`), and app-server threads are recorded as `vscode`.
- `thread/read` on a copied rollout returns no turns: the text comes from
  `thread_history_1.sqlite`. `thread/resume` rebuilds it from the rollout, without a login.

## Ontology

- **Codex home** (exists; `codexHomeDir`): the folder one Codex process keeps its
  login, config, threads and databases in. Not `<box>/.codex/`, which is a box's hook config.
- **Dedicated Codex home** (new): `~/.local/share/beebox/codex-home/`, the Codex home
  all Bee Box processes of one user share when it exists. Its `auth.json` is a link
  to the user's own.

## Tracks / scope

### Track 1 — Use the dedicated home when it exists

**What.** One function decides the Codex home for a process that has no
`CODEX_HOME`; the subprocess environment and `codexHomeDir(undefined)` use it.

**Why this needs to change.** The ChatGPT app lists what is in `~/.codex`.

**Direction.** New `src/lib/codex-home.ts`:

```ts
export function dedicatedCodexHome(homeDir: string): string   // <homeDir>/.local/share/beebox/codex-home
/** CODEX_HOME when set, else the dedicated home when it exists, else undefined (Codex's default). */
export function configuredCodexHome(env: NodeJS.ProcessEnv, homeDir?: string): string | undefined
```

`pickBoxSubprocessEnv` sets `CODEX_HOME` from `configuredCodexHome(sourceEnv)`.
`codexHomeDir(undefined)` uses `configuredCodexHome(process.env)`; with an
environment given it is unchanged, because that environment is the child's whole
environment and already carries the name.

The opt-in real-Codex test (`backend.real-codex.test.ts`) uses only the dedicated
home. Without one it skips and says how to make it; it never falls back to `~/.codex`. The replay bench's sandbox adds the folder to its denied paths.

Docs: `docs/server/configuration.md` (what the folder is, how to make it),
`docs/box-work.md`, and `docs/testing/real-models.md` (a hand-written probe that
starts `codex` itself sets `CODEX_HOME`).

**Vocabulary lock-ins.** The path `~/.local/share/beebox/codex-home`.

**Depends on.**

- Every Codex process Bee Box starts gets its environment from
  `pickBoxSubprocessEnv`. Searched `beebox/src` for `codexBinaryPath`,
  `AppServerTransport`, `createCodexSdkSession`:
  - `ensure-codex-plugin.ts:71`, `codex-cli/core.ts:63` and `:152`,
    `codex-cli/auth-app-server.ts:64`, `codex-history-server.ts:49`: `agentAllowlistEnv()`.
  - `codex-run/core.ts` batch agents: `buildScriptEnv`.
  - `codex-app-server/chat/run.ts` `startup`: `prepareCodexEnvironment(opts.env)`,
    which `core/chat/session/run/start.ts:124` builds with `buildScriptEnv`.
  - `src/dev/codex-protocol.ts:191`: inherits `process.env`, but only generates
    types and starts no thread.
- Workstream sessions and cross-model reviews do not go through `beebox/src`:
  they start `codex` from `bin/`. `git grep CODEX_HOME -- bin` finds nothing.
- Production and the container have no such folder: nothing in `beebox/src`,
  `beebox/deploy` or `beebox/docker` creates it (no hit for `codex-home`).

**First implementation chunk.** The function, the two call sites, and their test.

## Could this be simpler?

- *Set `CODEX_HOME` in the dev router and the scheduler's launch file.* No source
  change, but the hub drops the name for the servers it starts
  (`hub/supervisor/child-env.ts` does not list it), and a `bbx` command typed in a
  terminal, a knowledge audit or a dev script would still use `~/.codex`. Those are
  the test calls the boxholder named.
- *Keep one home and make the threads look non-interactive or use another model
  provider name.* It rests on what the phone app happens to filter, which OpenAI
  does not document, and app-server offers no source setting.
- *One home per box.* It isolates boxes from each other, which nobody asked for,
  and needs a link, a plugin install and databases for each box and worktree clone.
- *A setup command.* The setup is two shell commands, once, on one machine.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| The link's target is gone (signed out of `~/.codex`) | Existing readiness tests cover "logged out" | The box says Codex is not signed in | Clear |
| Admin → Codex sign-out removes the link | No | A later sign-in from Admin writes a real file there: a separate login. The doc says how to restore the link | Clear: the box shows signed out |
| Admin → Codex sign-in replaces the developer's own login | No | As today; the doc says so | Clear |
| Both homes refresh at once | Tried by hand | Codex's own; same as two processes today | As today |
| A checkout with older code keeps using `~/.codex` | No | Ends when the branch merges `main` | Silent; accepted, short-lived |
| A chat made before the change is read in the new home | Tried by hand on copies | The one-time import below | Silent without the import: an empty or dead chat |

## Agent-flow / user-flow edge cases

Chat turn on a test box:

1. The person sends a message; the chat session builds its environment with
   `buildScriptEnv` → `pickBoxSubprocessEnv`, which now names the dedicated home.
2. `ensureCodexPluginInstalled` runs `codex plugin list` in the same home and
   installs the plugin on first use.
3. `codex app-server` reads the linked login and writes the thread under
   `codex-home/sessions/`. The desktop app watches `~/.codex` and sees nothing.
4. Reading the chat back uses `agentAllowlistEnv()`: the same home.
5. Usage reads the model with `codexHomeDir(env)`: the same home.

The way out: delete the folder and Bee Box is back on `~/.codex`. Chats made
meanwhile stay behind in the deleted folder.

- Wrong tag / wrong field, stale ref, two agents on one card, hand-edit drift,
  fabricated value, validation error: not reachable, no card or field is involved.
- Partial migration / transition state: ADDRESSED (older checkouts, above).
- Stored state that never clears: the folder itself is the switch. ADDRESSED.
- What the developer's `~/.codex` adds today and the new home will not have: a
  default model and effort, Codex memories, desktop plugins and MCP servers,
  Adrafinil and notification hooks, and trust for the Bee Box plugin's two hooks.
  A fresh home reports those hooks as `untrusted`. Bee Box does not depend on
  them: it validates edits itself (`codex-run/core.ts:113`,
  `codex-app-server/chat/parent-turn.ts:158`) and expands included guidance itself
  (`codex-run/core.ts` `includedBoxContext`). What is lost locally is validation
  feedback in the middle of a turn. A server with a fresh home behaves the same way.

## NOT in scope

- Cross-model reviews: they are `codex exec` runs, which the phone was not seen to
  list, and moving them means changing `bin/`. Leaving them is simplest.
- Removing old Bee Box threads from `~/.codex`: a write there needs its own yes.
- `findCodexRollout` misses compressed (`.jsonl.zst`) rollouts, so box backups
  leave out older Codex chats. Found here; filed as an issue.
- Trusting the plugin's hooks in the new home: trusting a hook is a person's action.

## Open design questions

None. Sign-in was the open one, and the boxholder chose the link.

## Knowledge audits

No new concept for a box agent.

## What will hold this after it ships

A unit test on `configuredCodexHome` (set, folder exists, folder missing) and one
that the child environment carries it. The existing `codexHomeDir` tests keep the
"environment given" rule.

## Implementation order

1. Function, call sites, tests, replay-bench path, real-Codex test, docs: one commit.
2. Verification on this Mac.

## Rollout shape

1. On this Mac: `mkdir -m 700` the folder, link `auth.json`.
2. Verify with a real chat turn and a batch agent on this worktree's test box: a
   new file under `codex-home/sessions`, no new Bee Box file under `~/.codex/sessions`.
3. Before landing, import the existing chats of the real local boxes: 45 threads,
   141 MB, in two boxes. `main`'s code still uses `~/.codex` then,
   so no box reads a half-filled home. A throwaway script copies each rollout
   (reading `~/.codex` only), resumes it once in the new home to rebuild its
   history, and restores its date, which the resume sets to now. Tried on copies
   of the 39 chats in one box: every one came back with its turns, date and
   list entry. The script is not shipped: one machine, once. The roughly 390
   batch-run threads of those boxes stay in `~/.codex`; no chat list shows them.
4. Land, when the boxholder says so: stop the local box servers and the scheduler,
   run the import again for any chat whose `~/.codex` file changed after step 3,
   then start them on the new code, which switches them to the new home.
5. The boxholder looks at the phone: a new box chat is absent, and a Codex
   workstream session is still listed.

## Plan review

Cross-model review by codex gpt-6.2-sol, 2026-12-28. Accepted: the real test must
not fall back; import before the switch; the phone check covers workstreams.
Not taken: refusing Admin sign-in and sign-out while linked (unchanged from today,
and the boxholder chose the link with that stated); a `bbx source watch` delivery
command named `codex` (the person's own command); child overrides of `CODEX_HOME`
(only tests pass one); backup of a linked login (only the container sets
`BBX_BACKUP_DEDICATED_HOME`); the replay bench's login source (it reads the same
login the link points to).

Diff review by the same model, same day: no code findings. The guide now says to
stop the servers before switching and what `CODEX_HOME` reaches; the final import
moved before the restart.
