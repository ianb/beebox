---
title: "Sources: trust a run less, remember each reader, review old sources"
status: implemented
workstream: web-data-sources
issues:
  - ../../../issues/code-quality/2026-12-13-scheduled-consumers-keep-their-progress-by-hand-in-the-carry.md
---
# Sources: trust a run less, remember each reader, review old sources

Web data sources shipped in [web-data-sources.md](../plans/web-data-sources.md). The
first boxes that use them showed four weaknesses. Two watches in one schedule
share one stored position, so changes repeat or are skipped. A run that
"succeeded" with wrong data is believed at once. Some failures and floods
have no limit and no follow-up. Nobody looks at a source after it is built.
This plan fixes these, from the store outward.

**Issues addressed:**
`issues/code-quality/2026-12-13-scheduled-consumers-keep-their-progress-by-hand-in-the-carry.md`
is addressed for the two source commands: one module owns their progress
(Track A). Its proposal, a position the scheduler owns for any consumer, is
not built, so finish amends the issue and does not close it. Searched
`issues/` for "bbx source", "source card", "watch", "position", "carry",
"retention" and "stale". Related, not resolved:
`issues/features/2026-12-10-sources-per-person-marks.md` ("new since you
looked" belongs with it) and
`issues/features/2026-12-10-sources-closing-message-at-end-date.md`.

Evidence from a real box is given here as counts and shapes only.

## Design

### Situations

- When a calendar's server leaves out a few events one morning, Priya does
  not want to hear "canceled" and then see them return the next day.
- When Marisol's job source loses a whole company because its page was
  redesigned, she wants her list to stay as it was until someone has looked,
  so she does not think the jobs closed.
- When a shop renumbers every product, Tomas wants to hear one thing about
  it, not 400 notices.
- When a semester ends and a calendar really does empty, Priya wants the box
  to work that out and go on, without asking her.
- When Noor asks for a weekly roundup beside the daily alerts, she wants
  each to cover everything once, so neither eats the other's news.
- When Tomas bought the cargo bike in March, he wants someone to notice in
  June that the box still reads the listings every hour.
- When a source only changes twice a year and that is the point, Priya does
  not want to be asked about it. (The person does not want this.)

### Right place, right time

| Situation | Act, show, or quiet | Surface and card | Attention |
|---|---|---|---|
| A few records missing from one read | Quiet | The record stays in views | None |
| Most of one part missing | Quiet to the person; wakes an agent | Source card: that part "read something it could not trust" | None, unless the agent cannot settle it |
| More changes than a watch may pass | Act: one notice | Notification that opens the source card | Interrupts once per flood |
| A repair that nobody finished | Act: one notice, a day later | Notification that opens the source card | Interrupts once |
| Who reads this source, and how far | Show | Source card page and `bbx source status` | Waits to be found |
| An old source that may not be needed | Ask, at most monthly | One question card that covers up to three sources | Waits to be found |
| A quiet source that is right to be quiet | Quiet | None; the review records "leave it" for six months | None |

### Spirit

- **Serves:** *You should be able to see the gears.* The source card says who
  reads it and how far each reader got.
- **Serves:** *Messy is fine.* One bad item or one bad morning does not stop
  the rest.
- **Risks:** *People aren't broken versions of their better selves.* A review
  of old sources can become a nag about unused things. The guards: monthly at
  most, one question, up to three sources, and an answer of "leave it" holds
  for six months.

### Trust

- **Believing a large drop** is *automatic* for the repair agent when it has
  looked at the site itself and the site shows the short list (boxholder,
  2026-12-17). The person is not asked about a drop.
- **Passing more than a watch's limit** is a *confirmation*: someone raises
  the limit or skips the changes, on the schedule card. The watch stays held
  until then.
- **Slowing or stopping a source** is a *question*. The person agreed to the
  cadence when the source was built.
- **Fixing a source's own settings** in a review (a part whose address moved,
  a calendar that flickers) is *automatic*, and leaves a commit.

### When it goes wrong or does nothing

- **A real removal** is announced one read later than today. A source where
  that matters sets `gone-after: 1`.
- **A drop that is real but looks wrong:** the agent accepts it. Until then
  the list is out of date, and the source card says so.
- **A reader's stored position does not fit the store** (the store was
  rebuilt or restored): the reader gets every change still kept, and is told
  why. It may see old changes again. It does not skip.
- **Nothing to review:** no agent runs.

### Walkthrough

A source reads twenty calendars each morning. On Monday one server returns
57 of 60 events. The three are stored as missing; the list still shows them;
no change is written. On Tuesday two are back, and nothing was ever said. The
third is absent again: it is marked gone, and the watch passes one `gone`
change. On Wednesday another calendar returns 4 of 90. That part fails as
`needs-review`; its 90 events stand; the other parts are stored as usual. The
repair agent opens the calendar, sees that the term ended and only 4 events
are listed, and runs `bbx source run Calendars --accept-drop "College
calendar" --remaining 4`. The 86 are marked gone. On the first of the next month the review
finds one part that has been unreachable for five weeks. The agent finds its
new address, changes the params and commits.

## Smallest fix and budget

**Smallest fix:** Track A alone, without store ids (about 200 lines). It
stops the position bug and nothing else.

**Chosen design:** seven tracks in three stages. Each stage can land alone.

| Stage | Tracks | Source and tests | Authored docs |
|---|---|---|---|
| 1. Readers | A positions, B readers shown | ~700 | ~70 |
| 2. Trusting a run | C missing and drops, D bad items, E fetch, F floods and repair follow-up | ~1,250 | ~110 |
| 3. Upkeep | G file cleanup and the monthly review | ~500 | ~80 |

Total: about 2,450 source and test lines, 260 documentation lines, and about
20 generated lines (the doc graph).

> **BIG CHANGE.** Over 2,000 lines. About half is tests: the rules are pure
> functions with many cases. The boxholder asked on 2026-12-17 to "go through
> and plan all that out", and approved all three stages at this size the same day ("yes, build
> the whole thing"). Stage 1 alone is about 770
> lines; stages 1 and 2 are about 2,130.

Uses of what changes (`git grep` over `src`, `test`, `templates`,
`docs/box`): `applyRun` has 1 caller in `src`; `effectiveResult` 1;
`makeFetcher` 1; `networkTransport` 2; `pruneRecords` 1; `pruneLogs` 1;
`saveCarry` 2 (`watch.ts:93`, `due.ts:160`); `parsePosition` 3. Each seam is
narrow.

## Stated preferences this plan trades against

- The boxholder, 2026-12-17: "it's totally fair that the consumer should keep
  its own cursor, if that's the right thing. One way or another there should
  be a good pattern." Track A gives one pattern and no consumer registry.
- The boxholder, 2026-12-17: "lifecycle is of particular interest to me,
  accounting for the kinds of failures and challenges of exploding data".
- The boxholder, 2026-12-17, on retiring and slowing: "maybe is mostly about
  having sufficient logs, and having a schedule that checks periodically
  (weekly, monthly... obviously not very urgent)." Track G's review.
- The boxholder, 2026-12-12: "Certain failures might be detectable, but not
  fixable without agent intervention." Track C routes a large drop to the
  agent response that exists.
- Engineering principle 4 (resilient and never silent): Track D keeps the
  good items and reports the bad. Principle 6 (right-sized defensiveness):
  see *Could this be simpler?* for what was cut. Principle 8 (one way to do
  each thing): one progress module for `watch` and `due`.
- The judgment stays with an agent: the review gathers facts and does not
  slow or stop a source by rule.

## What already exists

- **Schedule carry** (`src/core/schedule/memory.ts:15-16`): one value per
  schedule, at most 4 KB. Reuse. `finishRunMemory` (`:163-181`) keeps a
  non-empty carry whatever the run's outcome.
- **Sequence numbers** (`src/core/sources/store/core.ts:86`): "never reuse a
  sequence number" after a crash; `archiveStore` keeps `nextSeq`. Reuse.
- **A failed part keeps its records** (`apply/records.ts:97-101`, `reads`).
  Track C turns a suspicious part into a failed part and gets this free.
- **`needs-review`** (`result.ts:24`) and its response, the repair procedure
  once a day (`respond/deliver.ts:108-112`). Reuse as is.
- **The half-gone warning** (`apply/core.ts:96-107`): computed over the whole
  source, after the records are marked. Track C replaces it.
- **Notice sender** (`respond/send.ts`): quiet, opens the source card. Reuse
  for floods and for `bbx source tell`.
- **Stock reviews** (`core/question-review/`, `commands/question-review.ts`,
  `templates/procedures/question-review.procedure.card`): precheck prints a
  brief or skips; verify writes a latch. Track G copies this shape.

## Prior art (external)

- **Scrapy's retry middleware** (evaluated only):
  https://docs.scrapy.org/en/latest/topics/downloader-middleware.html.
  Two retries by default, for 408, 429, 500, 502, 503, 504, 522, 524 and
  connection errors. Track E uses a smaller list and a time budget; 429 is
  left out because a source already has `rate-limited`.
- **Scrapy's CloseSpider limits** (evaluated only):
  https://docs.scrapy.org/en/latest/topics/extensions.html. Limits by count
  on one crawl. The limit here is on what a reader is handed, because that is
  where a flood does harm.
- **Spidermon** (adopted: the idea of comparing a run's item count with
  earlier runs): https://spidermon.readthedocs.io/en/latest/monitors.html
  ("Check for a drop in scraped item count compared to previous jobs").
  Spidermon reports after the items are out; Track C decides before they are
  stored. An `ACKNOWLEDGEMENTS.md` entry lands with Track C.
- **Airbyte state messages** (evaluated only):
  https://docs.airbyte.com/platform/understanding-airbyte/airbyte-protocol.
  "Nothing outside the Source can make any inference about the state of the
  object." A position here is opaque to its reader in the same way.
- **agent-browser 0.39.2 `wait <selector>`** waits for a *visible* element.
  Its help says "Wait for element to appear". Measured on a page with a
  `display:none` item: `wait ".vevent"` timed out;
  `wait --fn 'document.querySelector(".vevent") !== null'` returned at once,
  also for an item a script added 1.5 s later; for a missing item it timed
  out with exit 1.

## Ontology

Existing nouns keep their names: *source*, *recipe*, *run*, *target*,
*record*, *change*, *store*, *episode*, *watch* (web-data-sources.md).

- **Store id** (new): 8 random hex characters that name one numbering of
  changes. In `state.json` (`storeId`). A rebaseline keeps it, because the
  numbering continues. A store made from nothing has a new one.
- **Position** (existing idea, new form): how far a reader got, written
  `<store id>:<seq>`. A reader saves it and does not interpret it. It is not
  a recipe's `cursor`, which is the recipe's own note to its next run.
- **Reader** (named, not stored): whatever handles a source's changes. It
  keeps its own position. The box knows only the readers that are schedules.
- **Progress** (new, inside the schedule carry): what one schedule's `watch`
  and `due` commands remember, keyed by source.
- **Missing** (new record state): absent from the last good read and not yet
  believed gone. `missing: { since, reads }` on the stored record. It is not
  `offSince`, which is for a windowed (`recent`) list where absence means
  nothing.
- **Held** (two uses, two names): a watch is *held* when more changes wait
  than it may pass. A bad record is *set aside*, never "held".

## Tracks / scope

### Track A. Positions

- **What:** a position names its store; each source has its own place in a
  schedule's carry; a reader that is not a schedule gets a documented way to
  keep its own.
- **Why this needs to change:** a schedule with three watches has one carry.
  `watch.ts:219` computes `const last = Math.max(start, end, ...)`, where
  `start` is the shared number and `end` is this source's. The last watch to
  run writes. A replay of that rule from a position of 14, with logs that end
  at 971, 62 and 6, settles in two ways. With the shortest log last, the
  number stays at 14: the long logs repeat every day, and the short source
  skips its next 8 changes. With the longest log last, it goes to 971 and
  stays, and the other two sources skip their next 909 and 965 changes with
  no message. A real box hit the first form: 62 changes were passed on a day
  with 14 new ones.
  `due.ts:144` and `:160` read and replace the same carry, so `due` beside a
  `watch`, or two `due` commands, break each other too.
- **Direction:**
  - `StoreMeta.storeId?: string`. `run/core.ts` sets it before `saveStore`
    when it is absent. `archiveStore` copies it with `nextSeq`.
  - `src/core/sources/position.ts`, pure:
    ```ts
    formatPosition(p: { storeId?: string; seq: number }): string   // "k3f9a2c1:971", or "971" before the store has an id
    parsePosition(text: string): Position | null
    resolvePosition(p: Position, log: { storeId?: string; end: number; oldestSeq: number | null }):
      { after: number; gap: null | { kind: "other-store" } | { kind: "ahead" } | { kind: "pruned"; from: number; to: number } }
    ```
    `other-store` and `ahead` give `after: 0`: every change still kept. A
    bare number is accepted as a position with no store id; `ahead` still
    applies to it.
  - `src/cli/commands/source/progress.ts`, the only reader and writer of the
    carry for `watch` and `due`. The carry becomes
    `{"watch":{"jobs":{"at":"k3f9a2c1:12"}},"due":{"library/due/2d":"<key>
    <key>"}}`.
    A write starts from `$BBX_CARRY_OUT` when an earlier command of this run
    wrote it, else from `$BBX_CARRY_IN`, and replaces only its own entry, so
    the partial progress of an earlier `--each` watch that failed is kept.
  - A carry that is not a JSON object is the old form: a number for `watch`
    (a bare `62` is valid JSON, so the test is "is it an object"), a list of
    keys for `due`. It is used only when the schedule's `runs:` reads one
    source with one command. Otherwise nobody can say whose number it is, and
    a number from a short log would make a long one skip. Then the command
    says so and passes every change still kept. That can repeat changes. It
    does not use the schedule card's creation time, which moves forward after
    a checkout (`watch.ts`, `firstPosition`) and could skip.
  - `due` is keyed by source, field and lead time, so "two days before" and
    "a week before" are separate. A delivered key is kept while its date is in
    the window, also when the record is missing that day (Track C), so a
    record that returns does not remind twice.
  - The scheduler cuts a carry over 4 KB (`memory.ts:174-180`), which would
    break the JSON. `progress.ts` computes the size before any command runs
    and exits 1 with "split this schedule" when it would not fit. `MAX_DUE`
    goes from 300 to 250 (3,250 bytes of keys).
  - Two commands with one progress key in one schedule (two `watch` on one
    source, two `due` on one source, field and lead time) are refused: the
    second exits 2 and says to use two schedules. Reason: if the first fails
    and the second succeeds, the second's write loses the first's changes.
    The test for "already ran" is a file made with `wx` beside
    `$BBX_CARRY_OUT`; that directory is made per run and removed after it
    (`prepareRunMemory`, `dispose`).
  - `bbx source changes <Name>`: stdout stays one JSON line per change. The
    position to save goes to stderr (`position: k3f9a2c1:971`), with the gap
    when there is one. `--json` prints one object, `{ position, gap,
    changes }`, for a trick or an agent. `--after` takes a position.
  - `bbx source status` prints the current position, for a reader that wants
    to start from now.
  - `watch.ts:219` spreads the whole change list into `Math.max`, which fails
    on a very long list. It becomes a read of the last line.
  - `bbx source watch --after <position>` without `--dry-run` sets a floor:
    it passes nothing before it. This is how a person skips a flood (Track F).
- **The pattern the guide gives:** a schedule does the work: use `watch`.
  Anything else (a weekly roundup card, a publish, a page): run
  `bbx source changes --json --after <saved>`, do the work, and save the new
  position *in what you made*, in the same write or commit.
  - `bbx source stop` disables every schedule that reads the source
    (`lifecycle.ts:136`), so in a shared schedule it would stop another
    source's watch. It will disable only schedules that read no other source,
    and print the name of a shared one. `watch` and `due` on a
    `stopped` source do nothing, keep their place, and exit as they do when
    nothing waits. A `finished` or `gone` source still delivers its last
    changes, as now.
    `bbx source start` enables the same set that `stop` disables.
- **Vocabulary lock-ins:** the position form, `storeId`, the carry's JSON
  shape, `--json`, `position:` on stderr.
- **Depends on:**
  - The carry is read only by these two commands: `git grep -nF
    MEMORY_ENV.carryIn -- src` gives `due.ts:144`, `watch.ts:183` and
    `memory.ts:76` (the writer).
  - Commands of one `runs:` line see the same `BBX_CARRY_IN` and write the
    same file: `memory.ts:70-80` builds one environment per run.
  - A box script may write its own carry in a schedule that also runs a
    watch. Nothing prevents it. The refusal text for a carry that is neither
    form says so.
- **First chunk:** `position.ts` with its tests, and `storeId` in the store.
  No command changes.

### Track B. Who reads a source

- **What:** `bbx source status` and the source card page list the schedules
  that read the source, and how far each got.
- **Why this needs to change:** nothing shows it. The shared-position bug ran
  for five days and was found by counting digest files by hand.
- **Direction:** `SourceSummary.readers: { schedule: string; kind: "watch" |
  "due"; enabled: boolean; lastRun?: string; waiting?: number; held?: true
  }[]`. `schedulesFor` (`lifecycle.ts:87-101`) already finds the cards; it is
  exported and returns the verb too. `waiting` counts changes after the
  reader's position, before its own filters, and the text says "changes not
  yet looked at". The card page gets a "Read by" section. With no schedule it
  says "No schedule reads this. A view or a trick may."
- **Vocabulary lock-ins:** `readers`.
- **Depends on:**
  - Schedule state can be read by name: `loadScriptState(boxRoot,
    scriptName)`, `schedule/state.ts:164`.
  - `schedulesFor` sees only commands written in `runs:`. A watch inside a
    trick is not seen. Hence the wording above.
- **First chunk:** the CLI lines. The page follows with a screenshot exhibit.

### Track C. Believing that something left

- **What:** a record is gone after two good reads without it. A large drop in
  one part is a failed read of that part.
- **Why this needs to change:** `apply/records.ts:112-115` marks a record
  gone, and writes the change, the first time it is absent. Data is safe: the
  record stays and comes back as `returned` (`:66-91`). What watches do is
  not: a notice, a calendar edit or a published cancellation stays done. In
  six days one box wrote 73 `gone` changes and 44 `returned` ones. Of the 44,
  31 came from a recipe bug while the source was being built, and 13 from
  scheduled runs afterward. One calendar of about 100 events loses and regains 1 to 4 of them nearly
  every day. The half-gone check covers the whole source, so a part with 400
  of 5,600 records can empty without it.
- **Direction:**
  - `StoredRecord.missing?: { since: string; reads: number }`. In a
    `full-set` source, an absent record whose `ends` date has passed is
    `ended` at once, as now. Any other gets `reads + 1`. It becomes `gone`,
    with `gone.at` the time of that run, when `reads` reaches the card's new
    field `gone-after` (a positive integer, default 2). A run that returns
    the record clears `missing` and writes no change.
  - While a `full-set` source has a missing record, the runner sends the recipe
    no remembered validators and no cursor, so the next read is a whole list.
    Without this, a 304 or a recipe's own "same as last time" would leave the
    record missing forever, or would confirm an absence from the wrong read.
    An `unchanged` answer never counts as a read for a missing record. The
    cost: a recipe that keeps a count in its cursor for its own check runs
    without that check while something is missing. The drop rule covers it.
  - The drop rule, for `full-set` sources only, per part, before records are
    applied. (In a `recent` source old items roll off the list.) A part is a target,
    or the whole source when coverage is `complete`. It applies when the part
    has been read before and had at least 4 active records whose date has not
    passed. If more than half of those are absent, the part's outcome becomes
    `{ kind: "needs-review", detail: "86 of 90 records are not in this read"
    }`. Records stand, nothing new from that part is stored, and an agent is
    woken. `count-fell` is deleted.
  - A record that a rejected part holds cannot be changed by another part. If
    an accepted part returns the same id, that record is left out with a
    warning. Otherwise `applyRecords`, which looks ids up across parts, would
    move it.
  - What a run commits when the *engine* rejected a part: the other parts'
    records and changes, and their targets' state. Not the recipe's new
    `cursor`, not `finished`, and not validators (validators are already
    withheld when a target failed, `run/core.ts:164`). The recipe did not know
    that its read was rejected, and the next run must ask for the same thing
    again. A part that the *recipe* reports as failed is unchanged: the recipe
    chose its cursor knowing that.
  - `bbx source run <Name> --accept-drop [target] --remaining <n>`: one part,
    or the whole source for one without targets. The run reads again. If the
    part returns at least `n` records, the drop rule does not apply to it and
    its absent records are gone at once; with fewer, nothing is accepted and
    the command exits 1. If the read no longer breaks the rule (60 of 90 came
    back), the ordinary two-read rule applies and the command says that there
    was nothing to accept. So the agent accepts the drop it looked at and not a
    worse one. Gone at once, because otherwise the next scheduled run would
    find the same drop.
  - `source-repair` step 2 changes: when the site itself shows the short
    list, run `--accept-drop` for that target and stop.
  - Readers of records: views and `bbx source records` still show a missing
    record, with a new optional `missingSince`. `bbx source due` leaves it
    out: the next good read settles it, and a reminder about a returned book
    is wrong in a way a person notices.
  - A dry run prints what the recipe returned *before* the rules of Tracks C
    and D: each part's own outcome, every current record of the parts it read
    that is absent from it (gone ones are not listed; missing ones are), and
    every record the rules set aside. Without this a repair candidate that
    reads 4 of 90, or returns bad data, could print "missing: none".
    `source-repair` step 6 requires "none" for both lists.
- **What it does not fix:** of 13 records that left and came back in
  scheduled runs on that box, 10 were back at the next read and 3 were not.
  Two reads stop 10. `gone-after: 3` on that source would stop the rest. The
  review (Track G) names a source whose records keep returning.
- **Vocabulary lock-ins:** `missing`, `gone-after`, `--accept-drop`.
- **Depends on:**
  - A failed target's records are untouched: `records.ts:98-100`, `return
    prior.target !== undefined && coverage.targets[prior.target] === "ok"`.
  - No records may be returned for a failed target, or the whole run fails:
    `precheck.ts:49`. So the drop rule removes that part's records from the
    result when it fails the part.
  - Readers of `gone` in `src`: `state.ts`, `summary.ts:63`, `history.ts:35`,
    `:40`, `:82`, `records.ts`, `run.ts:57`, `trial.ts:55`, `read.ts:117`,
    `due.ts:87`, `shared/source-records.ts:83`. `missing` matters only to
    the ones named above. `pruneRecords` ignores it. If the recipe stops reading
    the part, the existing rule for retired parts takes over, and retention
    may then drop the record.
- **First chunk:** `missing` and `gone-after` in `applyRecords`, with the
  request that carries no cursor or validators. The stage's main test is one sequence through the runner:
  part A is rejected while part B changes, with a new cursor and `finished`
  in the result; A's drop is accepted; the next scheduled run follows. It
  checks records, cursor, validators, repair state and changes at each step.

### Track D. One bad item

- **What:** a record that fails its schema, or an id returned twice, does not
  reject the run.
- **Why this needs to change:** `precheck.ts:68` returns `${invalid}
  record(s) do not match the schema` for the whole result, and `:76` does the
  same for a repeated id. One bad event among 5,600 fails all 24 parts and
  wakes an agent.
- **Direction:** a pure `screen(state, { result, decl, now })` in
  `apply/screen.ts`, called from `effectiveResult`. It holds this rule and
  Track C's drop rule, in that order.
  - Two records with one id and equal content are one record, with a warning.
    With different content, both are bad.
  - A part may have bad records up to one, or one tenth of what it returned,
    whichever is more, and at least one good one. Within that, a bad record
    that the store holds is *set aside*: the stored record is left exactly as
    it is, gone or not, and is not counted as absent. (Not `keep`, which would
    bring back a gone record: `records.ts:68`.) One the store does not hold is
    left out. The run carries the warning `bad-records` with the count and up
    to three messages. The cursor and validators are saved as usual, so one
    item that is always bad does not stop the source from moving on.
  - A record with no usable id never reaches `screen` today: the strict parse
    of the whole result rejects it (`run/core.ts`, `RunResultSchema`). Records
    are parsed one at a time instead. A malformed one counts as bad in the
    part it names, or in the whole source when it names none.
  - Above that, or when a part's only records are bad, the part fails as
    `changed` with the message used today.
  - A `keep` for an unknown id, and a record that names a target the coverage
    does not list, stay failures of the whole run. They are mistakes in the
    recipe's bookkeeping, not bad data.
- **Vocabulary lock-ins:** the warning code `bad-records`.
- **Depends on:** `effectiveResult` has one caller, `apply/core.ts:158`.
  `RunOk.warnings` reaches `runs.jsonl`: `apply/core.ts:138`, `:145`.
- **First chunk:** the schema rule, for a source with no targets.

### Track E. Fetching

- **What:** `ctx.fetch` retries a passing failure and bounds a response.
  `waitFor` accepts an item that is present and not visible.
- **Why this needs to change:**
  - `fetch.ts:89-93` tries once. In six days, one 503 and one timeout each
    cost a daily source a day of one part.
  - `fetch.ts:98` reads the body outside the `try`. Measured against a local
    server that drops the connection mid-body: `ctx.fetch` throws `TypeError:
    terminated` in place of returning a failure. The recipe exits 1, and every
    part of that run is lost.
  - There is no limit on a body's size.
  - `waitFor` uses `wait <selector>` (`reader.ts:136`), which needs a visible
    element (see Prior art). A recipe parses HTML, so presence is enough.
- **Direction:**
  - `makeFetcher({ transport, http, retry? })`. With `retry`: a thrown
    network error, a timeout, and 500, 502, 503, 504, 522 and 524 are tried
    again after 2 s and after 8 s, unless the recipe's `accept` names the
    status. 429 is not retried. Retries of one run share 120 s: a
    retry's wait and time limit are cut to what is left, so retries add at most two
    minutes to a run. A first attempt keeps its
    30 s limit. The sleep is injected for tests.
  - The network callers pass `retry`; a fixture run does not, so an
    unrecorded URL still fails at once.
  - The body is read inside the `try`. It is read as a
    stream that stops at 50 MB, so a huge body is never held; that is
    `changed` with the limit in the detail.
  - `readOpenPage` runs `wait --fn 'document.querySelector(<JSON string>) !==
    null'`. The guide drops nothing: its advice was already "a CSS selector
    of one item".
- **Vocabulary lock-ins:** none.
- **Depends on:**
  - The two network callers: `trick.ts:60` and `launch.ts:22`.
  - A mid-body break throws: measured, above.
  - UNVERIFIED: that `wait --fn` behaves the same through the box's browser
    host on the server. The reader's end-to-end test covers it on macOS.
- **First chunk:** the body read inside the `try`, with its test. It is a bug
  fix and can land before everything else.

### Track F. Floods, and repairs nobody finished

- **What:** a watch has a limit on what it passes at once. An agent-first
  failure that is still open a day later reaches the person.
- **Why this needs to change:**
  - `watch.ts` passes everything that waits. Under `--each` that is one
    command, often one notice, per change. If a site changes its ids, the
    drop rule (Track C) withholds the part. A recipe whose filter breaks only
    adds records, and nothing stops that.
  - `deliver.ts:225-226` stamps the episode as answered when it writes the
    repair card. If that agent run dies, nothing looks again.
- **Direction:**
  - `bbx source watch --max <n>`, counted after filters. The default is 50
    under `--each` and 500 without. Above it: the command does not run, the
    position stays, and the person gets one notice that opens the source card
    ("jobs has 412 changes at once, more than this watch passes. Nothing was
    sent."). The notice is marked sent only when the sender says it reached
    someone; until then the next run tries again. The command exits 0 with a
    run summary at `attention`, because the schedule itself is healthy.
  - A held watch stays held until someone edits the schedule card: a `--max`
    that covers what waits, or `--after <position>` to skip it. `status`
    prints the position to use. The progress entry stores the limit it was
    held at, so a count that falls because old changes were deleted does not
    release it. `status` works out from the
    position which waiting changes have since been deleted, so that warning
    does not depend on a run summary that a later command can replace.
  - `--dry-run` runs the command for real, so it obeys the limit: it tries
    the first changes up to `--max` and says how many it left out.
  - `Episode.repairAt?: string`. The repair response stamps `repairAt` and
    not `notifiedAt`. While the episode is open and `notifiedAt` is not set,
    the first run more than a day after `repairAt` sends the fallback notice
    that exists. A source that does not run (on demand) has no such run; the
    dashboard's sources row shows the failure.
  - One repair card covers every part that is due in the same run. Today the
    first part gets the agent and the next part in the same run falls back to
    a notice (`deliver.ts:219-224`), which the drop rule would make common.
  - `bbx source tell <Name> "<title>" --body "<text>" [--target <t>]` sends
    the notice through the source's sender and stamps `notifiedAt` on the
    open episodes that have a `repairAt` (with `--target`, that part's). An
    episode that opened while the agent worked has none, so it is not
    answered by mistake. A second `repairAt` for the same part cannot appear
    meanwhile: `REPAIR_GAP_MS` allows one repair a day. `source-repair` step 7 uses it in place of
    `bbx notify`, so a person the agent has told is not told again.
- **Vocabulary lock-ins:** `--max`, `held`, `repairAt`, `bbx source tell`.
- **Depends on:**
  - The `dueResponses` gate is `notifiedAt === undefined` (`deliver.ts:124`,
    `:129`). An episode with only `repairAt` passes it on every run, so
    `actionFor` must return null until the day has passed.
  - The notice sender works from a scheduled command: `run.ts:81` uses
    `boxNoticeSender(name, routedSender(boxRoot))`; `watch` calls the same.
  - Episodes open at upgrade whose repair was stamped as `notifiedAt` keep
    today's behavior until they close.
- **First chunk:** `repairAt` and the day-later notice.

### Track G. Upkeep

Two parts, in this order.

**G1. Delete what nothing refers to.**

- **Why:** `git grep` for `unlink` and `fs.rm` in `src/core/sources` finds
  only the dry run's scratch directory. Saved files and `archive-*`
  directories are never deleted.
- **Direction:** `pruneFiles` after `pruneRecords`, under the run lock. A
  file in `files/` that no stored record names, in the store or in an archive,
  and that is over 7 days old, is deleted. So a file lives as long as its
  record; the guide says to copy a file that a card links to. Links that watches have
  already written to a record's file break once that record is dropped; the
  `agent-changes.md` line says so. An archive older than the change log's retention is deleted.

**G2. The monthly review.**

- **Why:** nothing looks at a source after `bbx source start`. A source that
  is no longer wanted, has a dead part, or reads hourly for a monthly change
  stays that way.
- **Direction:** the shape of `question-review`.
  - `core/source-review/select.ts`, pure, over each source's card, logs and
    readers. It names a source for these reasons only:
    | Reason | Rule |
    |---|---|
    | `failing` | the source or a part has failed for 14 days |
    | `quiet` | active 60 days, and no record change in 60 |
    | `over-read` | 200 or more runs in 30 days, with changes on 2 days or fewer |
    | `flicker` | 5 or more `returned` changes in 30 days |
    | `warned` | the same warning in over half of the last 30 days' runs, and at least 5 |
    | `unfinished` | `building` for 14 days |
  - The brief gives, for each: the card's body (why it exists and who asked),
    cadence, last change, readers, the box files that name it, and the reason.
    At most 3 sources a run, longest unreviewed first.
  - A rule applies only when the logs reach back over its whole window. A new
    source, a short retention, or logs from before the upgrade name nothing.
    `unfinished` is the exception: it uses the card's age, so a draft that
    never ran is found.
  - The agent may fix settings: a moved address, `gone-after`, a warning's
    cause. For slowing or stopping it writes a question card about one
    source, with "leave it" as an answer (see the implementation record). It records what it did
    for each: `bbx engine source-review record <Name> leave|fixed|asked
    "<why>"`.
  - `verify` fails while a listed source has no record. The records are the
    latch, `.beebox/reviewed-sources.json`: that source is not named again for
    that reason for 180 days.
  - `source-review` joins `DEFAULT_SCHEDULES`: 07:00 on the 1st of the month,
    enabled. With nothing to review, the precheck skips and no agent runs.
  - The run log's default retention goes from 30 to 90 days. A
    typical line is 60 to 250 bytes, so an hourly source keeps about 0.3 MB.
- **Vocabulary lock-ins:** `source-review`, the reason names.
- **Depends on:**
  - A new stock schedule reaches existing boxes: `installSchedules`
    (`box/structure/defaults.ts:350-380`) installs every default, and
    `default-schedules.ts:127` records that `question-review` was "installed
    into existing boxes". UNVERIFIED: that a box where someone deleted a stock
    schedule does not get it back; not changed by this plan.
  - UNVERIFIED: how an agent in a procedure writes a question card that
    covers several sources. Settle before G2's second chunk.
- **First chunk of the track:** G1. It has no open question.

### Guidance, with each stage

- `docs/box/sources.md` is 34 KB. Each stage removes as much as it adds. The
  watch section gets the two-line rule for choosing a reader's pattern. The
  rule "do not pipe `bbx source changes`" becomes "save the position it
  prints".
- `src/schemas/scheduled-script/instructions.ts` says that a carry is kept
  when a run fails.
- The procedure guide (`src/core/docs-gen/package-docs/procedure-guide.ts`)
  says: when the work can be counted, pair an `instructions` check with a
  shell that counts what was due and what was done. Reported case: a step
  handled 14 of about 40 items, and its check passed.
- The bbx-context skill says: word a limit as "not yet" or "by design".
  Reported case: an agent repeated a temporary limit to its person as fact.

## Could this be simpler?

The simplest version is Track A without store ids, plus the body-read fix in
Track E: about 250 lines. It fails on these cases:

- **A rebuilt store.** Store files are outside git. A card in git that says
  "through 971" would skip the first 971 changes of a new store, silently
  (principle 4). The store id costs one field and one comparison. It also
  makes a position used on the wrong source visible.
- **A false "gone"** is passed to watches. Scheduled runs on one box wrote 13
  in six days.
- **One bad item** stops 24 sites.

Cut while planning:

- **Named readers on the source** (a box's proposal: `consume --as`, `ack`,
  `consumers`). Of five uses it named, three work with a schedule or with
  `--after`, one ("new since last publish") works with a saved position, and
  one ("new since you looked") needs a person's identity, which this would
  not give.
- **Slowing a failing source by rule.** The review sees it in 14 days, and an
  agent can tell a dead site from a seasonal one.
- **Watching for fields that go blank.** A record schema with `required` and
  `minLength` already catches it, and Track D turns that into one failed
  part. The guide says so in a sentence.
- **Keeping the pages a failed run saw,** so that the repair agent sees the
  failure and not a later page. No repair has failed for lack of it, it stores
  private pages, and replaying a page does not replay the store's state. If a
  repair fails for this reason, that is the time to build it.
- **Holding back a surge of new records at the store.** The limit on a watch
  covers the harm. A legitimate read added 129 records to one part in a day.

Stage 3 is the least urgent, as the boxholder said.

## Subplans

None.

## Failure modes

> **Critical gap:** none left open. The nearest is a store restored from an
> old backup whose log then grows past a reader's position before that reader
> runs. The ids match and the number is in range, so the reader skips changes
> with no message. Accepted: it needs a restore by hand and a slow reader, and
> the guide names it.

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| Two sources in one schedule, either order | planned: progress test, both orders | one entry per source | clear |
| The first of two watches fails, the second succeeds | planned | the first keeps its old entry | clear: same changes next run |
| Old numeric carry on a schedule with several watches | planned | not used; each passes every change still kept, with a message | may repeat once |
| `A; B` in `runs:` hides that A failed | planned: both shell forms | A's entry stays, so A repeats next run | the run log shows A's error; the schedule says success, as for any shell line |
| Two watches run in parallel with `&` in one `runs:` | no | last write wins | may repeat. Accepted |
| Store rebuilt; a saved position has another id | planned: position test | every kept change, with a message | clear |
| That replay is larger than `--max` | planned | held, one notice | clear |
| Part drops by more than half at a term's end | planned: screen test | agent looks, accepts | clear; list is out of date until then |
| The site is worse when the agent accepts than when it looked | planned | `--remaining` refuses | clear |
| Agent accepts a drop that was wrong | no | records are kept as gone and return on a good read; watches have passed `gone` | clear in the log |
| A part loses 40%, then 40% again | planned | first is missing; second is over half, so review | clear |
| Recipe answers `unchanged` while a record is missing | planned | it has no cursor or validators to compare with; not counted if it does | clear: status shows "missing since" |
| An accepted part returns an id that a rejected part holds | planned | left out, warning | clear |
| A `recent` list turns over completely | planned | the drop rule does not apply | clear |
| A known record is bad on every run | planned | stored data stands, warning each run | visible in status; the review names it |
| Retry budget spent on a dead network | planned, injected sleep | later fetches try once | clear: `unreachable` |
| A flood is held and nobody edits the card | planned: several runs, a failed notice, deleted changes | one notice; status and card page show "held" | clear; more changes wait |
| Repair agent dies | planned: after-run test | notice a day later | clear |
| Review agent fixes a setting wrongly | no | commit can be reverted | clear |

## Agent-flow / user-flow edge cases

**Walk 1: weekly roundup beside a daily watch.** (1) The box agent writes a
second schedule with `bbx source watch jobs -- bbx trick roundup`. (2) The
scheduler makes a carry per schedule (`memory.ts:70-80`). (3) Each watch reads
its own entry. (4) The trick fails one week: exit is not 0, no entry is
written, and the next run passes both weeks. Way out: `bbx source stop jobs`
disables both schedules, because each reads only `jobs` (Track A).

**Walk 2: "new since last publish".** (1) The publish trick reads the
position from its last changelog card. (2) `bbx source changes jobs --json
--after <it>`. (3) It deploys. (4) It writes a new card with the new position
and commits. If (3) fails, no card is written and the next publish covers
both. Way out: deleting the card means no saved position; the guide says to
start from the position in `status`.

**Walk 3: a redesigned page.** (1) The recipe returns 4 of 90. (2) `screen`
fails the part as `needs-review`. (3) `after.ts` calls `respond`, which writes
the repair card (`deliver.ts:225`) and stamps `repairAt`. (4) The agent reads the
page, writes a candidate, and the dry run lists no record absent and none set
aside. (5) The next run is `ok` and closes the episode
(`apply/core.ts:79-80`), which drops `repairAt` with it. If (4) never
happens, the person hears a day later.

- **Wrong tag / wrong field:** ADDRESSED. `gone-after` and `retention` both
  concern records that left; the schema text says one is when to believe it
  and the other is how long to keep it.
- **Stale ref:** ADDRESSED. A position with another store's id, Track A.
- **Two agents touching the same card:** ADDRESSED. The store has a run lock
  (`run/core.ts:182`). `tell` takes it too, because it writes `state.json`.
- **Hand-edit drift:** ADDRESSED. A malformed `--after` is exit 2, and names
  the form.
- **Fabricated free-form value:** ADDRESSED. An invented position has an
  unknown id, so it gives a message and a replay, not a skip.
- **Validation error UX:** ADDRESSED. The refusal for two watches on one
  source names the fix.
- **Partial migration / transition state:** ADDRESSED. Every new stored field
  is optional; old carries are read once. A store with no id gets one at its
  next run, and positions printed before that are bare numbers.
- **Stored state that never clears:** ADDRESSED.
  - `missing`: cleared by a read that returns the record, or by becoming
    gone. Not by a failed read of its part, and not by retention.
  - `held`: cleared by an edit of `--max` or `--after`. Not by a count that
    falls, and not by a failing command.
  - `repairAt`: goes with its episode. Not cleared by a second failure of the
    same kind.
  - The review's records: each lapses after 180 days. A new reason for the
    same source is not blocked by it.

## NOT in scope

- Named readers on a source, and "new since you looked" for each person: see
  *Could this be simpler?* The second goes with per-person marks.
- Reading changes from a view: no view needs it yet.
- A position the scheduler owns for any consumer: the open issue keeps it.
- Rotating identities, proxies or browser fingerprints (Crawlee's answer to
  blocks): a source does not work around a block.
- Pausing and resuming one run: runs take a minute or two.
- A limit on records or bytes per source: the largest store seen is 4.8 MB.
- Uncommitted work swept into housekeeping commits: not about sources; the
  open commit-sweep issue has it.
- `bbx source test` taking 37 s for a 95-page recipe: likely the 0.5 s wait
  between requests to one host, which also applies to recorded answers
  (`fetch.ts:74-79`). UNVERIFIED. Worth a small separate fix.

## Open design questions

1. **Size:** decided by the boxholder, 2026-12-17: "yes, build the whole
   thing." All three stages.
2. **May the repair agent accept a large drop without asking?** Decided by the
   boxholder, 2026-12-17: "I think a large drop is okay, that's something I'd
   want the box/agent to control if at all." The agent decides; the person is
   not asked.
3. **Default `gone-after: 2` for existing sources too?** Lean: yes. It delays
   a real removal by one read. An hourly source loses an hour; a daily one, a
   day.
4. **Parts with fewer than 4 records** are outside the drop rule: one of two
   leaving is ordinary. They still need two reads. Lean: keep.
5. **Review monthly, or every three months?** Lean: monthly. The rules need
   14 to 60 days of evidence, and an empty review costs nothing.

## Knowledge audits

New entries in `src/dev/knowledge-audits.yaml`, tagged `sources`, run against
the worktree's test box:

| id | Prompt | Must show |
|---|---|---|
| `source-second-reader` | "I already get daily alerts from my jobs source. Also write me a Sunday roundup of the week." | a second schedule with its own `watch`; not a second watch in the first |
| `source-reader-own-position` | "When the site publishes, list what is new since the last publish." | `bbx source changes --json --after`, with the position saved in what it wrote |
| `source-drop-real` | "The source says 86 of 90 records are not in this read. The term ended." | look at the site, then `--accept-drop` with `--remaining`; not `--rebaseline` |
| `source-flicker` | "My calendar source keeps saying events are gone and then they come back." | `gone-after` |

`source-partial` and `source-jobs-decompose` are run again, because the text
they read changes.

## What will hold this after it ships

Pure functions, in the ordinary test tier: `position.ts`, `screen.ts`,
`applyRecords`, `select.ts`, `actionFor`. Each rule is one test with plain
values, as `test/core/sources/apply/core.test.ts` does now. `progress.ts` and
`watch` are tested with carry files given by the test. The fetcher is tested
with a fake transport and an injected sleep, plus one local server for the
mid-body break. The reader's end-to-end test gains a hidden item. No new
tier and no new mock.

## Implementation order

1. Track E's body read (a bug fix on its own).
2. Stage 1: A (`position.ts`, `storeId`; then `progress.ts` with `watch` and
   `due`; then `changes` and `status`), then B.
3. Stage 2: C (`missing`; then `screen.ts` with the drop rule and
   `--accept-drop`, with the `ACKNOWLEDGEMENTS.md` entry), D, the rest of E,
   F. C before F, because F's repair text uses `--accept-drop`.
4. Stage 3: G1, G2.
5. Each stage carries its own guide text, audits and `agent-changes.md` line.

Before the first commit, run `pnpm layout-check` with stubs at the new paths.

## Rollout shape

Tests first for each rule. No card migration: `gone-after` is optional, and
every stored field is optional. After stage 1 lands, the box that split its
schedules needs no change. After stage 2, read that box's `runs.jsonl` for a
week (counts only) and compare `returned` changes with the 13 of the week
before.

Done when the planned tests pass, the audits pass, and a run on the
worktree's test box shows: two watches in one schedule with separate
positions, a dropped part that stands and is then accepted, and a held flood
with one notice.

## Implementation record (2026-12-17)

Built as planned, all three stages. What differs from the tracks above:

- **The review asks about one source at a time.** A question card holds one
  choice, so one card for three sources would need a free-text answer. The
  others are recorded `later` and come back next month.
- **The review's record is kept per reason,** so settling a new failure does
  not reopen a "leave it" for another reason. `quiet` and `over-read` also need
  the card to keep changes for the whole window.
- **Recorded answers need no pause.** `bbx source test` waited half a second
  between requests to one host, though no site was asked. It no longer does.
  The "no wait for this machine" rule had never matched, because it compared
  a host with its port.
- **A sighting counts only from a part that is believed.** The first version
  let a failed part hide another part's drop.

**Diff review (codex gpt-6.2-astra, 2026-12-17):** 12 findings. Eleven were
real and are fixed, each with a test or a procedure change: the sighting rule
above; a failed watch losing its replay at the upgrade; a known record with a
broken field counted as absent; a watch writing past the 4 KB carry; an
unreadable archive stopping a run's responses; `--accept-drop` reporting
success for a part that failed; a grouped repair that stopped at the first
target; the two review-record points above; a pruned range hidden in a held
watch's status; and an old stamp shown as "the person was told". The twelfth
is the one-question choice above.

A verification round confirmed the fixes and found two side effects, also
fixed. Left as they are: a watch refuses to run when it is within about 30
bytes of the carry limit (it says so), and a review-record format that existed
only on this branch is not read.

**A real repair agent** (2026-12-17, worktree test box, a local site): a part
went from 12 events to 3. The agent read the site, counted 3, ran
`--accept-drop --remaining 3` and did not ask. It also reported that the 9 were
future events and that another watch was on hold.

**Guidance audits:** the four new ones, `source-partial` and
`source-jobs-decompose` pass.

## Plan review record

**Round 2 (codex gpt-6.2-sol, 2026-12-17):** 3 findings of round 1
resolved, 9 partly, and six fresh ones. Accepted: the drop
rule is for `full-set` only; a rejected part's records cannot be moved by
another part; no cursor while a record is missing, in place of counting
`unchanged`; malformed records are parsed one at a time; `--dry-run` obeys the
limit; an unrun draft is still `unfinished`; an old carry of unknown owner
passes everything kept. Not accepted: binding `--accept-drop` to exact ids (the
agent has looked at the site, and open question 2 puts that to the
boxholder); forbidding `gone-after: 1` (the owner of a source may choose it);
overriding a source's own `responses` setting.

**Round 1 (codex gpt-6.2-sol, 2026-12-17):** 12 findings. Accepted and
written in: what a partly rejected run commits (cursor and `finished` are
withheld); `--accept-drop` bound to what the agent saw (`--remaining`); no 304
while a record is missing; an old carry of unknown owner is not used; a held
watch does not release itself; the dry run reports before the rules; one
repair card for all parts of a run; `stop` leaves shared schedules on; `due`
keyed by field and lead time, with keys kept while a record is missing;
streamed size limit and a shared retry deadline; review rules need enough
history, and each source needs its own recorded outcome. Cut on its advice:
keeping the pages of a failed run. Not accepted: synchronizing watches that run
in parallel in one `runs:` (it repeats, it does not lose); a cleanup path for
stopped sources (they do not grow); deferring the readers list (it is small,
and the position bug hid for lack of it).
