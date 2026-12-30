---
title: "App cards: four designs, decided"
status: draft
workstream: app-cards
issues:
  - ../../../issues/features/2026-12-29-app-cards-with-a-chat-attached.md
  - ../../../issues/features/2026-12-21-box-cannot-add-a-second-view-for-a-card-type.md
---
# App cards: four designs, decided

**Parent plan:** `app-cards.md` (the five approved tracks). The build plan is
`app-cards-decisions.subplan.md`. The
boxholder answered all four on 2026-12-29. Paths are under `beebox/`.

## Decisions

1. **Buttons: yes, called by the app's own page.** The boxholder: "We should be
   very careful though that it really is being called by the frontend! We don't
   want this to turn into an API!" Then, on a draft that refused agents: "the
   agent has to be able to test it! I just want to be careful this doesn't turn
   into something someone can use to break into boxes". The rules are under
   "Nobody outside may call".
2. **Schedules beside a chat: yes**, both parts.
3. **Choosing a view: yes, as state a link sets.** A link already carries the
   view (`ViewTarget.viewer`, from `?view=`) beside `viewState`. The work is to
   let that field name any of the box's views for the card. No new state.
4. **Guides recompile themselves, on the edit.** A check before each chat
   message is excessive, so there is none. The server already gets a
   `file-change` event for each edit; a guide's event compiles the guides.

An "app card" is a card whose view a person works through, with the chat
beside it. The example here is made up: Priya Marlowe keeps a reader over a
neighborhood message board. Each row has a "Mark read" button.

## Situations

- When Priya clears twelve messages over coffee, she wants "Mark read" to
  reach the board at once, so the board on her phone agrees.
- When Priya asks the chat to change how the reader groups messages, she
  wants the reader's five-minute check to keep running while the agent works.
- When the agent offers a new layout, Priya wants to see it beside the old
  one on her own data, so she can pick.
- When Priya tells the box "never show me lost-cat posts", she wants the next
  pass to follow that rule.
- When Priya only reads and presses nothing, she does not want the page to
  change anything.

## Right place, right time

| Situation | Act, show, or quiet | Surface and card | Attention |
|---|---|---|---|
| Mark read | Act on the press | The button in the reader's view | Waits to be found |
| Check during a chat | Act on schedule | None; the reader's data is newer | Background |
| Compare two layouts | Show | The view tabs on the same card, or two links | Waits to be found |
| A new rule | Act on the edit | None; the next agent reads the new rule | Background |

## 1. A view's button runs a box script

**Can a view already call the server? Yes.** A view runs in the app's own page
with the signed-in person's session, so it can `fetch` any route the person
can (`docs/security-report.md` §7c). It can write files, change cards, and
even start an enabled schedule through `scheduler.trigger`
(`src/webapp/trpc/routers/scheduler/router.ts:168`), which runs a box command
with no agent and returns the summary the job wrote, if it wrote one. No doc
offers that path to a view, and it takes no input for one call.

**What is missing** is a route that runs one named box script, passes it the
row that was pressed, returns its result, and records the press.

**Design.** The box already has named scripts: tricks. A trick opts in with
one more export beside `description` and `usage`:

```ts
export const views = ["board"]; // the views that may run this
```

A view calls `runTrick("board-mark-read", { id })`, a new view helper. It posts
to a new route. The server makes the checks below, runs the trick with the JSON as
its one argument, commits what it changed as `bbx trick` does, and returns the
JSON the trick printed, or its error text. An agent runs the same script with
`bbx trick board-mark-read '{"id":"…"}'`.

- **Who may declare.** The box agent, in the trick's source, so the choice is
  in Git history.
- **What a view may call.** Only a trick that names that view. This stops
  accidents. It does not stop a hostile view, which already has the person's
  session.

**Nobody outside may call.** The route serves the app's own page. It is not an
API, and an API would need its own design. The danger is a stranger who runs a
box's scripts, so the checks are about who is asking and from where:

- The caller is signed in to this box: a person, a paired phone's web view, or
  the agent's own browser. The agent can already run the same script with
  `bbx trick`, so its browser gains nothing and can test the button.
- The request carries the browser's own mark, `Sec-Fetch-Site: same-origin`.
  Page scripts cannot set that header, so another website cannot send it, even
  in the browser of a person who is signed in here.
- A request with an `Authorization` header is refused. The app's page sends
  none; programs that hold a token do.
- The request names its view and card. The server checks that the trick names
  the view, and that the view draws that card's type.
- The helper runs only just after a press or key (`navigator.userActivation`),
  so a view cannot call a script by being opened.
- The route is absent from the box docs. They describe `runTrick` alone.

The limit: someone who has stolen a session cookie can forge every header. That
person can already do all that the owner of the session can.

- **Log.** Both callers add one line to one log: the trick, its input, where
  the call came from (a view, chat, or schedule), the card the view named, the
  result, and the time. The log cannot prove that a person pressed: view code
  can make the call by itself. The commit
  keeps the trailer `Run-By: trick/<name>`.
- **Limits.** A 30-second timeout. A second press of the same trick waits its
  turn, so two presses do not write the same file at once.
- **Trust.** The press is the person's own act, so it runs at once. A trick
  that sends something out has its view ask first.
- **Failure.** The helper rejects with the script's own error text, and the
  view shows it by the button. The view docs carry the pattern.

**The cost.** A trick can hold a declared secret. With this route, page code
can cause an opted-in trick to use its secret, though it never sees the value.
If views are isolated later
(`issues/decisions/2026-11-13-isolate-view-and-figure-code.md`), this helper
is one of the few calls the isolated view keeps, so the work is not lost.

| Option | For the person | Cost |
|---|---|---|
| **Tricks that opt in (recommended)** | The button acts in a second or two | One route, one helper, one log |
| Any trick | The same | A view can run scripts that were never meant for a button |
| A new "action" card type | The same, and actions are listed as cards | A second kind of thing that does what a trick does |
| Document `scheduler.trigger` | Works today with no row, and only a summary back | Views depend on an internal route |

## 2. Schedules that wait for a chat

**Why the wait exists.** `bbx tick` runs nothing but reminders while a chat is
active (`src/cli/tick-helpers.ts`, `tickBusyState`). The stated reason:
"Tick's housekeeping commit sweeps the whole tree, so the system must be at
rest." An agent's half-written files could land in a commit made by a
schedule. That commit now checks for active chats itself just before it runs
(`handlePostSuccess`), so this reason is mostly covered.

One hazard is left. A trick or a procedure commits every file that changed
while it ran (`src/core/agent/invoke/commit.ts`, `changedSince`). Beside a
chat, it can commit the chat's half-finished edits under its own name. And if
a schedule and a chat write the same file, the later write can replace the
earlier one.

The wait does not remove either hazard today. The scheduler looks once, before
it starts, so a chat that begins a reply while a schedule runs meets both.

**The wait is much longer than a reply.** The chat's lock is taken when its
agent process starts and released when that process ends
(`src/core/chat/session/run/start-run.ts`, `consume.ts`). The process stays
open between replies, and closes after ten quiet minutes
(`DEFAULT_IDLE_TIMEOUT_MS`, `registry/core.ts:42`). A person who writes every
few minutes therefore holds every schedule the whole time, including while
nobody is replying. This is the likely cause of the reported hour, from
reading the code; it has not been reproduced.

**Design, in two parts.**

- **A. Hold schedules only during a reply.** The lock covers a turn, and any
  background task that turn left running. Between replies, schedules run. The
  code that wakes an interrupted chat also reads this lock
  (`src/webapp/routes/chat/interrupted-wake.ts:94`), so it needs its own sign
  that the chat process is alive.
- **B. Let a schedule say it is safe during a reply.** A field on the schedule
  card, `during-chat: true`. It is right for a script that writes only files no
  chat edits, and commits them by name. `bbx source run` does that for its own
  store, but the recipe it runs is box code that can write anywhere. So the
  agent sets the field; `bbx source create` does not set it by itself. A schedule that runs a procedure
  cannot set it.

A running script or procedure still holds everything, because two of them can
commit each other's files in the same way. The scheduler also works through
schedules, and boxes, one at a time
(`src/core/schedule/scheduler/core.ts:131`), so one long run delays the rest
whatever a card says. Changing that is separate work.

| Option | For the person | Cost |
|---|---|---|
| **A and B (recommended)** | The check runs between replies, and marked ones during them | A changes a lock that two features read; B adds a field an agent can set wrongly |
| A only | The check still stops during a long agent task | Smaller |
| B only | Unmarked schedules still stall through a whole conversation | Smaller; leaves the surprise in place |
| Document the wait | No change | The reader stays behind |

Part A makes an overlap more frequent, since a schedule can now start between
two replies and still be running at the next. If that or a wrong `during-chat`
goes badly, a commit carries the wrong name, or one write replaces another. An
edit that was never committed cannot be recovered.

## 3. Choosing a view with `?view=`

**Today.** A box view lives in `src/views/<file>.tsx` and lists the card types
it draws. For each type, only the first view by file name is used
(`src/frontend/src/lib/view-bindings.ts`, `pageViewFor`). `?view=` matches a
tab's display name, such as `Source`, and an unknown name silently shows the
default (`src/frontend/src/components/FileView/view.tsx`).

**Design.**

- **Name.** A view is named by its file: `?view=board-compact` opens
  `src/views/board-compact.tsx`. File names are unique in a box and do not
  change when the title does. Built-in names (`Source`, `Card`) keep working.
  A view file may not take a built-in's name; `bbx view check` refuses it.
- **All views get a tab.** Every view that lists the type appears in the
  card's tabs, under its title.
- **Default.** The first by file name, as now, unless a view declares
  `export const trial = true`. A trial view has a tab and a link, and is never
  the default, including when it fails to compile: the compiler already
  remembers a broken view's card types, and must remember this too. To adopt it, the agent removes that line and removes the type
  from the old view.
- **Unknown name.** The card shows its default view under one line: "There is
  no view called board-compact for this card." The line lists the ones there
  are.
- **Comparing.** The person switches tabs on the same card. An agent takes one
  screenshot of each link with `bbx browser screenshot --card`. Two views of
  one card side by side is not included: the workspace keeps one tab per card,
  and changing that is larger than this need.

| Option | For the person | Cost |
|---|---|---|
| **File name, tabs, and `trial` (recommended)** | A trial is one link, and adopting it is one edit | One new export |
| File name and tabs, no `trial` | The same, but a trial named earlier in the alphabet takes over the card | A trap for the agent |
| Match the title | Links break when a title changes, and two views can share one | None |

This also answers the open issue about adding a second view beside a
plugin's own.

## 4. A compiled guide that is out of date

A guide card holds the person's rules for a subject. The box compiles it to a
plain document in `_content/docs/generated/`, and agents read that.

**The report is partly wrong.** Tested on the worktree's test box on
2026-12-29:

- An edit through the agent's normal edit tool recompiles at once. The hook
  that checks each edit does it (`src/core/refresh-derived-rules.ts`).
- An edit from a shell command (`sed`, a script) does not.

Every chat process start and every wakeup also recompiles, if a source is
newer. So the gap is a shell edit, or an edit in the web page, read before the
next start by a chat already open or by a scheduled procedure.

**"The reader recompiles when the source is newer" does not fit.** Agents read
the compiled file with ordinary file tools. No Bee Box code runs at that
moment, so nothing can compare the two.

**Design.** Recompile when a guide changes, with the same function. The web page's
saves already emit `file-change`, and the box's file watcher emits it for shell
edits once a page has connected. One listener per box compiles the guides on a
guide's event. The start of a procedure run also compiles, because a schedule
can run with no page open. A failure is logged as an error; today it goes to a
debug log.

| Option | For the person | Cost |
|---|---|---|
| Check before each reply | A new rule holds from the next reply | Work on every message; the boxholder declined it |
| Agents read the card itself | Never out of date | Loses what compiling does: it drops triage rules that are still guesses, and adds headings |
| **On the edit, and at a procedure's start (chosen)** | Updates within a second | A shell edit made with no page ever connected waits for the next start |
| Leave it | A shell edit can be missed until the next chat process or wakeup | None |

One case remains: an agent edits a guide from a shell and reads the compiled
document in the same reply. The guide docs will say to use the edit tool.

## Spirit

- **Serves:** "You should be able to see the gears". Each press leaves a line
  the person and the agent can both read, and a missing view says so.
- **Risks:** "It should feel like a place". A row of tabs on each card looks
  like software. The guard: tabs appear only when a card has a second view.

## Trust

Only a press on a button acts, and it is the person's own act. Schedules run
no more than they already do. A trial view never becomes the default by
itself.

## When it goes wrong or does nothing

A failed press shows the script's error by the button. A press on a script
that did not opt in says which line to add, for the agent to read. An unknown
view name says so above the default view. A held schedule already reports
"system busy" with its reason; the schedule docs will explain it.

## Walkthrough

Priya presses "Mark read" while the agent is rewriting the grouping rule.

1. The view calls `runTrick("board-mark-read", { id })` and dims the row.
2. The server finds the opt-in, runs the trick, and the trick tells the board.
3. The log gains a line. The view gets `{ "ok": true }` and removes the row.
4. The five-minute check has `during-chat: true`, so it runs and finds the
   message read.
5. The agent finishes. The guide recompiled when it was edited, so the
   next pass follows the new rule.
