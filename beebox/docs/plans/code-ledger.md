---
title: "Code ledger: what every module does, what every feature costs"
status: active
workstream: code-accounting-survey
issues:
  - ../../../issues/code-quality/2026-09-14-what-can-we-remove-sweep.md
---
# Code ledger: what every module does, what every feature costs

A survey of `beebox/` that records, for every source file, what it does, which
feature it serves, what depends on it, and whether it should stay. It exists so
the boxholder can choose what to remove from evidence. This workstream changes
no product code. Removal is later work, after the boxholder marks what goes.

**Issues addressed:**
[what can we remove](../../../issues/code-quality/2026-09-14-what-can-we-remove-sweep.md)
is partly answered: the ledger is the evidence and output shape that issue asks
for. It stays open until removals land. Related, not closed:
[structured module docs and code search](../../../issues/features/2026-08-12-structured-module-docs-and-code-search.md)
(the ledger's one-sentence descriptions could seed it) and the open `retire-*`
and `remove-*` issues in `issues/code-quality/`, which the ledger cites instead
of rediscovering. Searched the queue for "dead code", "unused", "survey",
"accounting", "code size", "capability map", "feature inventory".

## Design

No design section: nothing a person meets in a box changes. The one new surface
is a developer page under `/<worktree>/dev/`.

## Smallest fix and budget

The smallest version is one agent listing suspicious code from `knip` output.
It fails the request, which is a complete accounting: it cannot price a feature
or show that nothing was missed.

| Part | Estimate (lines) |
|---|---|
| Collector, schema, checker, clone search, summary (`bin/`) | ~1,200 source, ~300 tests |
| Viewer page | ~250 |
| This plan and the worker brief | ~450 docs |
| Ledger data (one JSON object per line) | ~3,400 rows; survey output, not counted |

About 2,200 authored lines, driven by the evidence checker and the removal
calculation. Marginally a BIG CHANGE by count; the boxholder approved the survey
and its data, and nothing ships to a box. No product type or signature
changes.

## Stated preferences this plan trades against

- Boxholder: *"I want to do a big survey of the code... what is there, what
  does each piece of code do, what features are implemented, etc. I expect
  there's both a lot of duplication, effectively dead code, code that
  implements features that aren't relevant, etc. I want to try to bring the
  size down through thorough accounting"*, and *"start with beebox, plan to do
  the whole monorepo. The dev tools should get this treatment too."*
- Relevance is the boxholder's decision. The survey prices and asks.
- Boxholder, 2026-12-23: *"Note this is going to be a big information
  organization task, so treat it as such"*, and *"Keep note of things like voice
  where I explored lots of settings etc, but now probably have settled on a
  smaller set of patterns"*. The second is the `settled` category and track 7.
- The boxholder prefers extending existing dev tools to new surfaces. The page
  follows `dev/project-size/` and is listed through `dev/tools.json`.
- Engineering principle 4 and 6 (no resilience to the impossible; right-sized
  defensiveness) define the `guard` category below.
- Minimize invented concepts. The nouns are listed under Ontology; there is no
  scoring and no confidence field.

## What already exists

- **Import graph.** `scanPackage` (`beebox/src/dev/layout/scan/package/scan.ts:123`)
  returns every file with resolved import edges, including type-only and dynamic
  ones. Run on 2026-12-23 over `beebox` and `beebox/src/frontend`: 28,380 edges,
  0 unresolved. Reuse. `bin/test-graph.ts` keeps only each test's closure, not
  direct edges, so it does not fit.
- **knip** (`pnpm lint:knip`) reports one unused file, `bin/lib/detach.ts`. Its
  config counts tests as consumers (`knip.ts`: *"The suite is a consumer too: an
  export reached only from a test is used."*). With tests and script globs
  removed from its entries and its `node` and `vitest` plugins off, it reports
  71 files and 657 exports. Those are leads: a script may be run by path, and
  an export may be used inside its own file. Reuse as evidence.
- **project-size** (`bin/project-size.ts`) counts non-blank lines per category.
  The ledger uses the same measure so totals agree.
- **Feature surfaces in code.** `SURFACE` (`beebox/src/cli/entry/surface-data.ts:61`)
  lists every `bbx` verb; `routerMembers` (`src/webapp/trpc/routers.ts`) lists
  every tRPC router; `src/schemas.ts` registers card types;
  `src/connectors.ts`, `src/plugins.ts`, `templates/procedures/` and
  `package.json` scripts list the rest.
- **slopo** (its config was removed 2026-12-23) finds near-duplicates by embedding. It sends
  source to an external service and is opt-in, so this run does not use it.
- **Past sweeps** (`docs/implemented-plans/dup-sweep-backend-final.md`,
  `dup-sweep-backend-remaining.md`, `ui-primitives-dedup.md`,
  `frontend-visual-near-duplicates.md`, `small-dependency-sweep.md`) merged
  known copies and recorded which look-alikes are intentionally separate, for
  example `parseTimespan` and `parseDuration`. Workers must check these before
  calling something a duplicate.

## Prior art (external)

No decision depends on an external premise. No search was made.

## Ontology

- **Module:** one source file. Every row is one file; the summary and page roll
  rows up by directory. Tests have their own records, not rows.
- **Slice:** a named set of paths surveyed by one worker. Every surveyed file is
  in exactly one slice.
- **Surface:** one entry point a person, a box agent, or a developer can use: a
  `bbx` verb, tRPC router, HTTP route file, card type, page, connector, plugin,
  template procedure, or package script. Extracted from code, not hand-listed. A
  router with several jobs is listed by procedure, a verb by subcommand.
- **Feature:** something a person, box agent, or developer can do. It has one
  or more surfaces; a surface may serve several features. Machinery with no surface of its own (git access, locking,
  UI primitives) is a feature of kind `platform`.
- **Facts:** what a script can measure about a file: lines, importers, tests,
  last change. Workers never write facts.
- **Judgment:** what a worker writes: purpose, features, verdict, evidence.
- **Verdict:** `keep`, `merge`, `delete`, or `ask`.
- **Cut:** a line range inside a kept module with its own verdict.
- **Attributed lines of a feature:** lines of files that serve only it
  (*exclusive*) and, separately, files it shares with others (*shared*).
- **Removable lines of a set of features:** files whose every feature is in the
  set, plus tests whose every product import is in those files. Files that
  retained code still imports are listed as *edits needed*, because each
  importer must change first. Two features removed together can free files that
  neither frees alone, so removable lines are computed per set and never summed.
- **Option:** one value of a setting, variant, provider, model, theme or mode
  that the code supports side by side with others.

## Tracks / scope

### Track 1: Facts, schema, checker

**What.** `bin/code-ledger.ts` with `facts`, `packet <slice>`, `check`,
`price`, `remove <feature>...` and `usage` commands, and modules in `bin/lib/code-ledger/`.

**Why.** Slices are only comparable if every worker starts from the same
measurements and every claim has the same shape.

**Direction.** Data lives in `dev/code-ledger/`:

| File | Written by | Content |
|---|---|---|
| `slices.json` | hand | slice id, include paths, exclude paths |
| `features.json` | hand | features, kind, surfaces, question for the boxholder |
| `slices/<id>.jsonl` | worker | one judgment row per module |
| `overlaps.jsonl` | cross-slice pass | jobs done by more than one module |
| `logging-gaps.json` | hand | events that would answer a usage question |
| `decisions.json` | hand | questions for the boxholder, each naming the rows it covers |
| `options.json` | hand | option families, with what boxes chose |
| `spot-checks.jsonl`, `refutations.jsonl` | verifiers | the random sample, and the attempt to refute each deletion |
| `facts.json`, `usage.json`, `prices.json` | generated | measurements; counts from boxes; totals and the price of each decision |

A judgment row:

```json
{"path":"beebox/src/…","does":"One sentence.","features":["chat-send"],
 "verdict":"merge","into":"beebox/src/…","saves":120,"category":"duplicate",
 "why":"…","evidence":[{"at":"beebox/src/x.ts:12","quote":"verbatim"},
 {"search":"runOldThing","in":["beebox","bin"],"hits":["beebox/src/x.ts"]}],
 "callers":["spawned by path from beebox/src/…"],"unsure":"…",
 "cuts":[{"lines":[40,88],"verdict":"delete","category":"dead","why":"…","evidence":[]}]}
```

- `category` is required for every verdict but `keep`:
  `duplicate`; `dead` (no live entry point, a flag never set, a finished
  migration or compatibility shim); `guard` (handles a state that cannot occur;
  needs evidence from the runtime boundary, not only the types); `hedge`
  (handles something possible but not worth its cost); `verbose` (the same
  behavior fits in much less code); `settled` (an option from an exploration
  that has since settled on others); `relevance` (works, but may not be wanted).
  `hedge`, `settled` and `relevance` always have verdict `ask`.
- `saves` is the worker's estimate of lines removed by a merge. For `delete`
  the line count is the saving. Totals show estimates apart from counts.
- `callers` names non-import callers: spawned by path, registry lookup, unit
  file, box code, native app, hand-run command.
- `unsure` says what the worker could not determine.

Facts per file: non-blank lines, importers (product, developer, test), tracked
files that mention its path or file name in text, how it is reached, exports
that only tests use, creation date, last change date, recent commits.

*How it is reached* is a set of `app`, `cli`, `deploy`, `dev`, `test`, by a walk
from verified entry points of each kind: `src/cli/entry/run.ts`,
`src/webapp/server-main.ts`, `index.html`'s module script, `package.json`
scripts and exports, and files that deploy scripts, unit files, hooks or other
code name by path. An empty set is a lead, never proof of `dead`. The case to
get right is `deploy.sh`, which runs `build-deploy-page.ts` by path, which
bundles `deploy-page/poll.ts` by path.

Each test file has one record: its lines, and the product files it imports
directly. It counts as removable only under the rule above. A test with no
product import (for example `test/deploy/nginx-deploy-page.test.ts`) is listed
as unassigned and never counted as a saving.

The file list comes from `git ls-tree` at the recorded commit, not from the
scanner. Every tracked file under `beebox/` is either in a slice or in a named
exclusion with a reason and a count.

`check` fails when: a surveyed file has zero or two slices; a file has zero or
two rows; a row names an unknown feature; a surface has no feature; a non-keep verdict or cut has no evidence; a quote is not at the cited line (three lines
of drift allowed); a recorded search gives a different set of files when run
again; a `merge` target does not exist or is itself merged or deleted; a cut overlaps another cut or lies in a
module whose own verdict is not `keep`; a `delete` has a production importer
that is not itself deleted and is not explained in `callers`.

All facts, quotes and searches are read at one recorded commit, so the ledger
is a dated snapshot and later code changes do not break the check. `check` is a
command, not a pre-commit gate.

**Depends on.** The scanner run above. `git grep <commit>` and
`git cat-file --batch` for reading at a commit. The scanner reads the working
tree, so `facts` refuses to run when a surveyed path differs from the commit.

**First chunk.** Schema, slices, facts, coverage check, with tests for test
ownership, reachability, quote drift and coverage.

### Track 2: Feature catalog

**What.** `features.json`, written before the fan-out from the extracted
surfaces, `docs/box/what-you-could-do.md` and `docs/guides.md`.

**Why.** Without shared feature ids, twenty workers invent twenty vocabularies.

**Direction.** Each feature has an id, name, kind (`person`, `agent`,
`developer`, `platform`), one sentence, and its surfaces. A worker may return a
proposed feature in its report; the driver adds or maps it. Workers do not edit
the catalog.

**Usage evidence**, per surface, two columns:

- `repo`: reference counts from templates, box guidance, schedules, tests,
  docs, open issues, and other code, and the last meaningful change. Generated.
- `box`: counts from the box usage pass (track 6), or `unknown`.

A reference in the repository shows that something is supported, not that
anyone uses it. The page labels the columns that way.

### Track 3: Pilot

One backend slice (`connectors`) and one frontend slice (`fe-surfaces-a`).
Before its slice, each pilot worker labels the same twelve files independently:
among them `deploy-page/poll.ts`, `webapp/trpc/routers/card.ts` (reads, themes,
composition and trash in one router), the CLI's legacy handoff in
`cli/entry/run.ts`, and a file an earlier sweep kept separate on purpose. The
driver compares the two sets, settles each disagreement in the brief, and
starts no other worker until verdicts and features agree on what matters.

### Track 4: Fan-out

One mid-tier worker per remaining slice. Each gets the brief, a packet of facts
for its slice, the feature catalog, and its own scratch directory. A worker
writes one file, `slices/<id>.jsonl`, and commits nothing. It reads the
body of every file; code that is reachable but bloated is invisible from exports
and callers. It writes rows as it goes. The driver runs `check` and commits each slice.

| Slice | Paths under `beebox/` | Lines |
|---|---|---|
| `connectors` | `src/connectors`, `src/google`, `src/connectors.ts` and kin | 13,000 |
| `core-chat` | `src/core/chat`, `chat-search`, `quick-capture` | 16,000 |
| `core-flat` | files directly in `src/core/` | 13,800 |
| `core-a` … `core-e` | the other `src/core/` directories, grouped by subject | 13,000–16,000 each |
| `cli` | `src/cli/commands` | 19,800 |
| `cli-lib-hub` | rest of `src/cli`, `src/hub`, `src/lib` | 18,000 |
| `shared-schemas` | `src/shared`, `src/schemas`, `src/cards`, files in `src/` | 20,000 |
| `services-plugins` | `src/services`, `src/plugins`, `src/publish` | 18,200 |
| `webapp-routes` | `src/webapp/routes` and flat files | 15,500 |
| `webapp-trpc` | `src/webapp/trpc` and the rest | 12,600 |
| `fe-chat-a`, `fe-chat-b` | `components/chat`, split at `everywhere/` and `workspace/` | 11,000 each |
| `fe-lib` | `frontend/src/lib` | 18,400 |
| `fe-surfaces-a`, `fe-surfaces-b` | the other `components/` | 15,000 each |
| `fe-rest` | pages, hooks, machines, themes, input, renderers | 24,000, split if the packet is too large |
| `dev-tools` | `src/dev` | 17,000 |
| `scripts-deploy` | `src/scripts`, `src/field-test`, `deploy`, `docker`, `pub-worker`, `plugins`, `bin`, `tools`, `templates` | 19,000 |
| `test-support` | test helpers, tours, fixtures code, user stories | 8,700 |

The committed `slices.json` is the authority; this table is the shape.
Prose docs, images, sounds and generated files are out of the count and are
listed as excluded by extension, so nothing disappears silently.

### Track 5: Verification and cross-slice pass

- **Spot check.** For each slice, a script draws `keep` rows at random with a
  recorded seed. A separate agent checks `does`, `features`, callers, and
  whether the row missed something removable. Results go in
  `spot-checks.jsonl`. Six rows per slice cannot certify one slice, so the
  error rate is reported pooled, with the sample size; a slice with two wrong
  rows is read again.
- **Every `delete`**, whole file or cut, and every `merge` of 150 lines or more
  goes to an agent told to refute it. Only survivors enter the savings totals.
  A refuted verdict becomes `keep` or `ask`, with the reason.
- **Overlap.** Candidates come from two sources: rows grouped by feature and
  purpose, and a local search for repeated token sequences across files
  (identifiers and literals normalized), which finds copies inside files with
  unrelated purposes. The driver reads the code behind each cluster. Savings are
  counted per cluster, not per pair. An overlap row names the
  modules, the job, what differs, which one survives, and the estimated saving.
  A pair recorded as intentionally separate by an earlier sweep is not
  reported again.

### Track 6: Box usage pass

Approved by the boxholder in this workstream on 2026-12-23, for anything on the
production server, two named local boxes, and their logs (paraphrased: the
wording names private hosts).

Read-only, with the owner's access, following `docs/box-work.md` and
`docs/server/operations.md`: nothing is written in a box or on the server and
nothing restarts. Counting scripts print aggregates only. The public ledger
gets counts at feature level ("card type present in 2 of N boxes", "no hits in
the retained window of D days"). No box names, paths, titles, people or
content. Details go to `private-issues/`, and no public file links there.

### Track 7: Options and missing logging

`options.json` lists each family of options (voice and speech providers, voices,
models, themes, chat modes, settings): each value, the lines that serve only it,
what production is set to, last observed use, and whether it looks settled. The
boxholder decides what goes.

`logging-gaps.json` lists each usage question the evidence could not answer,
the event that would answer it, where it would be emitted, its cost, and how
long to keep it. This workstream adds no logging.

### Track 9: Dev tools

Done 2026-12-23. `dev/code-ledger/dev-tools.jsonl` covers `bin/`,
`workstreams-app/`, `schedules/`, `browse/`, `tap-check/`, `personal-vibe-check/`,
`dev/`, the hooks and the small packages beside them. One row per tool (a command,
hook, job, lint rule or page) with its files, lines, callers, 60-day use by agents,
verdict and evidence; every file is in one row. `saves` figures are estimates. It
has no checker: the driver tested the deletion claims by hand.

The boxholder chose the removals the same day. Removed: the unused code, the
document comments with their Speak button, and the old-name commit check. Kept by
their choice: `pnpm run doctor`, the Related issues panel, priority editing, React
exhibits (agents should use them more), the smoke review, the test graph cache and
careful tier, the project size report, and the talk and design pages in `dev/`.
Left out of the batch because they need more than deletion: the duplicated deploy
block in the git hooks, the lint preset's import mode and `vibe-check` full check,
the old exhibit manifest format, Codex support in schedules, `bin/land --list`,
merging the two weekly lint schedules, and `bin/dev-apps-typecheck` (React exhibits
stay). The rows are a snapshot from before the removal.

### Track 8: Viewer

`dev/code-ledger/index.html` reads the files above. It leads with the decisions
and their prices, then duplicates, options and missing logging, then every file,
sortable by lines, verdict and usage and filterable by slice, feature, verdict
and category. Evidence stays in the slice files. No framework. Listed in `dev/tools.json`.

### Track 9: The rest of the monorepo (planned here, not run)

| Area | Lines | Slices | What differs |
|---|---|---|---|
| `bin`, `schedules` | 27,000 | 2 | Callers are hooks, skills, agent files and shell shims, so the import graph misses most of them. Facts must also search `.claude/`, `.husky/` and `schedules/`. |
| `workstreams-app` | 20,000 | 1–2 | The scanner already covers it. Its features are developer features. |
| `ios-app` | 36,000 | 2–3 | Swift: no import edges inside a target. Needs symbol references from an index store or a text search, and Xcode target membership. Web counterparts go in the overlap pass. |
| `mac-app` | 8,000 | 1 | A spike. The first question is whether the whole app stays. |
| `dapple` | 75,000 | 4–5 | A pinned copy. Rows describe it, but a cut is a proposal for the upstream repository. First find which exports beebox uses. |
| `dev/` pages and data tools | measure | 1 | Mostly one-off pages. The question for each is whether it is still opened. |
| `beebox-clerk`, `personal-vibe-check`, `tap-check`, `browse`, `site`, `security` | ~12,000 | 1 | Small packages, each with its own entry points. |

About 13 to 15 survey workers and 3 verifiers. Sizes are from the 2026-12-22
briefing; `facts` re-measures them when the areas are added to `slices.json`.

## Could this be simpler?

Simplest version: a spreadsheet of directories with a sentence and a guess. It
fails on two cases. A feature spread over eight directories gets no price, and
an unsupported "dead" claim looks the same as a proven one. The separation of
facts from judgment and the evidence check exist for those two cases only.
Dropped as over-building: confidence scores, a history of ledger versions, a
pre-commit gate, a database, and editing verdicts in the page.

## Subplans

None. The worker brief is `dev/code-ledger/BRIEF.md`.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| A file is in no slice or no row | yes | `check` fails | clear |
| Code called by name or path is marked dead | no | `callers`, recorded search, refutation pass | silent if all three miss it |
| Code called only from box code, the iOS app or the clerk is marked dead | no | the brief names these three; searches cover the whole repository | silent if missed |
| A worker invents a quote or search result | yes | `check` re-reads both | clear |
| A worker describes a file from its name | no | spot check | visible as an error rate |
| Merge savings are overstated | no | shown as estimates, apart from counts | clear |
| A test is counted as a saving but protects retained code | yes | removable only when every product import goes; the rest is listed as retained or unassigned | clear |

> **Critical gap:** dynamic callers. A box's own `src/` can import public
> `beebox/{cards,schema,view-widgets}` specifiers, and this survey cannot see
> those boxes. Accepted: public exports are never marked `delete`, only `ask`.

## Agent-flow / user-flow edge cases

The boxholder's walk: open the dev page; sort features by exclusive lines; open
one; see its modules, usage columns and question; say in chat what goes. A
removal workstream then takes the rows, re-runs their searches at its own
commit, and deletes. The way out: when removals land, the ledger is stale by
design. It shows its commit and date, and is regenerated or deleted.

- Wrong field: ADDRESSED. `relevance`, `settled` and `hedge` require `ask`; the
  schema enforces it.
- Stale ref: ADDRESSED. All evidence is read at the recorded commit.
- Two agents, one file: ADDRESSED. One worker owns one slice file; the driver commits.
- Hand-edit drift: ADDRESSED by `check`.
- Fabricated value: ADDRESSED by re-read quotes and searches, and `unsure`.
- Validation error UX: ADDRESSED. Errors name file, row line and rule.
- Partial state: ADDRESSED. `check --slice <id>` checks one slice; the full
  check requires all.
- Stored state that never clears: none stored.

## NOT in scope

- Deleting, merging or refactoring product code.
- Marking a feature irrelevant. Only the boxholder does.
- Prose documentation. It is large, but the request is about code.
- Dependencies. `small-dependency-sweep.md` covered them.
- Fixing bugs found while reading. They go to the issue queue.

## Open design questions

None.

## Knowledge audits

No new concept for box agents.

## What will hold this after it ships

Tests cover the pure functions: coverage, test ownership, reachability, quote
matching, removable lines. The data is a snapshot, and nothing keeps it current.

## Implementation order

1. Tooling, slices, tests (track 1).
2. Feature catalog and brief (track 2).
3. Pilot, then fixes (track 3).
4. Fan-out, committed per slice (track 4).
5. Box usage (track 6), alongside the fan-out.
6. Verification and overlap (track 5), options and logging gaps (track 7).
7. Summary and viewer (track 8).

## Rollout shape

Done when `check` passes over all slices, every deletion has survived or
failed refutation, the error rate is recorded, and the page renders. No data
migration. No merge without the boxholder's request.
