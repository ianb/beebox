---
title: "App cards: buttons, schedules beside a chat, view choice, fresh guides"
status: draft
workstream: app-cards
issues:
  - ../../../issues/features/2026-12-29-app-cards-with-a-chat-attached.md
  - ../../../issues/features/2026-12-21-box-cannot-add-a-second-view-for-a-card-type.md
---
# App cards: buttons, schedules beside a chat, view choice, fresh guides

This builds the four designs the boxholder approved on 2026-12-29. Parent plan:
`app-cards.md`. Paths are under `beebox/`.

**Issues addressed:** the two in the frontmatter.

## Design

`app-cards-decisions.design.md`, with the boxholder's answers under "Decisions".

## Smallest fix and budget

The smallest useful piece is Track 1 (guides). Estimates, additions plus
deletions: source and tests 1,300; authored docs 250; generated output 0. The
earlier five tracks are a separate, finished piece of this branch.

## Stated preferences this plan trades against

- The boxholder on buttons: "We should be very careful though that it really is
  being called by the frontend! We don't want this to turn into an API! An API
  needs a wildly bigger and more thoughtful design process."
- The boxholder on views: "maybe the view is a form of state, and links can set
  state already?"
- The boxholder on guides: "checking before each chat message seems excessive".
- Prefer an existing mechanism to a new concept. Lean strict; fail closed.

## What already exists

- `src/webapp/routes/browser/proxy/person-gate.ts`, `checkPerson`: admits a
  signed-in person and refuses the agent bearer, browse key and browser pass.
  Reuse, with stricter checks in front. It accepts a request with no `Origin`
  ("if (origin === undefined) return true"), and it accepts the mobile device's
  bearer token through `resolveMobileRequestAuth`. Track 4 refuses both.
- `src/cli/lib/trick-launch.ts`, `runTrick`: starts a trick, but with
  `stdio: "inherit"`. Track 4 needs captured output and a timeout.
- `src/cli/commands/trick.ts`, `commitTrickChanges`: commits what a trick changed.
- `src/webapp/views/compiler/claim.ts`: what a broken view keeps.
- `src/frontend/src/lib/view-url.ts`, `ViewTarget.viewer`: the view a link sets.
- `src/core/refresh-derived-rules.ts`: compiles guides after an agent's edit.
- `src/webapp/routes/call-transcripts.ts`: a precedent for a server listener on
  `file-change`.

## Prior art (external)

Track 4 depends on two browser facts, to confirm in the test browser before the
route is written: page scripts cannot set `Sec-Fetch-*` headers, and
`navigator.userActivation.isActive` is true only for a short time after a press
or key. Evaluated only; nothing is adopted. CGI is the boxholder's comparison: a
request runs one script and returns what it printed.

## Ontology

- **Trick** (exists): a box script at `src/tricks/scripts/<name>/index.ts`.
- **`views` export on a trick** (new): the view files that may run it. It is not
  a permission for people or for other programs.
- **`runTrick`** (new): the view helper. The only documented way to use it.
- **`trial` export on a view** (new): this view is never the default.
- **`during-chat`** (new schedule field): may run while a chat replies.
- **Replying lock** (new): held during a reply. The existing chat-active lock
  keeps its meaning, "the chat's agent process is alive".

## Tracks / scope

### Track 1. Guides recompile on the edit

A listener per box, on `file-change` for a `.guide.card` path, runs
`compileGuides`. Runs never overlap; edits during a run cause one more. A
procedure run compiles before its first step. A failure is a `console.error`
that names the guide. No check runs on a chat message.

- Depends on: web saves emit `file-change` (`src/webapp/trpc/routers/card.ts`,
  four sites, read). The file watcher starts with the first `events.subscribe`
  (`src/webapp/trpc/routers/events.ts`, its only importer besides the close).
- First chunk: the listener with a test that emits the event.

### Track 2. Schedules beside a chat

- **A.** A second lock, `.beebox/replying-chats`, is taken before a turn's
  message is dispatched. It is released when the turn's result has arrived and
  no background task is live, when the last task ends, and when the run closes.
  `tickBusyState` reads it in place of the chat-active lock. `interrupted-wake`
  and the whole-tree commit in `handlePostSuccess` keep reading the chat-active
  lock, so that commit still never runs beside a live chat process.
- **B.** `during-chat: true` on a scheduled script that runs a script. The schema
  refuses it on a procedure. `runTick` lets such a card past a chat block, as it
  does `notify:` cards. A running script or procedure still defers everything.
- The docs say what goes wrong if the field is set wrongly: a schedule can
  replace an edit the chat has not committed, and nothing can recover it.

### Track 3. The view is state a link sets

- The views that claim a type become the card's tabs, labeled by title. The
  default is the first by file name without `trial`; a broken view keeps its
  `trial` mark in its claim.
- `ViewTarget.viewer` names a box view by file name. Built-in names keep
  working. The title still works when no file name matches, so saved links hold.
- A name that matches nothing shows the default under one line that lists the
  names there are.
- `bbx view check` refuses a view file named as a built-in, and
  `bbx view states` uses the same default rule, from one shared function.

### Track 4. A view's button runs a trick

A view calls `runTrick("board-mark-read", { id })`. It gets the JSON the trick
printed, or an error with the trick's own text.

Checks on the server, in order; each failure is a refusal:

1. `Sec-Fetch-Site` is exactly `same-origin`, `Sec-Fetch-Mode` is `cors` or
   `same-origin`, and `Sec-Fetch-Dest` is `empty`. A missing header is a refusal.
2. The method is `POST` with a JSON body under 64 KB. No CORS header is sent.
3. No `Authorization` header at all.
4. `checkPerson` passes: a signed-in person, and none of the agent's credentials.
5. The trick exists, by a strict name pattern, and its `views` export, read as a
   literal without running it, contains the view named in the request.
6. That view exists and draws the type of the card named in the request.

The helper also refuses unless the person has just pressed or typed. It is
absent in a published page. An agent is told to use `bbx trick`.

The run: one at a time for each trick, 30 seconds, output capped at 1 MB. The
input is one JSON argument, passed without a shell. What the trick changed is
committed as `bbx trick` commits it, with the person as the source in the
message. One line goes to `_bookkeeping/`, at a path to settle against the
existing logs: time, trick, view, card, input, result.

The limit, stated in the security report: a program that holds a person's
session cookie can forge the headers. It can already do all the person can.

- First chunk: the gate as its own function, with a test for each refusal.

## Could this be simpler?

Track 4 could reuse `scheduler.trigger`. It fails on the row that was pressed,
since it takes no input, and it is an API-shaped route. Track 2 could drop part
B; then a reader stalls for the length of a long agent task. Track 3 could drop
`trial`; then a trial view early in the alphabet takes over the card.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| A script with the agent token calls the route | planned | refused, 403 | clear |
| A request has no `Sec-Fetch-Site` | planned | refused, 403 | clear |
| The trick runs longer than 30 seconds | planned | its process group is stopped; error to the view | clear |
| The trick prints something that is not JSON | planned | error that shows the text | clear |
| Two quick presses | planned | the second waits | clear |
| The server stops during a reply | planned | the lock's dead process is cleaned up on read | clear |
| A turn starts just after a tick looked | no | accepted: the same window exists today | silent |
| A guide does not parse | planned | logged; the old compiled guide stays | clear in the log |

## Agent-flow / user-flow edge cases

Walk, "Mark read": the person presses; the view calls `runTrick`; the helper
sees the press and posts the view, card and input; the server makes the six
checks, runs the trick and commits; the log gains a line; the view removes the
row. On failure the row stays and shows the trick's text.

- Wrong field: a trick without `views` is refused with the line to add.
- Hand-edit drift: a computed `views` value is not read, so it refuses.
- Two agents on one card: Track 2 names this risk in the docs.
- Stored state that never clears: the replying lock clears on result, on the
  last task's end, on close, and by dead-process cleanup.

## NOT in scope

- An API for other programs. It needs its own design.
- Isolating views from the person's session (open decision, 2026-11-13).
- Two views of one card side by side.
- Schedules that run at the same time as each other.

## Open design questions

None for the boxholder.

## Knowledge audits

`view-button-runs-trick`, `schedule-during-chat`, `view-by-file-name`.

## What will hold this after it ships

Unit tests for the gate, the default-view rule, the lock's release points and the
schema; one browser check of a real press on the test box.

## Implementation order

Tracks 1, 3, 2, 4, each its own commits. The security report changes with Track 4.

## Rollout shape

All fields are optional and nothing existing changes shape, so there is no
migration. Part A changes when schedules run in every box on deploy.
