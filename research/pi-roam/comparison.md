# Pi Roam against Bee Box, with dispositions (2026-12-22)

Roam facts come from the notes in this directory, at `24110871c`. Bee Box facts
were read in this repository on the same day. Dispositions: **adopt**,
**adapt**, **reject**, **later**.

## The two approaches

Both products let an agent change running software. They differ in what can be
changed.

- **Roam** makes nearly everything changeable, then invests in loading changes
  well. A plugin can hold server code, stored tables and pages.
- **Bee Box** keeps the product out of reach. A box holds data, schemas, views
  and scripts, all in one git repository
  ([box layout](../../beebox/docs/box-layout.md)). Less can break, so less was
  built to report a break.

## What happens to a bad edit

| Case | Roam | Bee Box today |
|---|---|---|
| When an edit goes live | On an explicit apply | On save |
| Server-side code does not load | Old code stays; the agent is told at once | Old schema stays (`beebox/src/schemas.ts`, `loadOneSchemaFile`); the agent is not told |
| Page code does not build | Old code stays; the agent is told at once | The view stops claiming its cards, and the built-in display takes over; the agent is told only if it used the Write or Edit tool |
| A view throws while rendering | Error in place; the agent can ask for it, with file and line | Error in place (`ViewErrorBoundary.tsx`); the text goes to `.beebox/client-debug.log`, which box guidance does not mention |
| What the server is running | A record for each process | No answer; `bbx status` and `bbx health` load the files again in their own process |
| Code that crashes the server | Restart loop on the same code | Mostly out of reach. Scripts, triggers and view metadata run in child processes; schemas do not |
| Undo | None | Git history exists. No button or command uses it for box code |

The view row was checked on this date. `getViewMeta` was called on two small
views that both claim the `recipe` type. The valid one returned
`rendersCardTypes: ["recipe"]`. The one with a syntax error returned `[]` and
the description "Failed to compile". The page chooses a view from that list
(`beebox/src/frontend/src/lib/view-bindings.ts`, `pageViewFor`), so the fallback
in the page follows from the code and was not watched in a browser.

**Direction from the developer, after this comparison was drafted.** Some of
these recovery problems should be solved by a
[management agent above the boxes](../../issues/features/2026-12-22-management-agent-above-the-boxes.md),
which can enter a box and repair it. This bears on items 2, 4 and 12. Read their
dispositions as what must be possible, not as who does it.

## Adopt

**1. Errors that views hit in browsers, readable by the agent.** Roam maps each
browser error to the plugin's file and line, merges repeats, limits each
reporter, and clears the list when new code is published. Bee Box already
forwards browser errors to a log. What is missing is a source map for the build
that browsers load (only the `bbx view check` build has one,
`beebox/src/webapp/views/compiler/compile.ts`), the link to a view file, and a
way for the agent to ask. (Corrected 2026-12-23: this note first said that
browser builds had source maps.) Copy Roam's rule that these
reports are data, never instructions.
Filed: [agent reads errors its views hit](../../issues/closed/features/2026-12-22-agent-reads-errors-its-views-hit-in-browsers.md).

## Adapt

**2. The server answers for what it runs.** This speaks directly to the recent
incident, in which the server kept an old schema and the agent could not see or
fix it. Roam's apply does two jobs: it makes the change live, and it reports
what each process now runs. Bee Box needs the second, plus a reload on request.
One command could do both: ask the running server to reload the box's schemas,
then print, for each file, the version loaded, whether it matches the disk, and
any error. It must ask the server and fail plainly when none answers. This
closes both open issues with one mechanism.
Noted on: [force a reload](../../issues/features/2026-12-21-agent-forces-schema-reload.md),
[stale schema is invisible](../../issues/closed/bugs/2026-12-21-server-schema-staleness-invisible-to-agents.md).

**3. A broken view should not silently vanish.** Roam keeps the last good code
in memory and loses it on restart. Bee Box can do the same for views, as it does
for schemas, and must say so where the person looks. The smaller first step is
to keep the broken view's claim on its card type, so the existing error notice
appears.
Filed: [broken view falls back silently](../../issues/closed/bugs/2026-12-22-broken-view-falls-back-to-the-built-in-display-silently.md).

**4. Undo for box code.** Roam shows the cost of leaving this out: its only
answers are "turn it off" and "ask the agent". Bee Box has the history already.
A person should be able to return the box's schemas and views to how they were
before the last change, without asking an agent that may be the cause. Cards
written since then are the hard part.
Filed: [undo the last change to box code](../../issues/features/2026-12-22-undo-the-last-change-to-box-code.md).

**5. The widget sandbox, as evidence for an open decision.** Bee Box has decided
to revisit isolating views and figures. Roam ships a working form of the first
option in that issue: an iframe with no origin, a content policy, a message
channel, and shared state passed in rather than fetched. It also shows a gap to
avoid, since its policy lets widget code connect to any `https:` address.
Noted on: [isolate view and figure code](../../issues/decisions/2026-11-13-isolate-view-and-figure-code.md).

## Reject

**6. An explicit apply before any edit goes live.** Roam needs it because a
change can replace server code and stored tables across several processes. Bee
Box's edits are smaller, and saving is what makes working with the box feel
direct. Items 2 and 3 give the benefit, a known result, without a new step the
agent can forget. If edits across several files start to fail in between, see
item 11.

**7. Agent-written server code in the product's process.** One bad plugin puts
Roam's whole server in a restart loop, and one plugin can read everything. Bee
Box already runs scripts and triggers as children, and wants schemas out as well
([open issue](../../issues/bugs/2026-10-30-box-schemas-load-inside-the-server-process.md)).

**8. Letting the agent change the product itself.** Roam supports it only from a
source checkout. Its own docs advise running a second, stable copy beside the
one being changed. This agrees with the Bee Box rule that a box holds no product
code, and with the same finding on
[Imbue Studio](../imbue-studio/comparison.md).

**9. Fix-forward product updates.** Roam has no way back from a bad update. Bee
Box's deploy returns to the previous release, unless a box has applied a
migration that release does not know
([deploying](../../beebox/docs/server/deploying.md)). The Mac app restores the
previous engine image when a new one does not start
([mac-app](../../mac-app/README.md)). Nothing to take.

**10. Data in SQLite with versioned tables.** It gives Roam live queries, and
costs readable files, history and undo. A box is files in git on purpose.

## Later

**11. Rehearse a set of edits together.** Roam loads new code against a stand-in
before the switch, and holds back code that depends on a part that failed. Pick
this up only if a real case shows a schema and its view going live out of step.

**12. Start without the box's own code.** Neither product has it. A box schema
that never finishes loading would hang the server again after every restart
**[inferred]**. Moving schemas out of the server process removes the need, so
this stays a note on that issue.

**13. A declared engine version for box code.** Roam plugins declare the
versions they work with, and Roam flags a mismatch. Bee Box announces breaking
changes in [agent-changes](../../beebox/docs/box/agent-changes.md). Revisit when
boxes share views or schemas with each other, for example as
[starters](../../issues/features/2026-10-08-starter-manifest-and-scripted-first-turn.md).

**14. Test the examples in the box docs.** Roam type-checks and tests its
recipes' code. Its printed excerpts still drifted, because nothing compares
them. If Bee Box does this, generate the excerpt from the tested file.

**15. Roles that account for the agent's shell.** In Roam, permission to send a
message includes, in effect, the owner's shell. A Bee Box member can likewise
direct an agent that runs as the box's user. The per-box OS user limits the
reach to one box. Revisit if boxes gain a role that is meant to be weaker than a
member.

## What this does not settle

- Whether agents follow Roam's long tool descriptions well. That needs use, not
  reading.
- Whether people miss a preview before a change. Roam has none, and neither does
  Bee Box. No evidence was found either way.
