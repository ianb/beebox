---
title: "App cards: open full screen, home cards, zoned schedules, untrusted view text"
status: implemented
workstream: app-cards
issues:
  - ../../../issues/features/2026-12-29-app-cards-with-a-chat-attached.md
  - ../../../issues/features/2026-10-27-schedules-ignore-the-box-timezone.md
---
# App cards

A card can work as an app: a person goes to it for a purpose and uses the chat
second. This plan builds the five items the boxholder approved on 2026-12-29.
Four more items are decided in
[app-cards-decisions.design.md](app-cards-decisions.design.md).

**Issues addressed:** the app-cards issue, items 1 to 5. The time zone issue is
answered in part: a schedule can name a zone; the default for one that does
not is unchanged. Searched the queue for `full screen`, `focus`, `home`,
`arrival`, `timezone`, `role=alert`, `trick`, `Markdown`, `untrusted`.

## Design

### Situations

- When Priya asks "show me the message board", she wants the reader to fill
  the screen, so she can work through it.
- When Priya goes into the Message Board place on her laptop, she wants the
  reader, because reading is why she went there.
- When a notification names one message, Priya wants that message, not the
  front page.
- When Tomas is typing in the chat and the agent opens a card he only needs to
  glance at, he does not want the chat to disappear.
- When Priya flies to another time zone, she wants the 6:30 check to stay at
  6:30 at home.
- When a stranger's post contains a fake button, Priya does not want it to
  look like one of the box's.

### Right place, right time

| Situation | Act, show, or quiet | Surface and card | Attention |
|---|---|---|---|
| "Show me the board" | Show | The card, full screen | Interrupts: it covers the chat, because she asked |
| Going into the place | Show | The home card, beside the chat | The place's main content |
| A notification | Show | The card it names, or the home card beside the chat, never full screen | As now |
| A card to glance at | Show | Beside the chat, as now | Waits beside the chat |
| 6:30 check | Act | None | Background |
| A fake button | Show as text | The reader | None |

### Spirit

- **Serves:** "It should feel like a place". Going in shows the thing the
  place is for.
- **Risks:** the same section. A screen that rearranges itself is not a place
  you live in. Guard: full screen happens only when a link or the agent asks
  for it, a saved arrangement always wins, and one press goes back.

### Trust

Opening a card shows something and sends nothing. The agent guidance says full
screen is for a card the person asked to use. Untrusted text can show words,
images it names by link, and web links. It cannot act.

### When it goes wrong or does nothing

- The home card was deleted: arrival falls back as it does with no home card,
  and `bbx validate` reports the broken ref.
- The card is opened on a phone: it is already in front; nothing extra occurs.
- A bad zone name is refused when the card is saved.
- Card text shown without `trusted`: tags appear as plain text, so the view's
  author sees at once what to change.

### Walkthrough

1. Priya types "show me the message board".
2. The agent runs `bbx chat open "/_content/board/Board.board.card?full=1" --why "you asked for it"`.
3. Her browser opens the card full width. The reply records the open.
4. She works. "Back to split" brings the chat beside the card, with her
   half-typed message still there.
5. Tomorrow she picks the Message Board place. Her saved arrangement returns.
   In a new tab there is none, so the home card opens beside the chat.

## Smallest fix and budget

Smallest fix: a flag on the open command, a `home` field, `tz` passed to cron,
three CLI edits, and one new prop. The tracks below are close to that.

Estimate: source and tests 1,100 lines, authored docs 200, generated output 0.
Not a BIG CHANGE.

Spread: `openCard` is dispatched in 6 places (`git grep 'type: "openCard"' --
src/frontend/src`); only the reducer changes. `Markdown` from
`beebox/view-widgets` has 2 callers in this repo and none in the test box.

## Stated preferences this plan trades against

- Boxholder, on item 1: wanted "for sure". A bookmarkable link is welcome if
  it falls out of the same mechanism.
- Boxholder, on item 5: text is untrusted unless the caller says it is the
  box's own.
- "Minimize invented concepts": Track 1 adds one reserved link key and no
  command flag, route field, or event field.
- Boxholder decision, 2026-10-08: arrival on a phone opens no card. Kept.
- `docs/implemented-plans/front-door.md`, Track B: arrival at the box root
  opens the root page. Kept.

## What already exists

- Focused layout: `layout: { kind: "focus", pane }`
  (`src/frontend/src/components/chat/workspace/state-types.ts`), with controls
  to leave it. Reused.
- Reserved link keys `view`, `viewState`, `fragment`
  (`src/frontend/src/lib/view-url.ts`, `parseViewQuery`). Track 1 adds one.
- `resolvePrimeCard` (`src/core/landmark/intention.ts`) resolves an
  agent-written card ref safely. Reused for `home`.
- `isValidTimeZone` (`src/core/box/config.ts:229`) and `instantsForWallTime`
  (`src/cli/commands/remind/time.ts`). Moved to one shared module, then reused.
- `neutralizeIngestedMarkdown` (`src/shared/markdoc-config/ingest.ts`) escapes
  Markdoc tags and HTML in outside text. Reused.

## Prior art (external)

`cron-parser` 5.5.0 with `tz: "America/Chicago"`, run on 2026-12-29:

- `30 6 * * *` gives 11:30Z after the March change and 12:30Z before it. Right.
- `30 2 * * *` on the day the clocks skip 2:30 gives no run that day.
- `30 1 * * *` on the day 1:30 happens twice gives two runs, 06:30Z and 07:30Z.

`rrule` 2.8.1 is given wall-clock times written as UTC, and the results are
converted back; its own `TZID` support is not used. Evaluated only.

## Ontology

- **Full-screen open** (new link key `full=1`): a request made by one open. It
  is not stored on the tab. The stored state is the existing focused layout.
- **Home card** (new, `home.ref` on a landmark): the card that answers why a
  person goes into the place. It is not the intention, which is the next piece
  of work and changes often.
- **Schedule time zone** (new, `timezone` on a scheduled-script): the zone its
  clock times are written in. It is not the box's `timezone`.
- **Trusted text** (new prop `trusted` on the view `Markdown`): the caller
  states that the text is the box's own.

## Tracks / scope

### Track 1. Open a card full screen

- **What.** `?full=1` on a card link opens the card in the focused layout on a
  desktop. It works from `bbx chat open`, a chat link, and a bookmark.
- **Why.** `openCard` keeps the focused layout only if it was already on
  (`state-reducer.ts`), so nothing can ask for it.
- **Direction.** `ViewTarget` gains `full?: true`. `parseViewQuery` reads
  `full=1` and `serializeViewUrl` writes it, because a bookmark is serialized
  and parsed again before it is opened (`provider.tsx`, `routeNavigation`). The
  `openCard` reducer sets `layout: { kind: "focus", pane: destination }` when
  the viewport is desktop and `target.full` is set, and removes `full` before
  it stores or compares the target, so no saved state holds it. A phone ignores
  it. `OpenPlacement` gains `full-screen`, printed as `shown full screen: …`.
  Three readers change with it: `openForAgent`, `openOutcomeLine` in
  `src/cli/commands/chat/open.ts` (it maps any unknown placement to
  `beside-chat`), and `parseCardOpenResult`.
- **Vocabulary lock-ins.** The link key `full`; the words `shown full screen`.
- **Depends on.** All opens go through the `openCard` reducer: the 6 dispatch
  sites above. The server keeps the agent's query (`canonicalTarget`,
  `open-routes.ts`). No code reads a param named `full`
  (`git grep 'params.full'` over `src`: none). UNVERIFIED: whether a box view
  uses its own `full` param; it would stop receiving it.
- **First chunk.** `view-url.ts`, the reducer, and their tests.

### Track 2. A place names its home card

- **What.** `home: { ref }` on a landmark.
- **Direction.** Arrival opens, in order: the home card, the intention's card,
  the single entry-point card, the landmark page. Home comes first because it
  answers why the person came. The intention's line still shows above the chat
  with its own Open. A home ref may carry `?full=1`, so a place can open its
  app full screen; the payload keeps the query and `arriveAtPlace` parses it.
  At the box root arrival still opens the root page, and a `home` there gets a
  validation warning that says so. The place page lists the home card first, under its title.
- **Notifications.** A notification that opens a place's chat opens the home
  beside it, never full screen, so its message stays in view.
- **What arrival still does not do.** It never replaces a saved arrangement and
  does not run for a card link. On a phone it opens only the root's pending
  question, as now.
- **A ref that cannot open.** A missing card is the usual broken-ref warning. A
  folder, a file that is not a card, or a home on the box root is a
  `landmark-home` warning. The schema accepts them: a landmark that fails to
  parse would take the whole place away.
- **Depends on.** `arrivalTarget` (`payload.ts`) is the only producer of
  `arrival`; `arriveAtPlace` (`provider.tsx`) is the only consumer.
  `src/core/intention-review/verify/compare.ts` refuses changes outside
  `intention`, so a review cannot rewrite `home`.
- **Migration.** None. The field is optional and old cards mean what they did.
- **First chunk.** Schema, resolver, `arrivalTarget`, and their tests.

### Track 3. A schedule names a time zone

- **What.** `timezone: America/Chicago` on a scheduled-script card.
- **Direction.** One module, `src/shared/zoned-time.ts`, holds the wall-time
  helpers that `bbx remind` has now.
  - `cron`: pass `tz` to the parser in `due.ts` and `health.ts`.
  - `at`, `until` without an offset: read in the zone. As in `bbx remind`, a
    clock time that does not exist or happens twice is refused, with advice to
    add an offset. With an offset they are unchanged.
  - `rrule`: a card with `timezone` must give its own `DTSTART`, written as
    local time with no `Z` and no `TZID`. That gives the due check and the
    health check one start to count from; today each picks its own. Results are
    converted to instants; a repeat on a skipped time runs when the clocks jump.
  - The cadence text names the zone. `bbx source create` takes `--timezone`.
- **Cron near a clock change.** The parser gives no time on the day it is
  skipped and two on the day it repeats. The scheduler compares only the latest
  time with the last run, so a box that was busy past both runs once. The
  instructions advise a time outside 1:00 to 3:00.
- **Without the field.** Nothing changes. Using the box's zone by default would
  move existing schedules; that stays open in the time zone issue.
- **Depends on.** The parser is called with a card's cron in two places,
  `due.ts` and `health.ts` (`git grep CronExpressionParser -- src`, to be
  re-run at the start of the track).
- **First chunk.** The shared module and `cron`, with tests on both clock
  changes.

### Track 4. Command-line faults

| Fault | Reproduced | Fix |
|---|---|---|
| `bbx source run` exits 75 when nothing changed, and no help says so | Yes, 2026-12-29: a second run of an unchanged source exits 75, and the help does not mention it | Say so in `--help` and `sources.md`. The scheduler relies on 75, so the code stays |
| `bbx trick` prints its whole help after a deliberate non-zero exit | Yes, 2026-12-29, status 3 | One line: the status, and `bbx trick <name> --help` for usage. `runTrick` returns "did not start" apart from an exit status; today a spawn error reads as exit 1 |
| `bbx browser screenshot --card` calls any alert a view error | By a failing test, before the fix | Mark the app's own failure panels with `data-view-error`; report only those as `view error`. Report another alert as `notice shown by the view` |

A trick that did not start keeps its help output, because there the call itself
is usually wrong. Each fault is one commit with a test.

### Track 5. Text in a view is untrusted unless stated

- **What.** `<Markdown card={card} trusted>` renders as today. Without
  `trusted`, the text can only be read.
- **Direction.** Untrusted text goes through `neutralizeIngestedMarkdown`, then
  renders with no `basePath`, `sendsFrom`, `tags`, `components`, or todo
  positions. Without a `basePath`, the renderer does not turn `@file` lines
  into file lookups. Its `Link` keeps only `http`, `https` and `mailto` links
  and shows any other as its text. Its `Img` shows a web image as a link and
  anything else as its alt text, so a message cannot learn that it was read.
  Passing `tags` or `components` without `trusted` is a type error.
- **Scope.** The view widget only. The app's own uses of the shared renderer
  show the box's own text, or captured text already escaped when it was saved
  (`webpage/write.ts`, `pdf/write-card.ts`, `quick-capture/source.ts`).

| Caller | Text | Decision |
|---|---|---|
| `src/plugins/recipe/view.tsx:141` | Recipe card body | Trusted |
| `src/plugins/courseware/view.tsx:37` | Course card body | Trusted |
| Example in `src/core/views/doc/examples.ts:27` | Notes the box captured | Trusted, with a comment that says why: the box wrote these notes |
| Sample in `src/core/views/doc/files.ts:183` | A card's own body | Trusted, beside a sample of a message without it |
| Test box views (`recipe.tsx`, `todos.tsx`) | No use | None |
| Views in the boxholder's boxes | Not read; no access | The migration below |

- **Existing box views.** Until someone states trust, their card tags show as
  plain text. An agent-applied migration visits each `<Markdown>` in a box's
  views and decides who wrote the text: `trusted` for the box's own cards,
  nothing for captured pages, mail and messages. No script adds `trusted`,
  since a card's body can hold a clipped page. Precedent: `view-card-shape`.
  Built as `view-markdown-trust-2026-12`. Run on the test box with two sample
  views, it trusted the notes and split a mixed list by the note's source.
- **First chunk.** The widget, its types, and the two plugin callers together,
  so no commit leaves a plugin broken.

## Could this be simpler?

- **Track 1:** a `--full` flag alone. It needs a new field in the command, the
  route, the event, and the handler, and gives no link. The link key is smaller
  and gives both.
- **Track 3:** cron only. It fails on "every other Tuesday at 9", which needs
  an rrule and moves an hour twice a year today.
- **Track 5:** escape tags and HTML only. It leaves links into the box and
  embeds working, which the report names.

## Subplans

None to build. [app-cards-decisions.design.md](app-cards-decisions.design.md)
holds the four designs that wait for an answer; it does not block this plan.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| `full` is stored on the tab, so each later click fills the screen | Planned | Reducer strips it | Would be silent |
| The chat does not read `shown full screen`, so the open leaves no row | Planned: format and parse round trip | Same file | Would be silent |
| Home card deleted | Planned | Falls back; validation reports it | Clear |
| An rrule in a zone reads a UTC `DTSTART` as local | Planned | Refused at save | Clear |
| `due` and `health` disagree on the zone, so a run is called missed | Planned: one case through both | Both read the parsed card | Would be silent |
| Untrusted text escapes through a fence, a footnote, or a reference link | Planned: one case each | Escaping, then link and image rules | Would be silent |
| The migration's agent trusts text from outside | No | Its checklist lists each call and the reason | Clear in the checklist |

## Agent-flow / user-flow edge cases

**The way in, Track 1.** `bbx chat open` posts the target (`open.ts`). The
route checks the card and keeps the query (`open-routes.ts`). The tab acks,
resolves the target (`open-card-request-handler.ts`), and `openForAgent`
dispatches `openCard`. **The way out.** "Back to split" dispatches
`backToSplit`; browser Back restores the earlier entry.

**The way in, Track 2.** `landmarks.forDir` returns `arrival`; `arriveAtPlace`
opens it. **The way out.** Closing the card saves an arrangement with no cards,
so it does not come back in that tab.

- **Wrong field:** ADDRESSED. The landmark instructions put `home` and
  `intention.ref` side by side: why people come here, and what is next here.
- **Stale ref:** ADDRESSED, Track 2.
- **Two agents on one card:** no new shared writes.
- **Hand-edit drift:** `home: /path` as a bare string is refused, since
  `bbx mv` rewrites paths under `ref` keys only.
- **Fabricated value:** `trusted` can be added without thought. The docs say
  when it is wrong.
- **Validation message:** ADDRESSED, Track 3.
- **Transition:** ADDRESSED, Track 5 migration.
- **Stored state that never clears:** `full` is not stored.

## NOT in scope

- The four designs, until answered.
- Keyboard shortcuts, chat persistence, compaction, and the issue's "Reported,
  not decided" list.
- The box's time zone as the default for schedules: it would move existing
  schedules.
- Keeping `full=1` in the address after the open: the address then describes
  the saved arrangement, as it does for other cards.

## Open design questions

None inside a first chunk. The boxholder may want to change two choices stated
above: home before intention, and home opening beside the chat unless its ref
says `?full=1`.

## Knowledge audits

New `knows_directly` entries: opening a card full screen; `home` against
`intention.ref`; `timezone` on a schedule; `trusted` on `Markdown`. The
existing `bbx chat open` entry is updated.

## What will hold this after it ships

Unit tests on pure functions reach most of it: `parseViewQuery`, the reducer,
`arrivalTarget`, `isDue`, `findMissedOccurrence`, `parseCardOpenResult`, and
the rendered output of `Markdown`. The screenshot fault uses the existing
`test/core/browser/card-shot/` tests. No new test tier.

## Plan review

Codex gpt-6.2-sol, 2026-12-29, 12 findings. Changed here: the migration no
longer adds trust by itself; untrusted text loses its base path; `full`
survives serialization; a notification does not open a home full screen; zoned rules need
their own start; a trick that did not start is told apart. Not taken: shipping
cron alone. The boxholder asked that a schedule can name a zone, and requiring
`DTSTART` removes the problem the finding named.

## Code review

Codex gpt-6.2-sol, two rounds, 2026-12-29. Fixed: an outside link that reached
the box by its full address; the migration on a box with nothing to decide, or
with a renamed import; a refused schedule that left half a source; zoned runs out
of order around a clock change; a shared home card that hid a place's row. Left:
the Copy button on outside code blocks; `bbx mv` and inline `{ ref: … }` maps, and
a schedule file that already exists when a source is created (both older).

## Implementation order

1. Track 4, three commits. 2. Track 1. 3. Track 2, which uses Track 1's key.
4. Track 3. 5. Track 5, with its migration. Each track carries its docs, its
and agent instructions. A scheduled curator writes `docs/box/agent-changes.md`
after work lands.

## Rollout shape

Tests are written first in each track. Done when they pass, the test box shows
each behavior in a browser, one exhibit holds the pictures, and a Codex review
of the diff is adjudicated. No merge and no deploy without the boxholder.
