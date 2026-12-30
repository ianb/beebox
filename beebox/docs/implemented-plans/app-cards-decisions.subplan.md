---
title: "App cards: buttons, schedules beside a chat, view choice, fresh guides"
status: implemented
workstream: app-cards
issues:
  - ../../../issues/features/2026-12-29-app-cards-with-a-chat-attached.md
  - ../../../issues/closed/features/2026-12-21-box-cannot-add-a-second-view-for-a-card-type.md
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
  needs a wildly bigger and more thoughtful design process." And: "the agent has
  to be able to test it! I just want to be careful this doesn't turn into
  something someone can use to break into boxes".
- The boxholder on views: "maybe the view is a form of state, and links can set
  state already?"
- The boxholder on guides: "checking before each chat message seems excessive".
- Prefer an existing mechanism to a new concept. Lean strict; fail closed.

## What already exists

- `src/webapp/server-box-scope.ts`, `addBoxAuthHook`: the box's sign-in check.
  It admits a person, a paired phone, the agent's token and the agent's two
  browser credentials, each for this box only. It lets a path with an asset
  extension through with no sign-in, so Track 4's path is fixed, the trick's
  name goes in the body, and the route checks the caller itself.
- `src/webapp/box-identity.ts`, `resolveBoxIdentity`: who a request is. The
  browse key opens only a box that opted in.
- `src/webapp/routes/browser/proxy/person-gate.ts`: a precedent for a route that
  checks its own caller. It refuses agents, so Track 4 does not reuse it whole.
- `src/cli/lib/trick-launch.ts`, `runTrick`: starts a trick, but with
  `stdio: "inherit"`. Track 4 needs captured output and a timeout.
- `src/cli/commands/trick.ts`, `commitTrickChanges`: commits what a trick changed.
- `src/webapp/views/compiler/claim.ts`: what a broken view keeps.
- `src/frontend/src/lib/view-url.ts`, `ViewTarget.viewer`: the view a link sets.
- `src/core/refresh-derived-rules.ts`: compiles guides after an agent's edit.
- `src/webapp/routes/call-transcripts.ts`: a precedent for a server listener on
  `file-change`.

## Prior art (external)

Track 4 depends on two browser facts. Both were tested in Chromium on 2026-12-29
with a throwaway page. A page that set `Sec-Fetch-Site: forged` sent
`same-origin`: the browser replaced it. A plain `curl` sent no such header.
`navigator.userActivation.isActive` was false on load, true at a click, and false
seven seconds later. Evaluated only; nothing is adopted. CGI is the boxholder's
comparison: a request runs one script and returns what it printed.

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
procedure run, new or resumed, compiles before its first step. A guide that does
not parse is a `console.error` that names it, and its last good compiled text and
rule stay. No check runs on a chat message.

- Depends on: web saves emit `file-change` (`src/webapp/trpc/routers/card.ts`,
  four sites, read). The file watcher starts with the first `events.subscribe`
  (`src/webapp/trpc/routers/events.ts`, its only importer besides the close).
- First chunk: the listener with a test that emits the event.

### Track 2. Schedules beside a chat

- **A.** A second lock, `.beebox/replying-chats`. `ChatSession` holds it while a
  send is opening, a turn runs, or a background task is live. One function reads
  those three facts after each change and takes or releases the lock, one step
  at a time, so no single event decides it. It is held before a message is
  dispatched. `interrupted-wake` and the whole-tree commit in `handlePostSuccess`
  keep reading the chat-active lock.
- `runTick` looks for blockers again just before each job, so a reply that starts
  or ends during a pass counts. `on-wakeup` jobs are unchanged.
- **B.** `during-chat: true` on a scheduled script lets it past a chat block, as
  `notify:` cards are. It is the author's statement about what the command does:
  the schema refuses it on a procedure action, and cannot see a procedure started
  inside a command. A running script or procedure still defers everything.
- The docs say what goes wrong if the field is set wrongly: a schedule can
  replace an edit the chat has not committed, and nothing can recover it.

### Track 3. The view is state a link sets

- The views that claim a type join the card's existing view chooser, labeled by
  title. The default is the first by file name without `trial`, on the page and
  in the conversation strip. A broken view's `trial` is read from its current
  source when it can be.
- `ViewTarget.viewer` names a view: a file name first, then a title, then a
  built-in name, so saved links hold. The chooser writes the file name.
- A name that matches nothing shows the default beside one line that lists the
  names there are, in an embed too.
- `bbx view states` uses the same default rule, from one shared function, and its
  path names the view when it is not the default.

### Track 4. A view's button runs a trick

A view calls `runTrick("board-mark-read", { id })`. It gets the JSON the trick
printed, or an error.

Checks on the server, in order; each failure is a refusal:

1. `Sec-Fetch-Site` is exactly `same-origin`, `Sec-Fetch-Mode` is `cors` or
   `same-origin`, and `Sec-Fetch-Dest` is `empty`. A missing header is a refusal.
2. The method is `POST` with a JSON body under 64 KB. No CORS header is sent.
3. No `Authorization` header. The agent's token and a phone's durable token both
   travel there, and a page never sends one.
4. The caller is signed in to this box: a person who may open it, a paired
   phone's cookie, the browse key on a box that opted in, or the box browser's
   pass. The route asks this itself. The path is fixed, with no asset extension.
5. The trick exists, by a strict name pattern, and its `views` export, read as a
   literal without running it, contains the view named in the request.
6. That view exists, by exact lookup in the box's list of views, and draws the
   type of the card named in the request. Real paths must stay inside the box.

A caller in open-access mode proves nobody, so it is refused.

The helper also refuses unless there was just a press or key inside this view, on
this card. It is absent in a
published page. The agent tests a button in its own browser, or runs the script
with `bbx trick`.

The run: one at a time for each trick, 30 seconds, output capped at 1 MB. The
input is one JSON argument, passed without a shell.

**What goes back.** Only standard output, which must be one JSON value. A trick
reports a failure the person should see by printing `{"error": "..."}` and
exiting non-zero. Any other failure returns a plain "did not finish" with a
reference. Standard error stays in the server log. The values of the trick's
declared secrets and the agent token are removed from all of it, because a box
member who is not the owner cannot otherwise see them.

**No commit.** The run commits nothing, as `writeFile` from a view does not. A
commit of all that changed could take a chat's unfinished edit. A trick that
wants a commit makes one, by name.

One line goes to `.beebox/view-tricks.jsonl`, which git ignores, like the
notification log: a tracked log would leave a change to commit at each press. It
holds the time, caller, trick, view, card, input, and whether it worked. It records a
request; it does not prove that a person pressed.

The browser sends its mark only over HTTPS or to `localhost`. A phone paired over
plain HTTP on a home network is refused, and told that the button needs HTTPS.

The limits, stated in the security report:

- Anyone who holds a credential that opens the box can forge the headers. They
  can already do all that the credential allows.
- Boxes on one host share an origin, so a view in one box can call another box
  that the same person can open. This is the accepted single-operator rule in
  `src/webapp/auth.ts`.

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
| Another website posts to the route from a signed-in person's browser | planned | refused, 403 | clear |
| A caller who is not signed in, or signed in to another box only | planned | refused, 401 or 403 | clear |
| A program calls the route with a token | planned | refused, 403 | clear |
| A request has no `Sec-Fetch-Site` | planned | refused, 403 | clear |
| The trick runs longer than 30 seconds | planned | its process group is stopped; error to the view | clear |
| The trick prints something that is not JSON | planned | plain error with a reference | clear |
| The trick prints a secret | planned | the value is removed | clear |
| Two quick presses | planned | the second waits | clear |
| The server stops during a reply | planned | the lock's dead process is cleaned up on read | clear |
| A turn starts just after a tick looked | no | accepted: the same window exists today | silent |
| A guide does not parse | planned | logged; the old compiled guide stays | clear in the log |

## Agent-flow / user-flow edge cases

Walk, "Mark read": the person presses; the view calls `runTrick`; the helper
sees the press and posts the view, card and input; the server makes the six
checks and runs the trick; the log gains a line; the view removes the
row. On failure the row stays and shows the trick's text.

- Wrong field: a trick without `views` is refused with the line to add.
- Hand-edit drift: a computed `views` value is not read, so it refuses.
- Two agents on one card: Track 2 names this risk in the docs.
- Stored state that never clears: the replying lock clears when no send is
  opening, no turn runs and no task is live, and by dead-process cleanup.

## NOT in scope

- An API for other programs. It needs its own design.
- Isolating views from the person's session (open decision, 2026-11-13).
- Two views of one card side by side.
- Schedules that run at the same time as each other.

## Open design questions

None for the boxholder.

## Plan review

Codex, 2026-12-29. Adopted: the output and secret rules, no commit from a button,
one function for the lock, the check before each job, the existing chooser, and
`trial` in the strip. Declined: a fixed "Mark read" action in place of tricks
(the boxholder approved tricks); a lock across processes around the guide
compiler (each run reads the current files, and the next edit repairs a lost
race); starting the file watcher in every idle box; staging by path in
`handlePostSuccess` (an older race that this plan does not widen).

## Code review

Codex, 2026-12-29. It found no way in for an outsider. Fixed: a view could run a
trick on load after the click that opened it; a commented-out `views` still
counted; a stopped Codex process lost the lock before it ended; the busy check ran
before the connector notice; a view titled "Source" took the built-in's links.
Accepted, each rare and self-correcting: a trick that starts its own detached
command outlives the time limit; a press already waiting its turn is not checked
again; one unreadable guide keeps a deleted guide's rule until it is fixed; after
a hard stop of the server a lock can last five minutes.

## Knowledge audits

`view-button-runs-trick`, `schedule-during-chat`, `view-by-file-name`.

## What will hold this after it ships

Unit tests for the gate, the default-view rule, the lock's release points and the
schema; a real press on the test box, made in the agent's browser.

## Implementation order

Tracks 1, 3, 2, 4, each its own commits. The security report changes with Track 4.

## Rollout shape

All fields are optional and nothing existing changes shape, so there is no
migration. Part A changes when schedules run in every box on deploy.
