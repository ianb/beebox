---
title: "Move system-run verbs out of the agent's bbx"
status: partial
workstream: code-accounting-survey
issues:
  - ../../../issues/code-quality/2026-08-08-extract-bbx-serve-from-the-box-cli.md
---
# Move system-run verbs out of the agent's bbx

`bbx` has 64 agent verbs. Two months of production transcripts name 37 of them
nowhere. That count only pointed at candidates: a script can run a verb without
its name appearing in a transcript. The callers below decide. This plan moves the
verbs that only our own code or a developer runs to `bbx engine`, and deletes two
that nothing runs. The agent's command list then
holds what an agent uses.

**State on 2026-12-23.** Tracks 1, 3 and 4 and the first landing of Track 2 are
built ([surface-data.ts](../../src/cli/entry/surface-data.ts),
[renamed-refs.ts](../../src/core/renamed-refs.ts)). Still to do: Track 2's second
landing, which removes the old `bbx retro` spelling
([legacy-argv.ts](../../src/cli/entry/legacy-argv.ts)) after every box's installed
procedure says `bbx engine retro`. One production box has an edited copy.

**Issues addressed:** the "Verbs only the system runs" section of
[extract bbx serve](../../../issues/code-quality/2026-08-08-extract-bbx-serve-from-the-box-cli.md).
The dependency split, that issue's main subject, stays open.

## Design

No design section: no person sees a difference. The agent loses commands it did
not use.

## Smallest fix and budget

The smallest fix is four entries changed in one table, plus their callers. The
chosen design adds two deletions.

- **Source and tests:** about 250 lines changed for the moves, about 220 deleted.
- **Authored docs:** about 40 lines.
- **Generated output:** none tracked, except `docs/doc-graph.md`.

| Verb | Today's callers (searched below) | Outcome |
|---|---|---|
| `finalize` | the reactor, as a child process | move to `engine` |
| `reactor` | field test, one journey script | move to `engine` |
| `retro` | the stock retrospective procedure | move to `engine` |
| `pairing` | a developer, from `docs/notifications.md` | move to `engine` |
| `usage` | none; a person's report | move to `engine` |
| `relink` | none | stay; Track 4 makes most of its work automatic |
| `migrate-view-links` | none | delete |
| `dismiss` | none; the web page has its own path | delete the CLI verb only |
| `tick` | the agent, to run a schedule now; field and build evals | stay |
| `migrate-fields` | the agent, sent there by `bbx validate` | stay |
| `agent-context` | the Codex session-start hook | stay for now |

## Stated preferences this plan trades against

- The boxholder, 2026-12-23: "Maybe things only run by the system shouldn't be in
  bbx" and "yes, at least plan the bbx command moves".
- The older rule (boxholder, 2026-09-14), at `beebox/src/cli/entry/surface-data.ts:4`:
  "`bbx` carries only what a box agent can run". Its test is "can an agent call
  it". This plan changes the test to "does an agent have a reason to call it".
- The boxholder, 2026-12-23: "there are no other installs besides mine". So no
  aliases for the old spellings.

## What already exists

- `SURFACE` in `beebox/src/cli/entry/surface-data.ts` places each verb by its
  `audience`. Changing `agent` to `engine` moves it. Reuse.
- `beebox/test/cli/entry.surface.test.ts` fails when a moved verb is still
  documented to agents (`taughtButEvicted`). It reads two generated docs,
  scheduling and connectors, but not `bbx-commands.ts`, where `reactor` is
  documented, and only their `## bbx <verb>` headings. Track 1 makes it read the
  whole reference and every `bbx <verb>` in it.
- `todo-review`, `question-review`, `source-review` and `intentions` are already
  `engine` verbs that stock procedures call. `retro` has the same shape.
- Box admission looks past `engine` (`beebox/src/cli/lib/box-admission.ts:39`),
  so a moved verb keeps its locking.

## Prior art (external)

No decision here depends on an external premise.

## Ontology

No new nouns. "Agent verb" and "engine verb" are the two `Audience` values in
`surface-data.ts:27`.

## Tracks / scope

### Track 1: move `finalize`, `reactor`, `pairing`, `usage`

- **What:** change the four `SURFACE` entries to `engine`, each with a `reason`,
  and update the header comment to the new test.
- **Why this needs to change:** the generated command reference teaches agents
  `bbx reactor` and `bbx finalize`, while the guide ledger says "run by the
  system, not the agent" (`beebox/src/core/agent-guide/ledger.yaml`,
  `commands.system-run`).
- **Direction:**
  - `beebox/src/core/reactor/engine/subprocess.ts:53`: `argv: ["engine", "finalize"]`.
  - `beebox/src/field-test/run/pre-actions.ts:103` and
    `beebox/test/user-stories/journeys/phone-wait.ts:156`: `["engine", "reactor", …]`.
  - Delete the `## bbx reactor` and `## bbx finalize` sections from the package
    docs. Keep one line that names what flushes `_bookkeeping/output/`.
  - Replace the old spellings in the reference docs, `box-layout-spec/core.ts`,
    the ledger, and the recipe at `beebox/docs/prompts/logging.md:16`, which the
    public site publishes.
- **Vocabulary lock-ins:** `bbx engine finalize`, `bbx engine reactor`,
  `bbx engine pairing`, `bbx engine usage`.
- **Depends on:**
  - *Callers of `finalize` and `reactor`.* Searched `src`, `test`, `deploy`,
    `bin`, `schedules` and `templates` for the quoted verb and for
    `bbx <verb>`. The three call sites above are the only ones that run it.
    `wakeup` calls `runReactor` in process
    (`beebox/src/cli/commands/wakeup/command.ts:129`).
  - *Box files.* `git grep` over `_config`, `src`, procedure cards and shell
    scripts in all 8 production boxes, 2026-12-23: no `finalize`, `reactor`,
    `pairing` or `usage`.
  - *The machine.* No systemd unit, cron file or `/usr/local/bin` script on the
    server names `reactor`, `finalize` or `retro`.
- **First implementation chunk:** the `SURFACE` entries, the three callers, the
  doc sections and the widened test, in one commit.

### Track 2: move `retro`

- **What:** `retro` moves in two landings. The first adds `bbx engine retro`,
  keeps `bbx retro`, and ships the new procedure. The second removes `bbx retro`
  after all 8 boxes are seen to run the new spelling.
- **Why this needs to change:** the same shape as `todo-review`, on the other side.
- **Direction:** edit the three commands and one comment in
  `beebox/templates/procedures/process-retrospective.procedure.card`. Fix its
  precheck (see *Failure modes*).
- **Vocabulary lock-ins:** `bbx engine retro status`, `bbx engine retro scan`.
- **Depends on:**
  - *Both spellings work at once.* `SURFACE` holds one audience per verb, so the
    old spelling is an argv rewrite: `retro` joins the list in
    `beebox/src/cli/entry/legacy-argv.ts`, with a notice on stderr. The second
    landing deletes that entry.
  - *A box gets the new procedure before it can run it.* The deploy runs
    `bbx engine migrate --sweep --within-maintenance` on each box
    (`beebox/deploy/deploy.sh:937`) while the box is held. The verb always passes
    `refresh: true` (`beebox/src/cli/commands/migrate.ts:143`), and the sweep then
    calls `refreshGeneratedDocs` for a box that is `current`, `applied` or in
    `attention` (`beebox/src/core/migration-sweep.ts:142`). That runs
    `generateDocs`, which runs `installProcedures`
    (`beebox/src/core/docs-gen/generate/core.ts:246`). `docsRefreshHasWork` gates
    it; a changed engine makes it true.
  - *An unedited copy updates itself.* `installProcedures` replaces a copy that
    matches the last installed version and parks the update otherwise
    (`beebox/src/core/box/structure/defaults.ts:60`). Seven of the 8 production
    copies match the current template by hash. One is edited, so its update may
    merge or park.
  - *That path can fail for one box and the deploy goes on.* A failed converge
    prints a line and the box reopens (`beebox/deploy/deploy.sh:938`), and a
    sweep that ends in another status skips the refresh. So the second landing
    waits for a check, not for the deploy.
- **First implementation chunk:** the entry, the template, its precheck and the
  docs in one commit. Before landing, run it once on a throwaway box: install
  the old procedure, run the sweep, read the file.

The check between the landings reads each box's installed card for the old
spelling. If the edited box still has it, its three commands need a change by
hand. That is a write in a production box, so it needs its own yes.

### Track 3: delete `migrate-view-links` and the `dismiss` verb

- **What:** remove the two CLI modules, `beebox/src/core/views/link-migration.ts`
  and its test. This is cleanup beside the moves, and can be cut.
- **Why this needs to change:** `migrate-view-links` rewrites a link form that
  is retired. The web page dismisses a question without the CLI verb.
- **Direction:** delete. Keep `beebox/src/core/commands/dismiss.ts`: the web
  page's "Later" runs it through `runCommand` (`beebox/src/webapp/trpc/routers/actions.ts:45`).
  Fix `beebox/docs/questions.md:135`. `test/cli/entry/select-verb.test.ts:19` uses
  `migrate-view-links` as a naming example; use another verb.
- **Vocabulary lock-ins:** none.
- **Depends on:** `core/views/link-migration.ts` has one importer,
  `migrate-view-links.ts` (searched `src` and `test` for the import path; the
  only other hit is its own test).
- **First implementation chunk:** the whole track, one commit.

### Track 4: a commit that moves files fixes the references

- **What:** the boxholder, 2026-12-23: "Relink is good, we just need to make it
  happen more automatically". The pre-commit check asks git which files the
  commit renames, and rewrites the links and `ref:` fields that broke, with the
  rewriters `bbx mv` uses.
- **Why this needs to change:** `bbx mv` fixes references. A plain `mv` or
  `git mv` does not, and the commit only warned. Of the 8 production boxes,
  three have broken links; one has 17 that `relink` could fix (dry run,
  2026-12-23). Six of the 8 have several commits with renames in two months.
- **Direction:** `beebox/src/core/renamed-refs.ts`, called first in
  `runPreCommitChecks`. The rules:
  - Follow only a rename git recorded with the same file name, or with 90%
    similarity. Git pairs short cards of one type by their shared text.
  - Follow a directory only when all its moved files went to one place.
  - Leave a reference alone when something still stands at the old path, and
    when the file went to the trash.
  - Stage the fix only in a file with no unstaged edits. In
    `git commit -- <paths>` stage nothing: git restores the real index
    afterwards, and the fix would then look reverted. The fix stays on disk and
    the commit names the files.
  - A failure prints a line and never blocks the commit.
- **Left to `bbx relink`:** a target that is missing with no rename in the same
  commit. That search goes by file name and can be wrong, so it is not automatic.
  The commit's warning now names the command.
- **Not covered:** a moved file's own relative links, and a path in plain text.
- **Vocabulary lock-ins:** none.

## Could this be simpler?

The simplest version is to delete the two doc sections and leave the verbs. An
agent would then stop reading about `reactor` and `finalize`. It fails on
`bbx --help`, which still lists them, and it leaves the table's rule saying the
opposite of what the boxholder decided. The move itself is one word per verb, so
the fuller version costs little.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| The reactor spawns a `finalize` spelling that does not exist, so queued mail stays queued | no: `engine.integration.test.ts` replaces `runFinalize`. Track 1 adds a test that runs the real child on a test box | the run logs "Finalize failed" and still reports success (`beebox/src/core/reactor/engine/core.ts:159`) | **silent** |
| A box's retrospective still says `bbx retro` | no | the precheck reads any failure of `retro status --check` as "nothing to do" | **silent** |

> **Critical gap:** the retrospective's precheck is
> `if ! bbx retro status --check > /dev/null 2>&1; then exit $CHECK_SKIP`. An
> unknown command therefore looks like a quiet day, and the box stops learning
> from its chats without a word. So does any real failure today: `--check` exits 1
> for an empty queue, and the CLI exits 1 for its own errors. Track 2 gives the
> empty queue its own exit status, skips only on that, and lets stderr through. A
> test runs the real precheck with an empty queue, a ready one, and a failure.

> **Critical gap:** a failed finalize should fail the reactor's result. That is
> a fix to today's behavior, small, and part of Track 1.

## Agent-flow / user-flow edge cases

Walk, a job arrives: `wakeup` calls `runReactor` in process → the agent finishes
the job → `runFinalize` spawns `bbx engine finalize` → `buildProgram` finds the
verb under `engine` → `installBoxAdmission` drops `engine` and admits it as
before → queued cards are sent.

Walk, the nightly retrospective: the scheduler runs the procedure → the precheck
runs `bbx engine retro status --check` → the scan runs → a report lands.

- **Wrong verb:** an agent types `bbx reactor` from an old transcript. Commander
  answers "unknown command". ADDRESSED: no reason to run it.
- **Partial rollout:** ADDRESSED in Track 2 by two landings.
- **Stale ref, two agents, hand-edit drift, fabricated value, validation error,
  stored state:** no card, field or stored state changes.

## NOT in scope

- **`tick`.** The scheduler does not use the verb; it calls `runTick` in process
  (`beebox/src/core/schedule/scheduler/pass.ts:15`). The verb is how an agent
  runs a schedule when the person asks, so it is an agent verb that had no call
  in this period.
- **`migrate-fields`.** `bbx validate` tells the agent to run it
  (`beebox/src/cli/commands/validate/report.ts:54`).
- **`agent-context`.** Only the Codex hook runs it, so it fits the rule. But its
  spelling is written into `.codex/hooks.json` in every box, and a miss breaks
  the start of each Codex session. Move it when that hook next changes.
- **Verbs that depend on a feature's future:** `handle`, `intake`, `extfile`,
  `location`, `template`, `connector`, `doctor`, `upload`, `todos`. Agents are
  told about them. Decide those feature by feature.
- **Taking `engine` out of the `bbx` binary.** That is the parent issue.

## Open design questions

- **Is the `usage` report worth keeping?** It is 482 lines (`core/usage.ts` and
  the verb), and the only reader of the token counts the box records. My lean is
  to move it now and delete it when the planned command-use log exists.

`relink` stays (boxholder, 2026-12-23); see Track 4.

## Knowledge audits

No new agent-facing concept. Rerun `bbx-surface-engine-boundary`,
`bbx-surface-force-wakeup` and `outbound-notifications`.

## What will hold this after it ships

`entry.surface.test.ts`, widened to the whole generated command reference: a verb
on the engine side cannot be taught to agents. The finalize test runs the real
child, so a renamed verb fails it.

## Implementation order

1. Track 1.
2. Track 3, independent.
3. Track 2, first landing.
4. Track 4, independent.
5. Track 2, second landing, after the check on all 8 boxes.

## Rollout shape

Two landings. No data changes. Between them, read each box's installed
procedure and its next retrospective run: the scan ran, or skipped with the new
status.
