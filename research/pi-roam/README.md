# Pi Roam (public alpha 2026-12-21), read 2026-12-22

A dated snapshot of Earendil's Pi Roam against Bee Box, from its source. The
question was how Roam lets an agent change the running app without destroying
it. Per [research/AGENTS.md](../AGENTS.md) this corpus needs no cross-model
review.

**Source read:** [earendil-works/pi](https://github.com/earendil-works/pi) at
`24110871cb139a4a4cfb77fcec32cc6ceb147708` (package version 1.11.0). Paths in
these notes are relative to that repository. Nothing from it was installed or
run. Each claim is marked **[code]**, **[docs]** or **[inferred]**.

| Note | Covers | Status |
|---|---|---|
| [runtime.md](runtime.md) | Processes, what an app is, isolation, desktop and server, browser link | Read-out |
| [self-change.md](self-change.md) | From an agent's edit to running code; every failure case; recovery | Read-out |
| [guidance.md](guidance.md) | Prompts, tools, scaffold, docs, approval, widgets | Read-out |
| [product-updates.md](product-updates.md) | How Roam updates itself, data migrations, user plugins after an update | Read-out |
| [sharing-storage.md](sharing-storage.md) | Roles, sign-in, remote access, storage, backup, license | Read-out |
| [comparison.md](comparison.md) | Roam against Bee Box, with dispositions | Adopt 1, adapt 4, reject 5, later 5 |

## The five answers

1. **Runtime.** A Node server under a small supervisor, one worker process per
   chat session, and a React page over one WebSocket. An app is a plugin: a
   folder with a manifest and up to three TypeScript files, for the server, the
   session worker and the page. Roam's own coding app is built the same way.
   Plugin code is not isolated. The Mac app starts the same server and shows
   its page; the Windows app only shows the page of a server started elsewhere.
2. **Not self-destructing.** An edit does nothing until someone calls *apply*.
   Apply builds each changed plugin, rehearses it, and swaps it in. A plugin
   that fails keeps its old code, and the others proceed. This covers code that
   fails to build or load. Code that loads and later crashes the server is not
   covered: the supervisor restarts the same code. There is no undo, no version
   history of plugin code, and no safe mode.
3. **Guidance.** The standing prompt says little. A scaffold tool, long tool
   descriptions, and docs the agent reads by section do the work. A person does
   not preview or approve a change. Owners see a status chip and a list of
   changed plugins, without diffs. Open pages take new code live.
4. **Updating Roam.** User plugins live outside the product, so there is
   nothing to merge. Edits to the shipped code are unsupported. An update that
   does not start has no automatic way back, and stored data does not go back
   to an older version.
5. **Other.** MIT license. Data is in SQLite. Roles are enforced in the server
   for people, but an agent session has an unsandboxed shell. Sandboxing and
   scheduled tasks are announced as missing, and backups cannot be switched on
   in the app yet.

## What to take

Roam's best idea for Bee Box is that **the running server answers for what it
runs**. Apply returns a record for each process, and errors in people's
browsers come back to the agent with the plugin's file and line. Bee Box's
agent can ask neither question today.

Bee Box is ahead on recovery. A box's code is in git, a box holds no product
code, and a failed deploy goes back to the previous release. Roam has none of
these. Bee Box does not yet give a person a way to use that git history.

## Issues

Filed from this research:

- [A broken view silently hands its cards to the built-in display](../../issues/closed/bugs/2026-12-22-broken-view-falls-back-to-the-built-in-display-silently.md)
- [The agent can read the errors its views hit in people's browsers](../../issues/closed/features/2026-12-22-agent-reads-errors-its-views-hit-in-browsers.md)
- [Undo the last change to the box's own code](../../issues/features/2026-12-22-undo-the-last-change-to-box-code.md)
- [Watch: re-read Pi Roam](../../issues/watch/2026-12-22-pi-roam-sandboxing-and-restore-points.md)

Filed from the developer's direction in the same session:

- [A management agent above the boxes](../../issues/features/2026-12-22-management-agent-above-the-boxes.md)

Extended with a dated note:

- [An agent cannot force a schema reload](../../issues/features/2026-12-21-agent-forces-schema-reload.md)
- [A stale server schema shows nowhere](../../issues/closed/bugs/2026-12-21-server-schema-staleness-invisible-to-agents.md)
- [Isolate view and figure code](../../issues/decisions/2026-11-13-isolate-view-and-figure-code.md)
- [Box schemas load inside the server process](../../issues/bugs/2026-10-30-box-schemas-load-inside-the-server-process.md)

## Limits

- No hands-on use. How well a model follows the guidance, how long an apply
  takes, and how recovery feels are unknown.
- Radius (the paid relay) and dl.earendil.com are not in the repository.
- Roam's docs describe planned work beside built work, and cite an internal
  tracker (`ERNDL-…`) that is not public.
- The app is large: about 369,000 lines of TypeScript under `src/` and
  `plugins/`, test folders excluded. These notes follow the paths the questions
  asked about, not every plugin.

Secondary sources, read the same day: the
[launch post](https://earendil.com/posts/pi-roam/), the
[setup guide](https://docs.earendil.com/pi/latest/roam) (the same text as
`apps/roam/docs/pi-roam.md`), the [changelog](https://pi.dev/changelog), and
the [install script](https://pi.dev/roam/install.sh).
