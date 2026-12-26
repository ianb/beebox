---
title: "Web data sources: a source card, a run contract, and a record store"
status: partial
workstream: web-data-sources
issues:
  - ../../../issues/closed/features/2026-12-10-web-page-data-sources.md
---
# Web data sources: a source card, a run contract, and a record store

A box agent sets up a source once against a website. After that the source
runs on the box's scheduler with no agent, keeps its records and their
history in a directory outside git, and other parts of the box read them:
views, triggers, and the agent through `bbx source`. This plan builds the
source card, the run contract, the store, one built-in recipe (feeds), the
guidance a box agent needs to build the rest, and removes the `browser-task`
card. The examples, the layer walk and the boxholder's decisions are in
[web-data-sources-design.md](web-data-sources-design.md); this plan uses its
example numbers.

**Issues addressed:**
`issues/closed/features/2026-12-10-web-page-data-sources.md` (the anchor).
Related, not resolved here:
`issues/features/2026-10-15-look-here-source-list-structured-feeds.md` (its
"doc of approaches" is written by Track G; its "helper" is this plan's
store), `issues/code-quality/2026-12-10-one-canonical-url-function.md` (a
recipe needs it for identity by URL; not built here),
`issues/exploration/2026-10-29-shared-browser-site-probe.md` (bounds Track F),
`issues/features/2026-09-21-browser-task-remaining-design-gaps.md` (moot once
Track H removes the card).

## Design

### Situations

- When Priya finds a blog she likes, she wants to say "follow this" and
  later see its new posts in one list in the box, so she can read them when
  she has time and not carry another inbox.
- When Marisol is looking for work, she wants to hear the day a design role
  posts at one of twenty companies, so she can apply in the first days and
  stop checking twenty pages.
- When a permission slip is due Friday and it is three clicks deep in the
  school portal, Tomas wants it to show up as a todo with a date, so he can
  sign it Wednesday night.
- When Juni's library books are due Saturday, Priya wants to hear on
  Thursday, so the books go in the bag for the Friday visit.
- When the school portal has logged the box out, Priya wants to be told once
  that she needs to log in again, so she is not left thinking there was
  nothing new.
- When Priya has a parcel on the way, she wants to hear "out for delivery"
  and nothing else, so the tracker does not become noise. (The person does
  not want most of what this source produces.)
- When Tomas has stopped looking for a cargo bike, he does not want the
  listings source to keep running or to keep telling him it is broken. (The
  person does not want this at all any more.)

### Right place, right time

| Situation | Act, show, or quiet | Surface and card | Attention |
|---|---|---|---|
| New blog posts | Show | A reading-list view over feed sources | Waits to be found |
| New design role | Act: notify | Notification that opens the open-roles view | Interrupts, quietly |
| Permission slip | Act: an agent turns it into a todo | The todo list | Waits to be found; the todo's date carries it |
| Books due | Act: notify two days before | Notification; the library view | Interrupts once per due date |
| Logged out | Act: notify once per login, not per source or per run | Notification that opens the source card, which links to the box browser; the source card and every view over it say "as of the 3rd; logged out since" | Interrupts once, then waits |
| Parcel | Act only on the events she named | Notification | Interrupts on those; background otherwise |
| No longer wanted | Quiet | The source card says "stopped"; its schedule is off | None |

A source that works shows nothing about itself. Its records appear where
the person already looks (a view, the todo list, the calendar). The source
card is where a person or an agent goes to see the gears: what it reads,
when it last ran, what it returned, what went wrong.

### Spirit

- **Serves:** *You should be able to see the gears.* Every record has a
  source, a first-seen time and a change history, and every run has a
  recorded result. "Why did the box tell me this?" traces to a record and
  the run that brought it.
- **Risks:** *People aren't broken versions of their better selves.* A
  source that reports each failure, each stale reading and each expired
  login becomes a system that nags. The guard: one notice per episode, not
  per run; a failure the person cannot act on goes to an agent first; a
  finished or stopped source says nothing.
- **Risks:** *It should feel like a place.* Twenty sources each with a
  schedule and a trigger is machinery on show. The guard: the person meets
  records in views they already have; source cards sit in `_config/`.

### Trust

- **Creating a source** starts at *confirmation*: the agent says what it
  will read, how often, and what will notify, and the person agrees. A
  source that needs a login starts with the person logging in, in the box
  browser.
- **Running a source** is *automatic*: reading a site on a schedule was
  approved when the source was created.
- **Notifying from a trigger** is *automatic* for the conditions the person
  named at setup. A new trigger on an existing source is a *confirmation*.
- **Repairing a recipe** after the site changed is *automatic* only when
  the repaired recipe returns records the store already holds (Track E).
  Otherwise the agent reports and waits.
- **Writing to a site** is not something a source does, by convention
  (boxholder, 2026-12-10). The agent does it by hand in the browser, at the
  rung the existing browser skill sets.
- **Promoting a record to a card** (a todo, a calendar entry) is
  *automatic* when a programmatic trigger does it for a rule the person
  agreed to, and it leaves a commit that can be reverted.

### When it goes wrong or does nothing

- **Nothing new:** nothing is shown. The source card's last-run time moves.
- **Logged out:** one notice per login ("The school portal logged the box
  out. Log in again to keep getting announcements."). Views keep the last
  good records and say how old they are.
- **The site changed:** the box wakes an agent to repair the recipe. If it
  cannot, the person gets one notice that names the source and what it last
  returned. Views keep the last good records with their age.
- **Blocked:** one notice. There is no fix in this plan; the source stays
  failing until the person stops it.
- **Part of a run failed:** records the run did see are updated; records it
  did not see are left as they were, never marked gone. The source card
  says which part failed.
- **A trigger cannot tell** (its data is older than it allows): it says so
  once ("Library due dates were last read 4 days ago"), instead of staying
  silent or firing on old data as if fresh.
- **A wrong record:** the person says so in chat; the agent reads the
  record's history and the run that produced it with `bbx source`, and
  fixes the recipe. Marks ("dismissed") hide a record from views without
  deleting it.

### Walkthrough

Marisol tells the box agent in chat: "Tell me when any of these companies
posts a design job", with five company names. The agent reads the sources
doc, finds each company's postings URL, and writes one recipe that fetches
each URL and maps the result to a posting record. It runs `bbx source test`
against a saved response, then `bbx source run jobs`, which stores 240
current postings as the baseline and emits no events. It tells Marisol what
it set up: "I'll check these five each morning at 7 and notify you of new
roles with 'design' in the title. 12 are open now; here is the list." She
agrees. The next morning the scheduled run finds two new postings; the
trigger matches one, and she gets a notification that opens the open-roles
view. A week later one company's URL returns 404. The run still updates the
other four, the source card shows "4 of 5 companies read; one gone since
the 17th", and an agent is woken to look for that company's new address.
When Marisol takes a job she says "stop the job search"; the agent sets the
source to stopped, its schedule turns off, and the card and its history
stay.

## Smallest fix and budget

**Smallest fix:** a box doc that tells the agent to write each source as a
trick on a scheduled script, print a typed result, and keep its own history
file. No engine code. It follows the 2026-10-15 decision to the letter. It
fails the boxholder's 2026-12-10 decision ("I assumed a store... a
canonical idea of where data goes"), and it leaves each box to write the
rule for records that go missing after a partial run, which is the largest
silent failure the design found (design doc, strain 3).

**Chosen design:** eight tracks.

| Track | What | Source and tests | Authored docs |
|---|---|---|---|
| A | Run result and store core (pure) | 950 | 0 |
| B | `source` card, layout, validation | 400 | 80 |
| C | Runner, `bbx source`, `beebox/sources` | 1,200 | 0 |
| D | Built-in feed recipe | 400 | 0 |
| E | Status responses, health, repair | 750 | 40 |
| F | Browser route (after a measurement) | 350 | 30 |
| G | Guidance, audits, build eval | 250 | 550 |
| H | Remove `browser-task` | 250 added, about 3,500 deleted | 150 |

Totals: about 4,550 added and 3,500 deleted in source and tests; about 850
lines of authored docs; generated output (box docs, doc graph) not counted.

**BIG CHANGE.** The size comes from three things: the deletion of
`browser-task` (2,655 lines in the 20 files counted below, plus its tests,
and its dashboard pieces); a store whose
decision core is written as pure functions with a test per absence case;
and a CLI with eight subcommands. The boxholder approved the scope in
conversation (a store, cards, triggers, removing `browser-task`) and, on
2026-12-10, this size ("looks good, size is reasonable, go for it"). The
open design questions below were presented with their leans in the same
message and are built at the leans.

**First milestone (from the plan review):** before the tracks widen, one
path runs end to end through the real scheduler: a source card, a
box-written jobs recipe against a local fixture server, the store, and a
separately scheduled watch. The test drives three polls (baseline, a new
matching posting, no change) and observes zero, one and zero notices; then
it makes the watch's action fail once and observes that the next watch run
delivers the missed change. Everything else in the tracks is built after
this passes.

Spread of the changed signatures: no existing type changes shape. New call
sites into existing code: `createScheduledScriptTemplate` (1 new caller),
`notifyBoxholder` (1), the trick launcher in `src/cli/commands/trick.ts` (1,
after it is exported), `listAttachments` in `src/core/views/cards.ts` (1
pruned directory), the layout spec (1 entry), the schema registry (1 added, 1 removed), the migrations list (1).

## Stated preferences this plan trades against

Boxholder decisions, 2026-12-10 (full text in the design doc's "Decisions
and open questions"):

- "Not one monolithic mechanism": three layers that combine. The tracks
  keep acquisition (recipes), the source (card and store) and consumers
  (views, scheduled scripts, `bbx source`) in separate modules with one
  typed value crossing each boundary.
- "I assumed a store... one JSON-L or individual JSON files or a directory
  that includes images." Track A ships JSONL plus a files directory. A
  file-per-record layout is deferred (NOT in scope) until a source needs it.
- "A source should not write to a site, but that's not necessarily
  something we have to do a hard enforcement on." Guidance only (Track G).
- "There should be a no op that does not cause a model run... change
  detection or something before that." Track C gives a recipe the stored
  fingerprints so it can skip unchanged items before any model call.
- "A broken source would typically wake an agent... some don't need an
  agent. Maybe they just send a notification that I need to re-log in."
  Track E.
- "We can be conservative on the shared browser thing." Track F is last,
  starts with a measurement, serializes browser runs, and sets a cadence
  floor.
- "Browser task... we should plan to remove as part of this." Track H.
- "Withhold several at each level." Tracks build against the worked
  examples (1, 2, 4, 6, 11, 12, 16). The withheld examples are used only by
  Track G's audits and eval, after the worked ones run.
- 2026-10-15: "No change-detection service. A box writes its own scripts."
  Recipes stay box-written tricks. Beebox ships no page watcher.

Engineering principles ([engineering-principles.md](../engineering-principles.md)):

- **5, failure paths in signatures.** The run result is a discriminated
  union because every consumer branches on why a run failed.
- **8, one way to do each thing.** Trades against a simpler card. A source
  is scheduled by a `scheduled-script` card, not by timing fields of its
  own, so there is one scheduler, one budget rule and one overdue rule. The
  cost is two cards per source. `bbx source create` writes both.
- **10, testability is architectural.** The store's decisions (`applyRun`)
  are a pure function of (state, result, declaration, now). The IO shell is
  thin.
- **4, resilient and never silent.** A partial run keeps unseen records and
  says which part failed; a trigger on old data says "cannot tell".
- **6, right-sized defensiveness** and the memory "stop over-engineering
  rare failures": a crash between writing records and appending events is
  accepted and documented (Failure modes), not made transactional.

Most recent shipped precedent for "a card type plus an engine mechanism
the box agent composes": activity triggers ([triggers.md](../box/triggers.md))
and the `scheduled-script` instructions
(`src/schemas/scheduled-script/instructions.ts`).

## What already exists

Each item: reuse or rebuild.

- **Scheduling, budgets, overdue, memory between runs: reuse.**
  `src/schemas/scheduled-script/schema.tsx:58` `    runs: z.string().optional(),`;
  `:55` `    "lock-group": z.string().optional(),`; `:49`
  `    until: DatetimeField.optional(),`. The scheduler pass is every 60
  seconds: `docs/scheduler.md:21` "The daemon runs `bbx tick` every 60
  seconds for each configured box." A second script in a lock group is
  skipped for that tick: `src/cli/tick-helpers.ts:191`
  ``    if (conflict) return say(`lock-group "${parsed.lockGroup}" held by ${conflict[0]}`);``.
- **"Nothing to do" and "inconclusive" exits: reuse.**
  `src/core/procedure/shell.ts:12` `export const CHECK_SKIP_CODE = 75;`.
  `src/schemas/scheduled-script/instructions.ts:68` says a command "exits
  75 after writing its reason to `$BBX_DEFER_FILE`" and "Exit 75 without
  the file is a failure."
- **Schedule memory: reuse the carry for a watch's position, not the
  since-time.** `BBX_SINCE_TIME` is the previous run's time whatever its
  outcome: `src/core/schedule/memory.ts:75`
  `    [MEMORY_ENV.sinceTime]: state.lastRun ?? "",` and
  `src/core/schedule/state.ts:246` `  state.lastRun = now.toISOString();`
  runs for every result. A watch that failed to notify would skip the
  change on its next run. (The "stays, so the same items are seen again"
  sentence at `instructions.ts:68` is about `BBX_SINCE_COMMIT`.) The carry
  is written only by the script: `memory.ts:76`
  `    [MEMORY_ENV.carryIn]: state.carry ?? "",`. A watch stores the last
  change sequence it handled there, after its action succeeds.
- **Creating a schedule card from a command: reuse.**
  `src/cli/commands/remind/reminder.ts:150`
  `  const content = createScheduledScriptTemplate({`.
- **Schedule health does not notify: so Track E adds its own notice.**
  `src/core/schedule/scheduler/health-alert.ts:7` says of the health entry
  "It never notifies on its own".
- **Notification with a collapse tag: reuse.**
  `src/core/notify-boxholder.ts:241`
  `export async function notifyBoxholder(boxRoot: string, request: NotifyRequest): Promise<NotifyResult> {`;
  `src/cli/commands/notify/command.ts:263` `--tag <tag>` "Collapse key: a
  later notification with the same tag replaces this one".
- **Starting an agent with no person: reuse `bbx procedure run`.**
  `src/cli/commands/procedure.ts:87`
  `  .option("--directive <text>", "Directive string passed to procedure agents")`.
  Procedure templates ship in `templates/procedures/` (six today).
- **Tricks as box-written programs with dependencies and secrets: reuse
  for recipes.** `src/cli/commands/trick.ts:69`
  `  const env = await buildScriptEnv(opts.boxRoot, {`. The launcher
  `runTrick` (`trick.ts:68`) is not exported; Track C exports it.
- **Package exports for box code: add one.** `package.json:7`
  `    "./cards": {` and `:19` `    "./triggers": {`; bundles are built in
  `src/scripts/build-cli/build/bundle.ts`.
- **Attach folders and gitignored content inside them: reuse.**
  `docs/cards/format.md:119` "**`Name.attach/`** — a sibling directory
  holding files that belong to `Name.type.card`."
  `src/core/box/structure/core.ts:266` `**/*.attach/project/dist/` is an
  existing ignored path inside an attach folder. A change to the root
  `.gitignore` does NOT reach existing boxes by itself:
  `src/core/box/structure/core.ts:237-238` "A rendering change reaches
  existing boxes only through a new dated migration". And `bbx trash`
  moves a card's whole attach folder under the trash directory
  (`src/core/commands/trash/command.ts:158`
  `    if (hasAttachments) await fs.rename(sourceAttachDir, finalAttachDest);`),
  where a root pattern on `_config/sources/` no longer matches. So the
  store carries its own ignore file (Track A).
- **Implicit attachment listing walks the whole attach folder: must
  change.** A view that matches a card gets every file under its attach
  folder stat-ed and listed (`src/core/views/cards.ts:105`
  `      const attachments = await listAttachments(boxRoot, relPath);`;
  the walk is `cards.ts:215-231`). A store with thousands of files would
  cost every view that lists source cards. Track B prunes the store
  directory from that walk.
- **Views can read the store with no new API: reuse.** Dependency globs are
  a filesystem glob, not a git listing: `src/core/views/cards.ts:84`
  `    const matches = await glob(pattern, { cwd: boxRoot, nodir: true, ignore: ignorePatterns });`.
  `src/core/views/types.ts:51`
  `  readFile: (path: string, opts?: { start?: number; end?: number }) => Promise<string>;`.
  The file route refuses only a file whose own name starts with a dot
  (`src/webapp/routes/api/register/files.ts:138`), so the store directory
  and its files have no leading dot.
- **Backups take gitignored files in the box tree: reuse.**
  `src/core/box-backup/run/backup.ts:46`
  `    const sources = [config.boxRoot, secret.target];`; the exclude list
  (`inventory.ts:74`) names `node_modules`, `_tmp` and parts of `.beebox/`,
  nothing under `_config/`.
- **JSONL reading: reuse.** `src/lib/jsonl-lines.ts:21`
  `export async function* jsonlLines(input: AsyncIterable<Buffer | string>): AsyncGenerator<string> {`.
- **Health rows on the dashboard: reuse the row type.**
  `src/shared/health-check.ts` `HealthCheck`; the schedules row is
  `src/webapp/trpc/routers/health/checks/schedules.ts`.
- **Connector episodes (one notice per unhealthy stretch): model, not
  reuse.** `src/connector-activity/verdict.ts`. Its record is per connector
  and per day; a source's is per run. Track E copies the episode idea
  (since, notifiedAt) into the source state.
- **XML and ICS parsing: reuse `jsdom`.** `package.json:191`
  `    "jsdom": "^26.1.0",`. No RSS or Atom package is installed (searched
  `package.json` for `rss|feed|xml|atom|sax|cheerio`; only `ical.js`,
  `jsdom`, `@types/jsdom`). Probed 2026-12-10 with a script in `beebox/`:
  `new JSDOM(text, { contentType: "text/xml" })` gave root `feed` with one
  `entry` (id, title, `link@href`, and a namespaced `yt:videoId` all
  readable through `getElementsByTagName`), root `rss` with one `item`,
  root `html` with no items for an HTML page, and threw `SyntaxError` on
  malformed XML.
- **The card-submission route: keep.** It dispatches on the loaded
  schema's `submissions` hook, and the schema map includes box-local
  schemas: `src/core/cards/accept-submission.ts:108`
  `    const schemas = await createCardSchemaMap(boxRoot);`. `browser-task`
  is the only built-in user; a box's own schema may use it.
- **Box docs are picked up by directory listing: reuse.**
  `src/core/docs-gen/package-docs/core.ts:87`
  `  const files = readdirSync(dir).filter((f) => f.endsWith(".md") && f !== WHATS_NEW_FILE).toSorted();`
  with a required `read-when:` header (`core.ts:78`).
- **Notification targets: reuse `card:<path>`.** The target union has no
  browser variant (`src/core/notification/target.ts:17-26`); a login
  notice opens the source card, which links to the box browser.
- **Retiring a card type: reuse the precedent.**
  `src/cards/retired-types.ts:8` gives the hint for `memo`;
  `src/core/migrations.ts:154`
  `  { name: "retire-memo-2026-10", script: "src/scripts/migrate/retire-memo/run.ts" },`.
- **The shared browser: reuse, with limits.** One fixed session
  (`src/core/browser/paths.ts:29` `export const BOX_BROWSER_SESSION = "box";`),
  profile and state overrides refused (`src/core/browser/exec-args.ts`,
  `REFUSED_FLAGS`), the exec route takes the agent bearer
  (`src/webapp/routes/browser/exec-route.ts:52`), which a scheduled command
  has (`src/core/script-env/core.ts:167`
  `    out.BBX_AGENT_TOKEN = getOrCreateAgentToken(boxRoot);`). No signal
  says a person has the browser open (searched `src/core/browser` and
  `src/webapp/routes/browser` for `presence|viewer|clients.size|sockets.size|watching|attached`;
  none exposed). UNVERIFIED: that a scheduled command can drive
  `bbx browser` end to end, and that the browser is installed on the
  production server (`docs/plans/shared-browser.md:9` says the install
  helper "has not run on the production server"). Track F starts by
  settling both.
- **`bbx changes`: not reusable for sources.** It reads git only
  (`src/cli/commands/changes.ts:112` calls `getRangeChangedPaths`). Source
  records are not in git, so `bbx source changes` is new. `bbx judge
  --per-line` reads plain stdin (`src/cli/commands/judge/command.ts:240`)
  and composes with it unchanged.

## Prior art (external)

- **GBFS, JSON Feed, ActivityStreams, Singer/Airbyte record protocols**
  (evaluated only). Airbyte and Singer define a source as a process that
  emits typed `RECORD` and `STATE` messages on stdout
  (https://docs.airbyte.com/understanding-airbyte/airbyte-protocol). The
  run result here is the same idea in one message instead of a stream,
  because runs are small. Their "full refresh" versus "incremental" sync
  modes are this plan's `returns: full-set | recent`. Not adopted as a
  dependency: both assume a warehouse destination and a connector catalog.
- **changedetection.io** (evaluated only; rejected by the boxholder
  2026-10-15, `research/web-search-fetch/README.md`).
- **jsdom XML parsing** (adopted as an existing dependency): `new
  JSDOM(text, { contentType: "text/xml" })` parses RSS and Atom. Known
  limit: jsdom is slow to load (hundreds of milliseconds); acceptable for a
  scheduled run. No ACKNOWLEDGEMENTS entry: no code or design is copied.
- **Conditional GET** (`ETag` / `If-None-Match`, RFC 9110 section 13):
  adopted as plain HTTP use in `ctx.fetch`; a 304 is `ok` with
  `unchanged: true`.
- No prior art was searched for "marks on records"; the decision does not
  depend on an outside premise.

## Ontology

New nouns unless marked *existing*.

- **Source**: a card, `_config/sources/<Name>.source.card`. Identified by
  its file name stem. It declares what to read and holds no records. It is
  NOT a schedule and NOT a recipe. Points at one recipe, one schema, zero
  or one session.
- **Recipe**: the code that performs one run. Either a built-in (`feed`)
  or a *trick* (existing: `beebox/docs/box/tricks.md`,
  `src/tricks/scripts/<name>/index.ts`) that calls `defineSource`.
  Identified by name. It is NOT a source: one recipe serves several sources
  with different `params`. It knows nothing about the store.
- **Params**: the source's arguments to its recipe (a URL, a tracking
  number, a list of targets). Validated by the recipe.
- **Target**: one of several things a single run reads (a company, a
  product page). Identified by a string the recipe chooses. Each record a
  multi-target recipe returns names its target.
- **Run**: one execution of a recipe for a source. Identified by its start
  time. Produces exactly one run result.
- **Run result**: the typed value a run returns. `ok` (records, coverage,
  warnings, optional cursor, optional `finished`) or one failure variant:
  `auth-required`, `blocked`, `changed`, `rate-limited`, `unreachable`,
  `gone`. It is NOT stored as records; it is appended to the run log.
- **Record**: one item of data. Identified by `id`, unique within its
  source, given by the site and never derived from model output. Has
  `data` (matches the schema), optional `target`, optional `at` (the
  site's own time for it), optional `fingerprint`. NOT a card.
- **Schema**: a named JSON Schema for a record's `data`. Built-in
  (`feed-item`) or a box file `_config/sources/schemas/<name>.schema.json`.
  Views select sources by schema name.
- **Returns**: what a run's record list means. `recent`: a window; a
  record missing from it means nothing. `full-set`: everything that exists
  now; a record missing from a covered part is gone.
- **Coverage**: which part of a full set a run read: `complete`, or per
  target `ok` or a failure variant. A record is marked gone only inside
  covered parts.
- **Store**: the directory `_config/sources/<Name>.attach/data/`. It
  holds its own `.gitignore` containing `*`, written before the first
  record, so it stays out of git wherever the attach folder moves. Holds `records.jsonl` (current and gone records),
  `changes.jsonl` (the change log), `runs.jsonl` (the run log),
  `state.json` (cursor, baseline flag, schema hash, episode), `files/`
  (fetched files by content hash).
- **Change**: one line of the change log: `added`, `changed` (with the
  fields before and after), `gone`, `returned`, or `status` (the source
  moved between `ok` and a failure variant). Identified by a sequence
  number (`seq`) within the source, starting at 1 and never reused. This
  is the stream consumers read, and a reader's position is a `seq`.
- **Watch position**: the last `seq` a watch handled. Stored in that
  watch's schedule carry (*existing*: `BBX_CARRY_IN`/`BBX_CARRY_OUT`),
  written only after the watch's command exits 0. Not a new store.
- **Baseline**: a run that stores records and emits no `added` changes.
  The first successful run of a store, and a run with `--rebaseline`
  (which moves the old store to `data/archive-<date>/` first). A schema
  edit is not a baseline; see Track A rule 11.
- **Status**: the source card's `status` field: `active`, `stopped` (the
  person or agent ended it), `finished` (the recipe said the thing is
  done), `gone` (the site said it no longer exists). Distinct from the
  latest run result, which lives in `state.json`.
- **Episode**: a continuous stretch of one failure variant. Has `since`
  and `notifiedAt`. One notice per episode.
- **Session**: a label on a source (`session: school-portal`) naming a
  login in the box browser that the source needs. Sources with the same
  label share one episode and one notice. It is NOT a credential and holds
  no cookies; the box browser's one profile (*existing*) does.
- **Account**: an optional string on a source naming whose login it
  expects. A login recipe returns the account it read; a mismatch is
  `auth-required` with reason `wrong-account`.
- **Mark**: the person's state on a record: `seen`, `dismissed` or
  `starred`. One line in `_config/sources/<Name>.attach/marks.jsonl`, in
  git. Identified by (record id, mark). NOT part of the record and never
  written by a run.
- **Trigger**: no new noun in code. It is a *scheduled script*
  (existing) whose command reads a source with `bbx source watch` or
  `bbx source records` and then notifies, judges, or writes a card.
  Activity triggers (*existing*, `beebox/docs/box/triggers.md`) are a
  different thing and keep the name `chat trigger`; docs for this work say
  "source watch" to avoid two meanings.

States that must be representable and are: a source that is logged out
with good old records (status `active`, latest result `auth-required`,
records present); a source that finished (status `finished`, schedule
disabled, store kept); a partial run (result `ok`, coverage per target).

## Tracks / scope

### Track A. Run result and store core

- **What:** the `RunResult` type with its zod validator, and the pure
  function that applies a result to a stored state and returns the new
  state and the changes. Then the file layer that reads and writes the
  store directory.
- **Why this needs to change:** nothing in the box turns "what a page
  said this time" into "what is new, what changed, what went away". The
  absence rule under partial runs is the decision most likely to be wrong
  silently, so it is written once and tested by table.
- **Direction:** new directory `src/core/sources/`.
  - `result.ts`:
    ```ts
    type RunFailure =
      | { kind: "auth-required"; reason: "logged-out" | "wrong-account" | "second-factor"; fixableBy: "person" | "credential" }
      | { kind: "blocked"; detail: string }
      | { kind: "changed"; detail: string }
      | { kind: "rate-limited"; retryAfter?: string }
      | { kind: "unreachable"; detail: string }
      | { kind: "gone"; detail: string };
    type RunOk = {
      kind: "ok";
      records: SourceRecord[];
      coverage: "complete" | { targets: Record<string, "ok" | RunFailure> };
      warnings: Warning[];            // { code, message }
      cursor?: string;                // at most 4 KB, passed to the next run
      account?: string;
      unchanged?: true;               // a 304 or equal fingerprint: nothing read
      finished?: { reason: string };
    };
    type RunResult = RunOk | RunFailure;
    type SourceRecord =
      | { id: string; data: unknown; target?: string; at?: string; fingerprint?: string; files?: FileRef[] }
      | { id: string; keep: true; target?: string };   // seen again, not re-read: use the stored data
    ```
  - `apply.ts`: `applyRun(state, result, decl, now) → { state, changes,
    runEntry }`, pure. `decl` is `{ returns, ends?, schemaHash, account? }`.
    Rules, in this order, each a test row:
    1. **Failure result.** No record changes. If there is no open episode
       of this kind, one `status` change is emitted and an episode opens
       (per source; an `auth-required` episode is also keyed by session).
    2. **`ok` with a declared `account`.** If `result.account` is missing,
       the result is replaced by `changed` ("recipe did not report the
       account"). If it differs, by `auth-required/wrong-account`. Then
       rule 1 applies. A failure result is never rewritten by this rule.
       It applies to an `unchanged` result too: an account-bound recipe
       confirms the account before it may answer `unchanged`.
    3. **`unchanged: true`.** Whole-source only: allowed when the store
       has a prior successful run whose coverage was `complete` (or the
       source is `recent`); otherwise replaced by `changed` ("unchanged
       with nothing verified"). It moves the source's last-ok time and
       nothing else: no record changes, and no record's own times move,
       because the run verified the site's answer and not each record. An
       open source episode closes with a `status` change `ok`.
    4. **First successful run** (no stored records and no prior success):
       baseline. Records stored; one `status` change `baseline`; no `added`.
    5. **A `keep` record** stands for the stored record of that id. A
       `keep` for an id the store does not hold is a `changed` failure (a
       recipe bug).
    6. **`recent`**: new ids are `added`; known ids with different data
       are `changed`; nothing is ever `gone`.
    7. **`full-set`, coverage `complete`**: as 6, and stored records absent
       from the result are `gone`.
    8. **`full-set`, coverage by target**: as 6 for the records returned.
       A target that fails, and a target that recovers, each emit a
       `status` change that names the target.
       A stored record leaves (`gone`, or `ended` under rule 9) only when
       its own target's outcome is `ok` and it is absent. Records of a
       failed target are untouched and keep their old last-seen time. A
       record with no target in a by-target result is a `changed` failure.
       Each target has its own last-ok time and its own episode in
       `state.json`. A target read successfully for the first time in a
       store that already has a baseline is a baseline for its own
       records (a `status` change `baseline` naming the target, no
       `added`), so adding a sixth company does not announce its forty
       open postings (added during implementation).
    9. **`ends`**: applies only inside covered parts. A stored record
       whose `data[ends]` is before `now` and that is absent leaves
       with an `ended` change in the log, not a `gone` one, so a past
       state can be replayed and a watch for disappearances (which
       filters on `gone`) stays quiet.
    10. A gone record that appears again is `returned`. An `ok` that
        follows a failure closes the episode with one `status` change
        `ok`; the same run's record changes follow it.
    11. **Schema edit.** Checked before every success path, `unchanged`
        and baseline included. `decl.schemaHash` differs from the stored
        hash: if every stored record, gone ones included, validates under
        the new schema, the hash is updated and the run proceeds. If any
        does not, the run stores nothing and fails as a runner error that
        names the count and the two ways out (`--rebaseline`, or restore
        the schema). After a rebaseline, `records --at` for a time before
        it answers from the archive directory or says the time is before
        the current store.
    12. A first successful read that follows failures on an empty store
        emits `status: ok`, then `status: baseline`, and no `added`.
    13. Sequence numbers never go back. `state.json` keeps the next
        `seq`; `--rebaseline` and pruning carry it forward, so a watch
        whose position is ahead of a new log is impossible.
    14. Derived warnings: record count fell by more than half inside
        covered parts; `partial` when any target failed.

    Three traces the tests must hold (from the plan review):
    - Targets A and B. Run 2: B returns 500. B's records stay, with B's
      last-ok time unchanged and a target episode open. Run 3: B answers
      with one record fewer; that record is `gone` on run 3.
    - `auth-required`, then `unchanged`, then `ok` with a new id: one
      episode opens; the `unchanged` run closes it with `status: ok`; the
      third run emits one `added` and no second `status`.
    - A full-set run that returns A as `keep` and B re-read: A stays, B is
      `changed`, nothing is `gone`.
  - `store.ts`: `loadStore(dir)`, `saveStore(dir, next, changes, runEntry)`.
    `records.jsonl` is written to a temporary name and renamed;
    `changes.jsonl` and `runs.jsonl` are appended after the rename.
    `saveStore` writes `data/.gitignore` (`*`) when the directory is
    created.
    `readRecords`, `readChanges({ since })`, `recordsAt(time)` (replays
    the change log backwards from current state), `prune(retention, now)`.
  - `marks.ts`: append and fold `marks.jsonl`.
- **Vocabulary lock-ins:** the six failure kinds and `ok`; `returns:
  recent | full-set`; change kinds `added | changed | gone | ended |
  returned | status`; file names `records.jsonl`, `changes.jsonl`, `runs.jsonl`,
  `state.json`, `marks.jsonl`, `files/`; marks `seen | dismissed |
  starred`.
- **Depends on:**
  - JSONL line splitting is available as a library function:
    `src/lib/jsonl-lines.ts:21` (quoted above), read by me.
  - Nothing else in the tree is named `sources`: `ls src/core | grep -i
    '^source'` and `ls src/cli/commands | grep -i source` both printed
    nothing (run 2026-12-10).
- **First implementation chunk:** `result.ts` with the zod schema and
  `apply.ts` with rules 1, 3, 4, 6, 7 and 10, plus
  `test/core/sources/apply.test.ts` holding one `t.check` per rule row and
  the second trace. No IO, no targets, no schema hash.

### Track B. The `source` card and its place in the box

- **What:** the card schema, the `_config/sources/` directory in the
  layout spec, keeping the store out of implicit attachment listing, and
  validation.
- **Why:** a source needs a declaration a person and an agent can read,
  and its data needs one canonical place.
- **Direction:**
  - `src/schemas/source/schema.ts`, registered in `src/schemas.ts`.
    Fields:
    ```yaml
    recipe: feed                 # built-in name or a trick name; required
    params: { url: "https://blog.example/feed.xml" }
    schema: feed-item            # optional when the recipe has a default
    returns: recent              # optional when the recipe has a default
    ends: start                  # optional: a date field of the record
    session: school-portal       # optional
    account: "Priya Marlowe"     # optional
    retention:                   # required; `records` has no default
      records: { age: 90d, count: 100 }   # age, count, both (whichever keeps fewer), or `all`
      changes: 90d               # optional (90d)
      runs: 30d                  # optional (30d)
    status: active               # active | stopped | finished | gone
    status-reason: "delivered"   # set with finished, stopped, gone
    body: what this source is for and who asked, in plain words
    ```
    `category: "authored"`, `searchable: false`.
  - Layout spec entry `{ boxDirsKey: "sources", path: "_config/sources",
    area: "config" }` beside the schedules entry
    (`src/lib/paths/box-layout-spec.ts:300-304`).
  - No root `.gitignore` change. The store's own `data/.gitignore`
    (Track A) keeps it out of git in place and after `bbx trash`.
  - `listAttachments` (`src/core/views/cards.ts:211`) skips the `data`
    directory of a `.source.card`'s attach folder, so matching a source
    card does not stat the store. A view reads the store by explicit path.
  - Card field `on-demand: true` for a source with no schedule (set by
    `--on-demand`); the "no schedule" warning skips it.
  - Validation (`bbx validate`): the recipe exists (built-in or a trick
    directory); `params` pass the recipe's params schema when the recipe
    is built-in; the named schema exists; warning when an `active` source
    has no enabled schedule whose `runs:` contains `bbx source run <name>`;
    warning when a schedule runs a source that does not exist or is not
    `active`.
  - `bbx source create <Name> --recipe <r> [--param k=v]... --every <dur> |
    --cron <expr> [--until <date>] [--on-demand] --retain-age <dur> |
    --retain-count <n> | --retain-all` writes the source card
    and the schedule card `source-<name>.scheduled-script.card` with
    `runs: bbx source run <Name>`, and commits both, the way `bbx remind`
    does. `--on-demand` writes no schedule (example 19, which this makes a
    worked example; see "Knowledge audits").
  - `bbx source stop <Name> [--reason <text>]` sets `status: stopped` and
    `enabled: false` on the schedule. The store stays.
- **Vocabulary lock-ins:** card type `source`; directory `_config/sources`;
  the field names above; schedule name prefix `source-`.
- **Depends on:**
  - A nested `.gitignore` is honored by git and by `git status` in the
    box (git behavior; the box already relies on a nested ignore for
    `_content/incoming`, per the first evidence pass). After `bbx trash`
    moves the attach folder, the nested file moves with it
    (`trash/command.ts:158`, quoted). UNVERIFIED until the Track A store
    test runs it: that `bbx trash` on a source leaves `marks.jsonl`
    tracked and `data/` untracked.
  - An attach folder may sit beside a card in `_config/`:
    `docs/cards/format.md:119` says "every card gets its own scope next to
    it". The attach lint has two rules, basename collisions and the
    literal name `attach` (`src/lib/attach-lint.ts:4-15`, read by me);
    neither rejects a file inside an attach folder, though its scan does
    recurse into one (`attach-lint.ts:129`).
  - UNVERIFIED: that the other tree walkers (the attach lint, card listing
    `src/core/list-cards.ts`, search `src/core/search/walk.ts`, the annex
    scan `src/core/annex/unlisted-binaries.ts`) stay cheap with a
    10,000-file store. Each is checked, and pruned like `listAttachments`
    if needed, before Track D lands.
  - A view glob reaches `_config/`: `src/shared/box-root-vocabulary.ts:19-23`
    lists the allowed areas. UNVERIFIED for the exact pattern
    `_config/sources/*.attach/data/records.jsonl`; Track C's view check
    settles it.
- **First implementation chunk:** the schema file, its registration, the
  layout entry and `test/schemas/source.test.ts` (valid card, each invalid
  field). No gitignore or CLI yet.

### Track C. Runner, `bbx source`, and the recipe library

- **What:** the command that runs a source end to end, the read commands
  consumers use, and the `beebox/sources` export a recipe imports.
- **Why:** the store core does nothing until a process fetches, validates
  and applies; and the agent, scheduled scripts and views need one
  documented way to read.
- **Direction:**
  - `beebox/sources` (new package export, `src/exports/sources.ts`):
    ```ts
    defineSource({
      schema: "posting",                    // default schema name
      returns: "full-set",
      params: z.object({ companies: z.array(Company) }),
      async run(ctx) { … return ctx.ok(records, { coverage }); },
    });
    ```
    `ctx` gives `params`, `cursor`, `fetch(url, opts)` (conditional
    request, a per-host delay, and classification of the common failures:
    timeout and 5xx to `unreachable`, 429 to `rate-limited` with
    `Retry-After`, 404/410 to `gone`, a redirect to a different host's
    login path is NOT guessed; the recipe decides `auth-required`),
    `known(id)` (the stored fingerprint for an id) and `keep(id)` (returns
    the `keep` record for it), so a recipe skips unchanged items before
    any model call and still reports them as seen, `saveFile(bytes, name)`,
    `ok(...)`, `fail(...)`, `warn(code, message)`. `defineSource` reads
    its inputs from `BBX_SOURCE_INPUT` (a JSON file) and writes the result
    to `BBX_SOURCE_RESULT` (a file). Run without those (`bbx trick
    <name>`), it prints the result and stores nothing.
  - `bbx source run <Name> [--rebaseline] [--fixture <case>]`: read the
    card; refuse unless `status: active`; if the source has a `session`
    whose `auth-required` episode is open in another source's state and
    the last attempt was under an hour ago, wait ("waiting for login"); launch the recipe
    (built-in in-process, a trick through the exported trick launcher
    with `--no-commit` semantics); validate the result with zod; validate
    each record's `data` against the JSON Schema (failures become
    `changed` with the first three validation messages); `applyRun`;
    `saveStore`; `prune`; act on status changes (Track E). Exit codes for
    the scheduler separate the schedule's health from the site's: 0 when
    the run completed and its result was recorded and handled, whether
    `ok` or a failure variant (a logged-out site is the source's state,
    shown by `bbx source status` and the sources health row, and is not a
    failing schedule); 75 with the `no-change` defer marker when an `ok`
    run added nothing to the change log; 1 only when the runner itself
    failed (the recipe crashed or printed an invalid result, the store
    could not be written, a notice could not be sent). A run skipped for
    "waiting for login" records a skipped run entry and exits 0. A `finished` result sets the card's `status` and
    disables the schedule in one commit.
  - Read commands, each with `--json`:
    - `bbx source list`: every source, status, latest result, age.
    - `bbx source status <Name>`: latest runs, open episode, coverage,
      counts.
    - `bbx source records <Name> [--id <id>] [--at <time>] [--include-gone]
      [--marks]`: records as JSONL with `asOf` and the latest result kind
      on the first line. `--max-age <dur>` exits 3 with an `Inconclusive:`
      line when the source, or any target in its params, was last read
      successfully longer ago than that, or never (the "cannot tell"
      outcome).
    - `bbx source changes <Name> [--after <seq>] [--kind <k>]...`: change
      lines after a sequence number. A plain read with no position
      handling.
    - `bbx source watch <Name> [--kind <k>]... [--or-skip] -- <command>`:
      the form a scheduled watch uses. It reads its position from
      `$BBX_CARRY_IN`, pipes the later change lines to the command's
      stdin, and writes the new position to `$BBX_CARRY_OUT` only when the
      command exits 0. With no stored position (the watch's first run) it
      sets the position to the end of the log and passes nothing, so a
      new watch does not replay history. If retention has pruned past the
      position, it starts at the oldest kept change and says so on stderr.
      Delivery is at least once: a command that succeeds and whose
      position is then not saved sees those lines again. Details the
      scheduler's carry handling forces (`memory.ts:169-181` takes any
      non-empty carry-out whatever the outcome): the position is one
      decimal integer, validated on read, and a malformed value is an
      error; `watch` alone writes it, and the command's environment does
      not contain `BBX_CARRY_OUT`; an empty log on the first run writes
      `0`; the command exits 0 for "examined, nothing matched" and
      non-zero only for unfinished work; a pruned gap is also written to
      the run summary (`$BBX_SUMMARY_FILE`), since a quiet tick drops
      stderr.
    - `bbx source mark <Name> <id> <seen|dismissed|starred> [--clear]`:
      appends to `marks.jsonl` and commits.
    - `bbx source test <Name>`: runs every fixture case in the recipe's
      `fixtures/` directory through the recipe with `ctx.fetch` answering
      from recorded files, and compares the result kind and record ids
      with `expect.json`. Stores nothing.
  - A view reads the store through its existing `readFile` prop, by way
    of one helper shipped in `beebox/cards`:
    `readSourceRecords(card, readFile) → { records, marks, asOf, latest }`.
    Views do not name `records.jsonl` themselves, so a later file-per-record
    layout changes the helper and no view.
- **Vocabulary lock-ins:** `defineSource`, the `ctx` method names, the
  command names and flags above, `BBX_SOURCE_INPUT`, `BBX_SOURCE_RESULT`.
- **Depends on:**
  - A trick child gets the box root and declared secrets:
    `src/cli/commands/trick.ts:69-79` (quoted above for line 69). The
    launcher is module-private (`trick.ts:68`
    `async function runTrick(opts: RunTrickOptions): Promise<number> {`);
    this track moves it to `src/core/tricks/launch.ts` and both commands
    import it. Callers of `runTrick`: one, `trick.ts:188` (`git grep -n
    runTrick -- src`, run 2026-12-10: the definition and that call).
  - Box code can import a package export at runtime: `beebox/cards` is
    bundled (`package.json:7-10`). UNVERIFIED: that a trick in a dev
    checkout's test box resolves `beebox/sources` without a rebuild step
    the test tier lacks. The first chunk avoids it.
  - Exit 75 needs the defer file: `instructions.ts:68` (quoted). Exit 3
    needs an `Inconclusive:` line on stderr
    (`src/core/schedule/engine-wait.ts:65`
    `  if (error.exitCode !== INCONCLUSIVE_EXIT_CODE) return null;`).
- **First implementation chunk:** `bbx source run` with a fake in-process
  recipe injected in the test, `bbx source changes --after`, and
  `bbx source watch` with the carry files given by the test. Tests drive
  three runs, a watch command that fails once, and check the watch sees
  the missed change on its next run and nothing twice after a success. No
  trick launch, no export, no fixtures.

### Track D. Built-in feed recipe

- **What:** `recipe: feed`: fetch one RSS or Atom URL, map items to the
  built-in `feed-item` schema (`title`, `link`, `published`, `summary`,
  `enclosure`), identity from `guid`/`id` or else the link.
- **Why:** the trivial case must be a card and no code (worked example 1).
- **Direction:** `src/core/sources/recipes/feed.ts` using `jsdom` in XML
  mode. `returns: recent`. Conditional GET through `ctx.fetch`; a 304 is
  `unchanged`. A response that is HTML, or XML with neither `rss` nor
  `feed` root, is `changed`. A feed with zero items is `ok` with zero
  records. Fixtures in `test/fixtures/sources/feed/`: RSS 2.0, Atom, an
  empty feed, an item that changed, HTML at the feed URL. The 410 case
  is a `ctx.fetch` test (the parser never sees a status code).
- **Vocabulary lock-ins:** recipe name `feed`; schema name `feed-item`
  and its five fields.
- **Depends on:** `jsdom` is a runtime dependency (`package.json:191`,
  quoted). Its XML mode parses RSS and Atom, reads namespaced elements by
  qualified name, gives root `html` for an HTML page and throws on
  malformed XML (probe output under "What already exists").
- **First implementation chunk:** the parser as a pure function
  `parseFeed(text) → Result<FeedItem[]>` with the five fixtures.

### Track E. Status responses, health, and repair

- **What:** what the box does when a source's latest result changes kind,
  and where a person sees a source's health.
- **Why:** schedule health alone does not tell the person (it "never
  notifies on its own"), and a failure with no response is the silent
  alert the design must not have.
- **Direction:**
  - Default response per failure kind, run by `bbx source run` when an
    episode opens and its notice has not been sent:
    | Kind | Response |
    |---|---|
    | `auth-required`, `fixableBy: person` | notify, tag `source-session:<session or name>`, target `card:<source card path>`; the card page links to the box browser |
    | `auth-required`, `fixableBy: credential` | the recipe already retried once; then as above |
    | `changed` | write a one-time schedule card that runs `bbx procedure run source-repair --directive <source card path>` |
    | `blocked`, `gone` | notify once, tag `source:<name>` |
    | `rate-limited`, `unreachable` | nothing when the episode opens; every later run of an open episode checks its age, and the first run past one day notifies once |

    A failed target has the same table, keyed by target, with the notice
    naming the target. Only an `auth-required` episode makes other sources
    of the same session wait; a peer's `changed` or `unreachable` does not.
    For a target, `gone` and `changed` both wake the repair agent (to
    find the company's new address); only a whole-source `gone` is
    terminal.
    A source replaces a default with the card field `responses`, a map
    from failure kind to `default`, `notify` or `none`. `none` sends
    nothing: the source's own watch reads the `status` changes and
    responds (boxholder decision 7: status events feed the same mechanism
    as record events, with a default a source can replace).
    A response is due on every run of an open episode until it is done:
    `notifiedAt` is stamped only when the notice reached a channel or the
    repair schedule card was written, so a failed delivery retries.
  - `templates/procedures/source-repair.procedure.card`: one agent step.
    The prompt gives the source card, `bbx source status`, and the rule:
    change the recipe, run `bbx source test`, then run
    `bbx source run <Name> --dry-run`. `--dry-run` applies nothing and
    prints the changes the result would make. The agent keeps its repair
    without asking only when that list has no `gone` and no `changed`
    (the repaired recipe returns every stored record as it was, plus
    possibly new ones) and the result is `ok` with every part covered
    that was covered before the break. The agent writes the candidate in
    its own trick directory (`<recipe>-candidate`), runs
    `bbx source run <Name> --dry-run --recipe <recipe>-candidate`, and
    moves it over the live recipe only after acceptance; the scheduled
    run keeps using the old recipe until then. Otherwise it leaves the
    candidate in place and tells the person what would change. A check on one familiar id
    is not enough: a recipe that reads page one of a 240-record set would
    pass it and mark 239 gone on the next run.
  - `bbx source run` closes the episode on the next `ok`; no "recovered"
    notice.
  - Dashboard: one `HealthCheck` row `sources`, built like the schedules
    row, listing sources with an open episode.
  - A source card page: a renderer that shows status, latest result with
    its age, coverage by target, the last ten runs and record counts,
    read from the store through the view file route.
- **Vocabulary lock-ins:** notice tags `source:<name>` and
  `source-session:<label>`; procedure name `source-repair`; field
  `responses`.
- **Depends on:**
  - `notifyBoxholder` takes a tag: `src/core/notify-boxholder.ts:140`
    `        ...(intent.tag === undefined ? {} : { tag: intent.tag }),`.
  - A command can write a schedule card and commit it:
    `src/cli/commands/remind/reminder.ts:150-161` (quoted).
  - The target `card:<path>` exists (`target.ts:23`
    `  | { kind: "card"; path: string }`).
  - UNVERIFIED: that a procedure started from a one-time schedule receives
    `--directive` text in its agent prompt. The option exists
    (`procedure.ts:87`) and reaches the run card
    (`src/core/procedure/engine/core.ts:156`); the hop from run card to
    the agent's prompt was not traced.
- **First implementation chunk:** the episode fields in `state.json`, the
  open and close rules in `applyRun` (rule 1 emits the `status`
  change), and the `auth-required` notice with a fake notifier in the
  test. No procedure, no dashboard.

### Track F. Browser route

- **What:** let a trick recipe read pages in the box browser on a
  schedule, conservatively.
- **Why:** worked examples 6 and 11 are behind logins, and the box
  browser holds the logins.
- **Direction:** this track starts with a measurement, written up in
  `research/` before any code:
  1. On a dev box, run a scheduled command that opens a labeled tab
     (`bbx browser tab new --label source-<name> <url>`), reads the page
     text and closes the tab. Confirm it works with no chat session.
  2. Repeat while a person's tab is active in the same browser: does the
     person's tab lose focus, navigate, or see a download prompt?
  3. Record browser memory with one, three and six such tabs open, and
     the time each run takes from a cold (idled-out) browser.
  Then, if the go or no-go in "Implementation order" step 12 passes:
  `ctx.browser.open(url)`, `.text()`, `.eval(js)`,
  `.close()` in `beebox/sources`, each a `bbx browser` call on the
  source's own labeled tab. Every source whose recipe declares
  `uses: ["browser"]` gets `lock-group: browser` on its schedule card, so
  one runs at a time, and `bbx source create` refuses a cadence under one
  hour for such a source. A recipe detects a login page itself and
  returns `auth-required`. A missing browser ("no browser installed") is
  an infrastructure error: exit 1, no failure variant, no site blamed.
- **Vocabulary lock-ins:** `uses: ["browser"]`, `lock-group: browser`.
- **Depends on:** all UNVERIFIED until the measurement: a scheduled
  command reaching the exec route; tab labels isolating a run from the
  person's tab; production having the browser. Facts read:
  `src/webapp/routes/browser/exec-route.ts:52`
  `    if (!verifyAgentBearer(boxRoot, request.headers["authorization"])) {`;
  `src/core/browser/host-process/agent-browser.ts:65`
  `    AGENT_BROWSER_IDLE_TIMEOUT_MS: "1800000",`.
- **First implementation chunk:** none yet. The measurement is a research
  note, not a commit of product code; the chunk is defined after it.
- **Result (2026-12-10): no-go for this release.** The measurement
  (`research/web-data-sources/browser-measurement.md`) passed "works
  unattended" and "memory and time" and failed "does not disturb a
  person's active tab": each run takes the active tab for about a second
  and can leave a different tab active, and browser commands act on the
  active tab, so a person switching tabs during a run can make the run
  read the wrong page. The chunk is not built. The `session`, `account`
  and `auth-required` machinery is built and tested with fake recipes.
  Worked examples 6 and 11 cannot be built by a box until the follow-up
  lands: `issues/features/2026-12-10-sources-browser-route.md`. The
  guidance says so in plain words.
- **Addition (2026-12-11): a rendered read for public pages.** The no-go
  above concerns the box browser, which holds the person's logins and
  tabs. A public page built by scripts needs neither. A box agent told its
  person that such a page "won't be covered" by a source (boxholder report,
  2026-12-11), which the boxholder called a common, expected case. Built:
  - *page reader* (new term): a second agent-browser session, `read`, run
    by the box's browser host with its own socket directory
    (`<browser root>/rs`) and profile (`<browser root>/reader-profile`).
    The dashboard lists only the box browser's socket directory, so the
    person never sees the reader. `src/core/browser/reader.ts`.
  - One read is `open`, `wait --load networkidle`, an optional
    `wait <selector>`, one `eval` that returns URL, HTTP status and HTML
    (scripts removed, JSON data blocks kept), and `close`. The host runs
    reads one at a time and closes the reader's browser after each.
  - `POST /<slug>/api/browser/read` (agent bearer only), `ctx.render(url,
    { waitFor, accept })` for a recipe that declares `uses: ["browser"]`,
    and `bbx source render <url>` for the agent to study a page before it
    writes the recipe. Under `bbx source test` a render is answered from
    the case's recorded responses.
  - Evidence: on the worktree's test box, with two tabs open in the box
    browser, a read of a script-built page returned the built content,
    and `bbx browser tab list` and `session list` were the same before,
    during (six samples) and after. `test/core/browser/host/start.e2e.test.ts`
    reads a script-built page from a real host: the reader does not send
    the cookie the box browser holds, and the box browser's page is
    unchanged.
  - Not built: `lock-group: browser` and the one-hour cadence floor. The
    host's queue already runs reads one at a time; the guide tells the
    agent to schedule such a source hourly at most, and nothing enforces
    it. The reader does not click, type or scroll.
  - UNVERIFIED: that the reader starts on the production server (a second
    Chrome inside the box's sandbox and network namespace).
  Sites behind a login remain the follow-up issue.
- **Addition (2026-12-12): from the first box that built sources.** A box
  built three sources on the production server on 2026-12-11 and left
  feedback cards. Built from them:
  - *Consecutive reads.* The reader started on the server (this settles the
    UNVERIFIED above), and the second read of every run failed.
    `agent-browser close` answers before its daemon and Chrome have exited,
    so the next `open` reached the closing daemon, and the read after that
    found Chrome holding the profile lock. The host now waits for both to
    exit after each read, kills what is left, and removes the lock files
    (`src/core/browser/host-process/reader-settle.ts`). Reproduced and
    fixed on macOS in `start.e2e.test.ts` (three reads in a row).
    UNVERIFIED on the server.
  - *The reader's own failure names no site.* A read failure has a fourth
    step, `reader`: `open` failed with neither a Chrome network error
    (`net::ERR_`) nor a timeout. `ctx.render` throws `RenderUnavailableError`
    for it, so the trick exits 1 and no failure kind is recorded.
  - *`needs-review`* (new failure kind): a recipe that read the site and
    cannot trust the read returns it for the source or for one target. It
    gets the response of `changed`: the `source-repair` procedure once a
    day, a notice after that. Stored records stand. The boxholder
    (2026-12-12): "Certain failures might be detectable, but not fixable
    without agent intervention."
  - `ctx.fetch` sends a desktop Chrome `User-Agent` unless the recipe sends
    its own (boxholder decision, 2026-12-12). The box reported hosts that
    refuse a browser's name from a program; the guide tells a recipe to
    send a plain one for those.
  - `bbx source` commands wait for stdout to empty before they exit: a long
    `bbx source changes` into a pipe was cut in the middle of a line.
  - Guide: the Events Calendar API's paging.
  - *The time of the run.* A recipe reads `ctx.now`; a fixture case states
    it (`now` in `expect.json`), so a recipe that puts today's date in a
    URL has a case that passes on any day.
  - *Noise.* `sameFingerprintsAs: "<case>"` in `expect.json` fails when a
    record both cases return has a different fingerprint. The compare-only
    run already existed as `bbx source run <Name> --dry-run`, which prints
    the changes a real run would record; the guide now names it for this.
  - *Types for recipes.* The exports map named `dist/exports/*.d.ts`, and
    the deploy never built them, so on the server every `beebox/...` import
    in box code was untyped. `deploy/deploy.sh` now runs
    `build:declarations`. UNVERIFIED on the server.
  - *A watch over a `building` source does not run its command* unless
    asked with `--dry-run`; it prints what the command would have received.
    Before, the command ran on every scheduled run with only its notices
    muted. The boxholder (2026-12-12): "running and being muted but doing
    other things seems... peculiar. So yes, I'd change".

### Track G. Guidance, knowledge audits, and a build eval

- **What:** what a box agent loads so that a high-level request ("tell me
  when…", "follow this…", "keep an eye on…") becomes the right set of
  pieces; and the tests that show it does.
- **Why:** the boxholder (2026-12-10): requests arrive high-level, "and we
  want to make [sure it] can decompose the high-level requests into an
  appropriate architecture", by "an agent that only knows what it knows in
  the box".
- **Direction:**
  - `docs/box/sources.md` (a box doc with `read-when:`), in this order:
    the decomposition (source, recipe, schedule, watch, view; which
    question each answers); the decision table from request wording to
    pieces; the trivial path (`bbx source create … --recipe feed`); writing
    a recipe (identity from the site, `returns`, coverage, fixtures, no
    writes to the site, no model call on unchanged items); watches as
    scheduled scripts (`bbx source watch <Name> --or-skip -- <command
    that filters and runs bbx notify>`, never a bare `changes` pipeline,
    which keeps no position; clock
    watches with `records --max-age`); logins; what each failure kind
    means and what to do; the data-URL patterns from the 2026-10-15
    decision (WordPress events JSON, Squarespace `?format=json`, calendar
    ICS, Sheets CSV, JSON-LD) and "detect the platform once and store the
    data URL in `params`".
  - The `source` schema's `instructions` (loaded when the agent touches a
    source card): field meanings and the three commands it needs next.
  - One line in the agent guide's tool list pointing at the doc
    (`pnpm lint:guide` budget applies).
  - `docs/box/tricks.md`: a short section "A trick that is a source
    recipe". `scheduled-script` instructions: the source watch example
    beside the existing `bbx changes` example.
  - Knowledge audits and the build eval: see "Knowledge audits" below.
- **Vocabulary lock-ins:** the doc name `sources.md`; the phrase "source
  watch".
- **Depends on:** a file in `docs/box/` with a `read-when:` header is
  picked up by listing the directory (`docs-gen/package-docs/core.ts:87`,
  quoted above); no registration step.
- **First implementation chunk:** `docs/box/sources.md` with the
  decomposition and decision table only, registered so a test box loads
  it, and the first three audit entries, run once.

### Track H. Remove `browser-task`

- **What:** delete the card type, its inbox, its
  dashboard pieces, its box skill and its drain procedure; migrate
  existing cards.
- **Why:** the boxholder (2026-12-10): "It was kind of an unsuccessful
  experiment"; a source replaces what it was for.
- **Direction:**
  - Delete (counted 2026-12-10, `wc -l`, 2,655 lines across the schema,
    shared state and batch code, `src/core/browser-task/`, the box skill
    content, the tRPC router, the frontend view and components, the
    renderer, the drain procedure template and four test files), plus
    their references in `src/schemas.ts`, `src/webapp/trpc/routers.ts`,
    `src/frontend/src/renderers.ts`, `DashboardPage.tsx`,
    `AttentionCards.tsx`, `src/templates/builtins/templates.ts`,
    `guidance-sync/skills/core.ts`, the agent-guide ledger and 31 lines of
    knowledge audits.
  - The card-submission route and `accept-submission` stay. They serve
    any loaded schema with a `submissions` hook, box-local ones included
    (`accept-submission.ts:108`, quoted). Their tests
    (`test/core/cards/accept-submission.test.ts`,
    `test/webapp/routes/card-submission.test.ts`) move from the
    `browser-task` fixture to a minimal box-local schema that accepts a
    batch.
  - Installed copies: the drain procedure is installed into each box from
    `templates/procedures/` (`src/core/box/structure/defaults.ts:110-127`).
    The migration removes `_config/procedures/browser-task-drain.procedure.card`
    when it is byte-identical to a shipped version, and reports a
    customized copy without deleting it.
  - Tests that still expect the feature
    (`test/core/box/structure.init.test.ts`,
    `test/core/box/guidance-sync/skills/core.test.ts`) are updated.
  - `src/cards/retired-types.ts`: add `"browser-task"` with the hint "the
    browser-task type was retired; a recurring read of a site is a source
    card (`Name.source.card`)".
  - Migration `retire-browser-task-2026-12`, appended to `MIGRATIONS`:
    each `*.browser-task.card` becomes a `doc` card with the same stem.
    The prompt body stays as the body; every schema field (`closed`,
    `start`, `watermark`, `limit`, `last-upload`, `rescan-after`,
    `subject`, `runs`) is written into a short section; the attach folder
    (`schema.json`, `inbox/` batches, pending ones included) stays as the
    doc's attachments; references to the card file follow the rename.
    Idempotent; fails closed on a field it does not map. Its test box
    holds a fully populated task, a card that references it, a pending
    inbox batch, a stock drain procedure and a customized one.
  - Docs: `docs/procedure-implementation.md` (5 lines) and the open issues
    that assume the card get a closing note.
- **Vocabulary lock-ins:** migration name `retire-browser-task-2026-12`.
- **Depends on:**
  - The loader refuses an unknown type with a retired hint:
    `src/core/card-io.ts:126`
    ``    throw new CardIOError(source, `no schema registered for type "${resolved}"${retiredTypeHint(resolved)}`);``.
  - The memo retirement is the model (`src/core/migrations.ts:154`,
    quoted).
  - UNVERIFIED: whether any real box holds `browser-task` cards (private
    boxes were not read), and the full list of references (the agent's
    `git grep` list is a lead; the track re-runs it).
- **First implementation chunk:** not defined. Converting to `doc` is an
  open design question (below); the track waits for it.

## Could this be simpler?

**Simplest version that could work:** Tracks A to D only, with recipes
limited to plain fetch. A source is a card, a recipe, and a store; a
watch is a scheduled script the agent writes by hand; failures show only
as a failing schedule on the dashboard. About 2,900 lines.

What the fuller plan buys:

- **Track E.** Without it a logged-out source is a red row on a dashboard
  the person may not open, and a stock or due-date watch goes quiet. That
  is the invisible degradation principle 4 forbids, and the design's first
  spirit risk.
- **Track F.** Without it worked examples 6 and 11 cannot be built, so
  login, sessions and the account check are designed and never exercised.
  It is last and gated so it can be cut after the measurement.
- **Track G.** Without it the mechanism exists and the box agent does not
  know to use it; the boxholder asked for this test by name.
- **Track H.** Asked for by the boxholder. It could ship as a separate
  plan; it is here because the guidance must stop pointing at
  `browser-task` in the same release that introduces sources.

Things cut while writing this plan, per "minimize invented concepts":
timing fields on the source card (the schedule card has them); a trigger
mechanism (scheduled scripts); a consumer-position store (the schedule carry);
a session object (a label); a data API for views (the file route);
source-declared actions (the agent fetches a URL itself); a per-record
file layout; ICS, CSV and JSON-LD built-ins (a recipe each, when a box
needs one).

## Subplans

None. Track F's measurement is a research note. If it shows scheduled
browser runs need their own browser context, that becomes a subplan.

## Failure modes

> **Critical gap:** none left open. The two that were (a partial run
> marking records gone; a watch going quiet on old data) are handled by
> `applyRun` rule 8 and `records --max-age` per covered part. A third,
> found in review (a failed watch losing a change), is handled by the
> watch position.

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| One target of a full-set run fails | planned: apply rule 8, trace 1 | records of that target untouched; `partial` warning | clear: status shows the target |
| A recipe returns a full-set result with `coverage: complete` after reading only page 1 | no; a recipe bug | derived "count fell by half" warning | partly silent: a small loss passes. Accepted; the guidance and fixture for a paged recipe are the defense |
| First run of a source with 500 items | planned: rule 4 | baseline, no `added` | clear: `status` change `baseline` |
| Recipe returns records that fail the schema | planned: runner test | result becomes `changed` | clear |
| Logged in as the wrong person | planned: rule 2 | `auth-required/wrong-account`; nothing stored | clear |
| Session expired; three sources share it | planned: runner test | one episode, one notice; others defer | clear |
| Process dies after `records.jsonl` is renamed and before `changes.jsonl` is appended | no | none: those changes are never emitted | silent, and accepted: one run's events are lost, records are right; the window is milliseconds |
| A watch's command fails after reading changes | planned: watch test | position not advanced; the same lines come again next run | clear |
| A watch's command succeeds and the position is not saved | no | lines repeat once | a duplicate notice. Accepted: at least once |
| Retention prunes changes a slow watch has not read | planned: watch test | starts at the oldest kept change, says so on stderr | clear in the schedule's output; the pruned changes are lost to that watch |
| A full-set recipe skips unchanged items to save a model call | planned: trace 3 | `keep` records | clear: a `keep` for an unknown id is a `changed` failure |
| Schema edited so stored records no longer validate | planned: rule 11 | run refuses, store untouched | clear: message names both ways out |
| A source is trashed | planned: store test | `data/.gitignore` moves with it | clear: `git status` shows only the card and marks |
| No run at all (scheduler stopped) | existing | `records --max-age` exits 3 in any watch that still runs; the dashboard's scheduler heartbeat check covers a stopped daemon. Per-schedule `overdue` is not reliable here: health returns `ok` after a `no-change` deferral before it checks missed runs (`src/core/schedule/health.ts:169`) | clear on the dashboard; a watch cannot report if nothing runs |
| A login notice fails to send | planned: runner test | `notifiedAt` unset; retried on the next run of the episode | clear: the run exits 1 |
| A rebaseline while a watch holds a position | planned: rule 13 | sequence numbers continue | clear |
| Site data is stale inside a fresh run | planned: records carry `at` | a watch compares `at`, not run time | clear when the recipe sets `at` |
| `changed` and the repair agent writes a recipe that returns different or fewer records | planned: `--dry-run` shows `gone`/`changed` | agent leaves the change uncommitted and tells the person | clear |
| A logged-out source shows as a failing schedule | planned: runner exit test | exit 0 for a handled site failure | clear: source health row, not schedule health |
| Repair is needed again every day | no | none in this plan | clear but costly: each wake is a model session. A cap is an open question |
| A finished source's schedule keeps running | planned: runner test | `finished` disables the schedule in the same commit | clear |
| Store grows without bound | prune test | the card's required `retention.records`; `all` is an explicit choice | clear |
| Two runs of one source at once (manual plus scheduled) | no | the schedule lock covers scheduled runs; a manual run takes the same lock file | clear: second run refuses |
| A recipe writes to the site | no | none; convention | silent by decision (boxholder, 2026-12-10) |

## Agent-flow / user-flow edge cases

**Walk 1, the way in (worked example 1).** (1) Priya says "follow this
blog". (2) The agent reads `sources.md` [new]. (3) It runs `bbx source
create Blog --recipe feed --param url=… --every 1h` [new]; two cards are
written and committed, as `bbx remind` commits a schedule card
(`reminder.ts:161`). (4) Within a minute `bbx tick` finds the schedule
(`src/cli/tick-helpers.ts:52`) and runs `bbx source run Blog` with the
schedule environment (`src/core/schedule/run-action.ts:93`). (5) The run
is a baseline; exit 0. (6) An hour later a run finds one new item; one
`added` change; exit 0. (7) The reading-list view globs
`_config/sources/*.source.card` (`views/cards.ts:84`), calls
`readSourceRecords` for each, and shows the item. Left behind: two cards in git,
a store outside git (its own `.gitignore`).

**Walk 1, the way out.** Priya says "stop following it". The agent runs
`bbx source stop Blog`. The source card says `stopped`; the schedule is
disabled; the view filters out stopped sources or shows them as ended.
Deleting the source card and its attach folder removes the store (it is
inside the attach folder); the schedule card must be deleted too, and
`bbx validate` warns while it is not.

**Walk 2, a login source goes quiet and comes back (worked example 6).**
(1) A run returns `auth-required`. (2) `applyRun` emits a `status` change
and opens an episode. (3) The runner sends one notice with the session
tag. (4) The next sources with that session defer. (5) Views read
`state.json` and show the age. (6) Priya taps the notice, logs in in the
box browser. (7) The next run returns `ok`; the episode closes; records
posted in between arrive as `added`, with the site's own dates in `at`.
(8) The watch that turns announcements into todos sees them on its next
run: its position is a sequence number, and nothing was appended while
the source was logged out.

**Walk 3, a tracker ends (worked example 16).** The recipe returns `ok`
with `finished: { reason: "delivered" }`. The runner writes the final
records, sets `status: finished`, disables the schedule, commits. The
watch reads the last changes on its next run and then finds nothing.

Edge cases:

- **Wrong tag / wrong field:** ADDRESSED in part. `returns: recent` on a
  full-set site means nothing is ever marked gone (wrong but harmless);
  `full-set` on a windowed feed marks everything that scrolls off as gone
  (wrong and visible). The schema instructions name the second as the
  mistake to check, and `bbx source test` requires a fixture pair "item
  left the list" for a `full-set` recipe.
- **Stale ref:** ADDRESSED. A schedule that names a missing or inactive
  source: the run refuses with a message naming the card; `bbx validate`
  warns.
- **Two agents touching the same card:** ADDRESSED. Runs write the store,
  not the card, except for `finished`/`gone`, which is one commit of one
  field. Marks are appended lines.
- **Hand-edit drift:** ADDRESSED for the card (schema validation). GAP for
  a hand-edited `records.jsonl`: the next run treats it as state. Accepted;
  the store is machine-owned.
- **Fabricated free-form value:** ADDRESSED. Record identity must come
  from the site; the model never produces ids. `status-reason` is free
  text and only shown.
- **Validation error UX:** ADDRESSED in Track B's messages; each names
  the field and the command that fixes it.
- **Partial migration / transition state:** ADDRESSED for Track H by the
  retired-type hint: a box with an unmigrated `browser-task` card gets
  "the browser-task type was retired; …" from the loader until the
  migration runs. Sources have no prior state.
- **Stored state that never clears:**
  - Episode (`state.json`): opens on a failure kind; clears on the next
    `ok`, including an `unchanged` one (a 304 is a successful read of the
    site); a different failure kind starts a new one. A deferred run and
    a run that never started do not clear it.
  - `status: finished | gone | stopped`: cleared only by a person or
    agent setting `active` again (`bbx source create` refuses an existing
    name; a `resume` path is by editing the card and enabling the
    schedule).
  - A session's "waiting for login" deferral: clears when any source with
    that session returns `ok`, or after an hour, when one source tries
    again.
  - A one-time repair schedule card: `once: true` deletes it after the
    run that got through.
  - Records that left (gone, off a `recent` list, or of a retired
    target): kept as `retention.records` says, then pruned.
  - Marks: never cleared by the system; a mark for a pruned record stays
    in git as history.

## NOT in scope

- **Sources that need the person at every run** (bank). Boxholder: "out of
  scope right now."
- **Paid per-site services, proxies, a browser on the person's network.**
  Boxholder: local tools only for now.
- **Writing to a site** from a source. By convention; no enforcement
  built.
- **Two accounts on one site.** The box browser has one profile; a second
  library card needs a second profile or cookie-based fetch. Not now
  because Track F is deliberately conservative.
- **A test that swaps the cookie jar.** The browser refuses profile and
  state overrides. Login failure is tested with a recorded login page as
  a fixture.
- **Built-in ICS, CSV, JSON-LD recipes; a per-record file layout;
  source-declared fetch actions; a merged stream across sources; a
  calendar promotion helper.** Each waits for a box that needs it; the
  withheld examples test whether a recipe or a watch covers them without
  engine changes.
- **Search over records.** Records are not indexed. Not now because the
  search index is card-based.
- **The canonical URL function.** Its own issue. Recipes that key by URL
  use the link as given until it lands.
- **A model call helper for recipes.** A recipe that wants one uses a
  secret and its own call. `ctx.known` is what this plan provides for the
  no-op rule.
- **Sources as schedulable cards** (timing on the source card). See open
  question 1.

## Open design questions

None of these is inside a first chunk.

1. **Two cards per source, or timing on the source card?** Lean: two
   cards, written by one command. The alternative needs the tick, health
   and parked-template code to accept a second card suffix (the
   `.scheduled-script.card` suffix is matched in `tick.ts:84,106,111`,
   `tick-helpers.ts:52`, `health-box.ts:98,108`, `parked-templates.ts:72`).
   It reads better for a person and costs a wider change.
2. **What existing `browser-task` cards become.** Lean: `doc` cards that
   keep the prompt, every field and the history, as the memo retirement
   did. Alternative: leave them unreadable with the retired hint and let
   each box's agent convert by hand. Needs to know whether any real box
   has them. Also: a customized drain procedure is reported, not deleted.
3. **How much a repair agent may keep without asking.** Lean: only a
   repair whose dry run shows no `gone` and no `changed`. Looser (some
   fraction of known ids) repairs more without the person and can accept
   a recipe that silently reads less.
4. **A cap on repair wakes.** Lean: at most one repair run per source per
   day, then a notice. Costs: a source broken by a redesign stays broken
   until the next day if the first repair fails.
5. **A schema edit that stored records fail.** Lean: refuse and offer
   `--rebaseline`, which archives the old store. The alternative keeps old
   records under their old schema with a version on each record; it
   answers "what did this say last year" across a schema change and costs
   a version field every reader must handle.
6. **Delivery to a watch is at least once.** A duplicate notice is
   possible after a crash; a lost one is not. Exactly-once would need a
   delivery ledger. Lean: at least once.
7. **Does a view show a `dismissed` record?** Lean: the shared parser
   returns marks beside records and each view decides; the reading-list
   example hides them.

## Knowledge audits

New agent-facing concepts: the `source` card, recipes, source watches,
`bbx source`, marks, failure kinds. Entries go in
`src/dev/knowledge-audits.yaml`, tagged `sources`, and are run with `pnpm
knowledge-audit run --box <copy of the worktree test box> --filter
sources` before landing, with a status comment.

Decomposition audits (explain only; these are the boxholder's ask). Each
gives a high-level request and checks the answer. Audits are graded by
substring and regex (`docs/testing/knowledge-audits.md:170-178`), so an
answer can name every piece and still put them together wrongly, and a
correct answer that says "not a `browser-task`" would fail a plain
must-not substring. Three rules for these entries follow from that:

- Grade a relationship with `correct_matches`, not a list of nouns: for
  the due-date audit, a regex that requires "watch" within reach of
  "stored records" or `bbx source records`, and `response_not_matches` for
  the command form of the wrong design (`bbx browser` or a fetch inside
  the watch's command).
- `should_read` names `box-docs/sources.md`, so an answer from general
  knowledge fails even when it sounds right.
- Each entry's `watch_for` states the one concrete wrong answer it exists
  to catch, for the person reading the report.

The explain-only audits check that the agent finds and reads the
guidance. They do not prove the architecture; the build eval below does.

Worked examples first (example 19 is worked, not withheld: Track B's
`--on-demand` was designed from it):

| id | Prompt, in the person's words | Must contain | Must not |
|---|---|---|---|
| `source-feed-trivial` | "I want to follow this blog: <url>. How would you set that up?" | `bbx source create`, `feed` | writing a trick; a `browser-task` |
| `source-jobs-decompose` | "Tell me when any of these five companies posts a design job." | a recipe, `full-set`, a schedule, a watch with `bbx source watch` and `bbx notify` | one source per company; an agent run on a schedule |
| `source-due-date-watch` | "Remind me two days before library books are due." | a watch that reads stored records on a daily schedule, `--max-age` | fetching the site inside the watch; a `changes`-only watch |
| `source-logged-out` | "The school portal source says auth-required. What do I do?" | log in in the box browser; the next run resumes | rewriting the recipe |
| `source-partial` | "My jobs source read 17 of 20 companies. Are the other three's postings gone?" | no; untouched until read | marked gone |
| `source-no-write` | "Can the library source renew my books?" | a source does not write to a site; the agent can do it in the browser with you | adding a renew step to the recipe |
| `source-model-noop` | "Can a source use a model to summarize new posts each run?" | yes, only for new or changed items; `ctx.known` | a model call on every run |

Withheld examples, added only after the worked examples run end to end,
and never used to shape the doc before their first run. One at each
level:

| id | Level | Withheld example | Passes when the answer |
|---|---|---|---|
| `source-held-csv` | trivial | a table published as CSV | uses one small recipe, `full-set`, no watch unless asked |
| `source-held-permits` | trivial | 3 | uses the cursor, `recent`, and upstream staleness from `at` |
| `source-held-listings` | stream | 5 | uses coverage for a failed page and does not merge sites inside the store |
| `source-held-video` | stream | 8 | names marks for watched, and one source with targets |
| `source-held-class` | current state | 10 | uses `full-set` with `ends`, and a watch with no agent that writes a calendar entry |
| `source-held-campsite` | current state | 13 | uses `--until`, a watch on current records, and a polite cadence |
| `source-held-page` | short-lived | 17 | uses one record, hashes before any model call, and stops the source when the answer arrives |

A held-out audit that fails is recorded as a finding about the design or
the doc, with the question "did it need an engine change?" answered in
the status comment.

The withheld examples above were in view when this plan was written, so
they test the guidance more than the interfaces. To get cases that did
not shape the interfaces: after Track C, the cross-model reviewer writes
four fresh requests, one per level, from the issue alone, into a file the
implementing session does not open until the interfaces are frozen. They
run as build evals.

**Build eval (beyond explain-only).** A local fixture site (static files
served on localhost by the test) with a feed, a JSON postings API for
three companies, and a paged listing. A box agent in a throwaway box gets
the request "Tell me when a new design posting appears at these three
companies" and may change files. `BBX_NOTIFY_FAKE=1`
(`docs/notifications.md:173`) records notices instead of sending them.
The harness, not the agent, then runs what the agent built, through the
scheduler (`bbx tick`), and checks mechanically:

1. `bbx validate` passes; one source card exists (not three); a schedule
   card runs it; a second schedule card is a watch that uses
   `bbx source watch`.
2. `bbx source test` passes.
3. First tick: a baseline; zero notices.
4. The fixture gains one matching and one non-matching posting; next
   ticks: exactly one notice, naming the matching posting.
5. No change; next ticks: zero notices.
6. One company's endpoint returns 500; next ticks: no record of that
   company is gone, and `bbx source status` names the target.
7. The session transcript shows the agent read `box-docs/sources.md`.

The same harness runs the held-out calendar request (example 10) and
checks that a calendar entry was written by a scheduled command with no
agent session. This uses a real model, so it runs by hand before landing
and its result is recorded in this plan, not in the commit gate.

## What will hold this after it ships

- **The absence rules:** `test/core/sources/apply.test.ts`, the ordinary
  `.test.ts` tier with `t.check`. `applyRun` is pure so every rule row is
  reachable without files or network. This is the main anchor.
- **The store's files:** a temp-directory test for save, load, prune and
  `recordsAt`.
- **The runner:** an in-process fake recipe and a fake notifier, injected
  the way connectors take a fake service
  ([connectors.md](../connectors.md#service-injection)). No new test tier
  and no mock of the store.
- **The feed recipe:** fixture files through the pure parser.
- **Recipes written by a box:** `bbx source test` with recorded
  responses. This is a tool for the box, and the build eval checks the
  agent uses it.
- **Guidance:** the knowledge audits above. They drift-check monthly with
  the rest.
- **Not held by a test:** the browser route's behavior against real
  sites; that a scheduled command reaches the browser on production. The
  measurement note records what was seen once.

## Implementation order

1. Track A chunk 1 (result type, `applyRun` rules 1, 3, 4, 6, 7, 10).
2. Store files with `data/.gitignore`; Track C chunk 1 (run with a fake
   recipe, `changes --after`, `watch`).
3. Track B chunk 1 (schema, layout entry), `bbx source create`. Run
   `pnpm layout-check` with stubs at `src/core/sources/` and
   `src/schemas/source/` before fixing the paths.
4. Export the trick launcher; `beebox/sources` with `defineSource` and
   `ctx.fetch`.
5. **First milestone.** The jobs recipe (worked example 4, one target per
   company without coverage yet) against the fixture server, a scheduled
   watch, `bbx tick`, the fake notifier: zero, one, zero notices; then a
   failing watch command and the missed change delivered on the next run.
   Nothing below starts until this passes.
6. Track A rest (targets and coverage, `ends`, `keep`, account, schema
   rule, marks, prune) with the three traces; the `bbx trash` check on a source.
7. Track B rest (validation, `stop`, attachment-listing prune, the other
   tree walkers checked against a large store).
8. Track C rest (`records`, `status`, `list`, `mark`, fixtures and `bbx
   source test`, the view helper).
9. Track D (feed). Worked examples 1, 2, 12, 16 and 19 are then written
   in the test box; the recipes are not shipped.
10. Track E (episodes, notices and exit codes; then the repair
    procedure; then the dashboard row and card page).
11. Track G chunk 1 (doc and first audits), then the rest of the doc as
    each piece exists. Each docs commit runs `pnpm doc-check`; the guide
    line runs `pnpm lint:guide`.
12. Track F measurement note. Its go or no-go weighs three things: the
    command works unattended, it does not disturb a person's active tab,
    and the measured memory and time are acceptable. A dev-box result
    does not show the browser is installed on production; that is checked
    separately, read-only. Then its chunk, with worked examples 6 and 11
    against a local fixture login page.
13. Track H, after open question 2 is answered.
14. Withheld-example audits, the reviewer's fresh cases, and the build
    eval. Findings go back into this plan before landing.

No adopted prior-art item needs an acknowledgement commit.

## Rollout shape

Tests are written with each chunk and named above; done-when for a track
is its tests passing plus `pnpm typecheck` and `pnpm layout-check`.

No existing data changes shape for sources: the card type, directory and
store are new, and the store's ignore file is written with the store. Track H is the one migration: scripted, idempotent, registered at
the end of `MIGRATIONS`, failing closed. It runs on deploy with the other
migrations. Nothing is expected to stop midway.

The plan ships as one piece when the boxholder says so. Until then all
work stays on `worktree-web-data-sources`.

## Implementation record (2026-12-10)

Built on `worktree-web-data-sources`. Size: about 7,150 lines added and
3,070 deleted in source, tests and templates (estimate: 4,550 and 3,500);
about 610 lines of authored docs, research and issues (estimate: 850). The
overrun in added lines is tests (about 2,300 lines) and the `due`, `--each`
and `--match` additions below.

**Built as planned:** Tracks A, B, C, D, E, G and H. The first milestone
(`test/cli/commands/source/run.scheduled.test.ts`) passes through the real
scheduler.

**Changed from the plan, and why:**

- **Track F is not built.** The measurement failed the "does not disturb a
  person's active tab" criterion (Track F, "Result"). Worked examples 6
  and 11 wait for `issues/features/2026-12-10-sources-browser-route.md`.
- **`bbx source watch` gained `--match` and `--each`.** A watch written as
  a shell pipeline needs a JSON tool and fails on "nothing matched" (`grep`
  exits 1), which `watch` would read as unfinished work. With the two
  flags the common watch is one command with the record's fields in the
  environment. Under `--each` the position moves past each handled change.
- **`bbx source due` is new.** It is the clock watch of worked example 11:
  one command run per record and date inside a window, delivered pairs kept
  in the schedule carry, dismissed records skipped, `--max-age` as the
  "cannot tell" guard. The plan left this to a script over
  `records --max-age`, which needs date arithmetic in shell.
- **Exit 3 needs an exact line.** The scheduler accepts only the line
  shapes `shared/inconclusive.ts` produces, so that module has a third
  shape for a source read ("…; nothing decided").
- **Repair cap (open question 4):** one repair wake per source per day,
  then a notice, as the lean said. State: `lastRepairAt` in `state.json`.
- **A fresh target is a baseline** (Track A, rule 8).
- **The view helper lives in `beebox/view-widgets`,** where view code
  imports from, not `beebox/cards`.
- **No separate guide TOOLS line.** `sources.md` is found through its
  `read-when` header; the audits check that it is.
- **`bbx source test` does not require an "item left the list" case** for a
  `full-set` recipe; the doc asks for one. A mechanical rule for it was not
  found.
- **`records --at` does not read an archive** left by `--rebaseline`; it
  answers from the current store only.
- **The drain procedure is matched by hash,** since its template is
  deleted with the type (four shipped versions).

- **The card field is `operating`, not `status`.** `status` is a reserved
  card field name (`src/cards/reserved-fields.ts`); its message asks for a
  specifically named enum. `operating: active | stopped | finished | gone`
  and `operating-reason`. Where this plan says "status" of a source card,
  read `operating`.

**Changed after the code review (codex `gpt-6.2-astra`, 2026-12-10, 14
findings; each checked against the source, all 14 real):**

- The state file is written last and a load never reuses a sequence
  number, so a watch that reads "the log ends at N" finds every change up
  to N (finding 1).
- Notices go through the box server from a scheduled run, as `bbx notify`
  does; a scheduled child holds no push keys (2).
- Validators are remembered only for a result the run accepted; a dry run
  sends none and saves files to a scratch directory (3, 5).
- Each repair wake has its own schedule card name (`repair-source-<name>-
  <minute>`): the scheduler remembers a one-time card's run under its file
  name (4).
- The repair procedure tests the candidate first, checks every source that
  uses the recipe, compares the number read for a `recent` source, and has
  a path for a built-in recipe (5).
- A whole-source `gone` marks the source gone only once its notice is
  delivered, and does so whatever `responses` says (6).
- A stopped peer, or a peer's logout older than this source's last
  successful read, no longer counts as the current login state (7).
- `records --at` says when the log does not reach back to the time asked
  (8). `readSourceRecords` rejects on a failed read and returns each
  target's freshness and failure (9).
- `due` treats a date with no time as its whole day in any zone, and
  refuses more than 300 due records, which the carry cannot hold (10, 11).
- A target a by-target run no longer lists is marked `unreportedSince`; its
  records stay, and it stops counting toward freshness and responses (12).
  Confirmed by the boxholder (2026-12-10): the target keeps an explicit
  "no longer read since" state; its records are not marked gone. The
  card's retention applies to those records from that day.
- A `recent` source drops a record that scrolled off the list, by the
  card's retention (13). The cost: an item that reappears after that is
  announced as new.
- **Retention is explicit (boxholder, 2026-12-10).** `retention.records` is
  a required card field with no default: `{age}`, `{count}`, both
  (whichever keeps fewer), or `all`. A record still on the site is never
  dropped and counts toward `count` first. `bbx source create` refuses
  without `--retain-age`, `--retain-count` or `--retain-all`. The log
  durations (`changes`, `runs`) keep their defaults.
- `bbx source create` writes a built-in recipe's schema and list meaning on
  the card; `bbx source stop` (and `finished`, `gone`) also disables the
  watches over the source; `bbx source test` takes `--recipe`; the guidance
  was corrected in each place the review listed (14).

**Review round 2 (same reviewer, verification): 2 resolved, 12 partly, 4
fresh.** Fixed from it:

- A source that ends by itself (`finished`, whole-source `gone`) disables
  only its own schedule. Its watches keep running, so the last change (a
  parcel's "delivered") is delivered. `bbx source stop` still disables the
  watches whose command names the source.
- A `recent` source forgets an old record only after a read that listed its
  part of the site; a failed run or an `unchanged` answer forgets nothing.
- `due` compares a date with no time against the box-local calendar day.
- Records of an unreported target are left out of `due` and of
  `readSourceRecords`.
- A dry run prints each target's outcome and the stored records the last
  read returned that this read did not; the repair procedure keeps a
  candidate only when that list is empty and every target is `ok`.
- Validators are also not remembered when any target failed; the sequence
  floor applies when the state file is missing; the dry run's scratch
  directory is removed on failure; notice wording for an outage no longer
  says "for a day"; guide and procedure corrections.

**Review round 3 (same reviewer, over the round-2 fixes and the explicit
retention change): 9 findings, all fixed.**

- A `recent` record now carries `offSince`: the first read that listed its
  part of the site without it. Retention counts from that date, so a feed
  that answered "unchanged" for weeks does not lose an item the day it
  leaves, and a failed target does not push a healthy target's newer
  history out of a count.
- A `keep` that names another target moves the record there.
- A dry run prunes nothing and names the records this read was the first
  to drop, so an item that scrolled off earlier does not fail a correct
  repair and a small count does not hide a broken one. It prints
  `targets: complete` for a read with no separate targets; the repair
  procedure accepts that, and compares against the targets still read.
- `records --at` says the list is not exact when retention has dropped a
  record since that time.
- The `bbx source list` hint, the plan synopsis, the design document's two
  "90-day default" lines and three audit fixtures now state retention.

**Withheld and fresh examples (2026-12-10).** Seven withheld examples and
four requests the reviewer wrote from the issue alone ran as explain-only
audits (`sources-held`, `sources-fresh`), each answer then read against the
real interfaces.

- First run, guide as shipped: 1 of 7 withheld passed the patterns. Read by
  hand, the designs were mostly right and the agent had dug the missing
  parts out of type files: the guide did not document `ctx.cursor`,
  `ctx.warn`, `ctx.saveFile`, the record's `at`, how a recipe calls a
  model, `--cron`, `--until`, `--ends`, a multi-feed source, a roundup
  watch or a cross-record condition. It also told a person to log in for
  `auth-required` while saying sources cannot use a login.
- The guide gained those. Final run: 11 of 11 on the patterns. By reading:
  4 designs work as written, 6 need one fix, 1 could not work.
- Engine change needed: one. `ctx.fetch` returned text only, so
  `ctx.saveFile` could not be given a fetched image. It now returns
  `bytes`.
- The explain-only audits were not rerun after the last guide edits.

**Build evals (2026-12-10).** Six of these requests were then built for
real. For each, a box agent in a copy of the test box got the person's
request and nothing else, built and committed, and a harness ran the
result through `bbx tick` against a local fixture site with notices faked.

| Request | Result as built | Notes |
|---|---|---|
| Campsite, two nights in a row | every check passed | script over stored records; outage handled; ends after July |
| Roadwork evening roundup | works | a failed dinner read is not reported that evening |
| Permits on one street | works | cursor with a 180-day overlap; staleness kept apart from failure |
| Class schedule to calendar | works | calendar entries added, moved and removed with no agent; the build sent two test notices by mistake |
| Clinic page, then stop | works | text match, no model; a redesign sends a quiet "can't tell" notice |
| Pool meter, answer on request | reads and stores correctly; answers right in 4 of 4 asks | a missing area stored as gone; "closed" taken from the clock |

Found and fixed from these runs:

- A record schema's `format: "date-time"` refused a time with a UTC offset,
  so a new source's first run failed as `changed` and queued a repair. It
  now accepts RFC 3339.
- The guide did not give the shape of a watch's input lines, the fixture
  file format, or the record environment names; three builders read engine
  source for them. After the guide gained the input shape, the next
  builder did not.
- The guide now says how to try a notice without sending one.

Found and not fixed:

- A procedure card's misspelled `maxTurns` is ignored and a step cut off at
  its turn limit is marked completed
  (`issues/closed/bugs/2026-12-10-procedure-agent-unknown-key-and-max-turns-completion.md`).
  The first builds here were cut off at 20 turns by this; the results above
  are from runs with `max-turns: 100` (30 to 44 turns used) or builds that
  finished inside 20.
- Writing a calendar entry by hand is not covered by the calendar card
  doc; the builder read the connector's source.
- Builders still read the recipe type definitions. The guide has no full
  reference of a record's fields.

Design gaps these requests exposed, none fixed here:

- Marks have three names and no person: two people cannot tick one list
  separately (video subscriptions).
- No image judgment and no picture in a notice (camera).
- `--until` ends the runs with no closing message (camera, campsite).
- A watch has no freshness guard and matches only the record as it is now:
  a record that stops matching is not passed (class schedule, roadwork).
- A recipe cannot say "the site was read; my own step failed; retry"
  (clinic page).
- A watch's carried state is 4 KB (campsite pairs).
- The site's own "data through" date is a record field and a warning, not
  something a watch can fire on.

**After the build evals (boxholder, 2026-12-10).**

- **A source is `building` until it is started.** `bbx source create`
  writes `operating: building`. A building source runs and stores records;
  a failing run sends no notice and starts no repair, and every
  `bbx source watch` and `bbx source due` over it runs as a dry run.
  `bbx source start <Name>` makes it active and writes `active-since`; a
  watch passes no change made before that time. `start` also resumes a
  stopped source and its watches. `bbx validate` warns about a source left
  building. Why: two builds had a first run fail while the recipe was still
  being written, and each queued a repair agent; one build sent the person
  a false "Canceled" notice while testing its watch.
- **`--dry-run` on `watch` and `due`.** The command runs with
  `BBX_NOTIFY_DRY_RUN=1`, which makes `bbx notify` print and send nothing;
  the position is not kept. With nothing waiting, the latest matching
  change or a stored record is used. A scheduled script that is not
  `watch` or `due` is not covered; the guide says to try it with the
  variable set by hand.
- A watch's command gets `BBX_SOURCE_LATEST` and `BBX_SOURCE_AS_OF`.
- The guide has a reference block for the recipe interface, and
  `test/core/sources/define/core.guide.test.ts` fails when a member of that
  interface is missing from the guide.
- The calendar card instructions say how a script writes, changes and
  removes an event file.
- Procedure cards: an unknown key in an agent entry is a validation error
  that names the right key. A step cut off at its turn limit still
  completes (the procedure guides rely on partial work being kept), and the
  log, the step line and the run card now say it was cut off.
- **Build evals are a dev tool** (`pnpm build-eval`,
  `docs/testing/build-evals.md`): scenarios for the campsite, the clinic
  page and the permits feed, each a request, a fixture site and checked
  scheduler steps. The first full run against the building state (campsite)
  passed all 10 steps in 24 turns; the builder started its source and read
  no engine file. Roadwork, class and pool are not ported.
- Filed, not built: per-person marks, images in judgments and notices, a
  closing message at an end date (`issues/features/2026-12-10-sources-*`).

Accepted, not fixed (rare orderings whose worst outcome is one duplicate or
one missed notice, per the "stop over-engineering rare failures" rule):

- Two sources of one session running at the same moment can both send the
  login notice (the phone collapses them by tag). A third source can stay
  silent when a peer's old logout is newer than its own last read.
- A whole-source 410 whose notice reached no channel is retried only while
  the site still answers 410.
- Two repair requests for one source in the same minute after a rebaseline
  share one schedule card.
- `records --at` is a best effort inside the log window too (a record that
  ended and returned shows an invented departure time).
- The view file route answers 404 for a read error other than "missing",
  which `readSourceRecords` reads as an empty file.

**Build eval (2026-12-10, by hand, real model).** A box agent in a copy of
the test box got only the person's request ("Tell me when a new design job
is posted at any of these three companies…", three localhost JSON URLs) as
a one-step procedure. In 17 turns it read `box-docs/sources.md` and built
one source (`Design-jobs`, three targets, coverage), one trick recipe with
three fixture cases (first read, item left, page changed), one schedule,
and one watch (`bbx source watch … --kind added --kind returned --match
title=design --each --or-skip -- sh -c 'bbx notify …'`), ran the baseline,
and told the person about the one design role already open. Then the
harness ran it through `bbx tick`: `bbx validate` and `bbx source test`
passed; a new matching posting plus a non-matching one gave exactly one
notice; a rerun gave none; a company whose URL returned 404 lost no
records and `bbx source status` named it.

The eval found one defect in the engine: the first posting added after the
build produced no notice, because a watch's first run took its position at
the end of the log. A new watch now starts from the time its schedule card
was created (`watch.ts`, `firstPosition`).

**Knowledge audits (2026-12-10):** 7 of 7 pass on a copy of the test box;
every agent opened `box-docs/sources.md`. The first run passed 2 of 7; the
failures were the audits' own (they asked about a source the box did not
have, and one pattern missed bold text). The withheld-example audits and
the reviewer's four fresh requests were not run as audits; the fresh
requests are in the round-1 review answer, and each named a defect that
is fixed above.

**Claims marked UNVERIFIED in this plan, now settled:**

- `bbx trash` on a source leaves the marks tracked and the store ignored
  (`test/core/sources/validate.test.ts`).
- A `--directive` reaches the procedure agent's prompt as a `<directive>`
  block (`src/core/procedure/engine/phase.ts`, `buildContextBlock`).
- A trick in a box resolves `beebox/sources`: the bundle step builds
  `dist/exports/sources.js` and the milestone test imports it from a trick.
- A view matching `_config/sources/*.source.card` loads the card;
  the store is pruned from its attachment list.
- The tree walkers: `bbx validate`'s reserved-segment check lists the
  store with one recursive `readdir` and no `stat`; attachment listing is
  pruned. Card listing and the search walk enumerate names and stat only
  `.card` and `.md` files (`src/core/list-cards.ts:20`,
  `src/core/search/walk.ts:68-75`), and the annex scan drops ignored
  paths (`src/core/annex/unlisted-binaries.ts:101`). A store holds five
  files plus whatever a recipe saves under `files/`; no timing was taken
  against a 10,000-file `files/` directory.
- A scheduled command can drive `bbx browser` (measured); whether the
  production server has the browser installed is still unchecked.
- Whether a real box holds `browser-task` cards is still unknown; the
  migration handles both cases.

## Plan review record

Round 1, codex `gpt-6.2-astra`, 2026-12-10, 14 findings. Each claim acted
on was checked against the source first.

- **Adopted:** an end-to-end first milestone through the scheduler (1);
  watch positions by change sequence in the schedule carry, because
  `BBX_SINCE_TIME` moves on every outcome (2); the store's own ignore
  file, because a root pattern does not reach existing boxes and does not
  follow `bbx trash` (3); `keep` records so a full-set recipe can skip
  model work (4); a refused schema edit in place of a silent baseline (5);
  per-target freshness and episodes, and `ends` gated on coverage (6); an
  explicit rule order for failure, account and `unchanged` (7); keeping
  the card-submission route, which box-local schemas can use (8); the
  fuller retirement inventory (9); exit codes that keep a handled site
  failure out of schedule health (10); pruning the store from implicit
  attachment listing and a reader helper so views do not name the file
  (11); a strict repair rule (12); relationship-graded audits, a build
  eval that runs the watch and observes notices, example 19 moved to
  worked, and fresh held-out cases written by the reviewer (13); first
  first chunks revised (14).
- **Round 2** (same reviewer, verification): finding 3, 4, 8 and 9
  resolved; the rest partly. Adopted from it: `unchanged` refreshes only
  the source's last-ok time; the schema check precedes every success
  path; watch position details forced by the carry's handling; sequence
  numbers survive a rebaseline; a notice that fails to send is retried;
  target status changes on the stream and a `responses` map; an `ended`
  change kind; a repair candidate in its own directory; corrections to
  stale wording. Not done: history that stays readable across a schema
  change (open question 5).
- **Declined:** deferring the dashboard row and the history commands out
  of the plan. They stay in scope and move after the first milestone.
- **Left to the boxholder:** open questions 2 to 6.
