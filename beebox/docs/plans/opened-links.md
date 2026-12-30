---
title: "Opened links: record them, and let a page report one to its script"
status: draft
workstream: app-cards
issues:
  - ../../../issues/features/2026-12-30-opened-links-reach-the-activity-log.md
---
# Opened links: record them, and let a page report one to its script

A link that a person opens is a hint of what interests them. Today the box keeps
that hint for card links only. This plan records web links too, and lets a box
page name one of its scripts to be told.

**Issues addressed:** `2026-12-30-opened-links-reach-the-activity-log`. Searched
the queue for "ping", "beacon", "navigated", "activity log" and "opened link".

## Design

1. **Situations.** Mariana reads a long digest card at breakfast and opens three
   of its twenty links. Later she asks "what was that article about soil?", and
   the agent can look at the three, not the twenty. Ravi's reading-list page wants
   to mark an item as opened, so that tomorrow's list starts with the others.
   A quiet case: Mariana opens a link by mistake. Nothing on the screen changes,
   and the agent does not bring it up.
2. **Right place, right time.** The link opens at once. Nothing is shown. The
   record waits in the activity log until the agent asks for it.
3. **Spirit.** Serves "see the gears": the record is a line that the agent can
   list. Risks "feedback is not all commands": an opened link is not a request.
   The agent's prompt says that it is a hint, never proof of reading.
4. **Trust.** Recording is automatic and stays in the box. A page's script runs
   only if the script already names that page in `views`.
5. **Wrong or nothing.** A failed report is silent for the person and never holds
   the link. The server keeps a line for each script run, as it does for buttons.

Walk: Mariana presses a web link in a card. The browser opens it. The pane's
React click handler queues `{ card, kind: "navigated", detail: <url> }`. Her next
message carries `<activity entries="1" cards="1"/>`. The agent runs
`bbx chat activity` only if it bears on her message.

## Smallest fix and budget

The smallest fix is Track 1 for cards only. Tracks 1 to 3: about 280 lines of
source and tests, 40 of authored docs, 20 generated.

## Stated preferences this plan trades against

- Boxholder: "it doesn't have to be literally those things, but should rhyme with
  them". So `ping` keeps the browser's name and its fire-and-forget rule.
- Boxholder, on page scripts: "We don't want this to turn into an API!" So `ping`
  uses the existing route and its gate, and adds no way in.
- "Prefer primitives": one listener at the edge of the surface, no new link
  component, no new activity kind.

## What already exists

- `WorkspaceCanvas/view.tsx`, `handleNavigate`: logs `navigated` with the opened
  card's path. Reuse the kind.
- `lib/activity/scope.tsx`: `useActivityLogger` stamps the conversation. Reuse.
- `lib/view-run-trick.ts`, `makeRunTrick`: refuses without a real press in the same
  view within 5 seconds. Reuse unchanged.
- `routes/view-trick/gate.ts`: `buttonTrick` refuses a script that does not name
  the view. Reuse unchanged.
- `view-widgets/ViewMarkdown/OutsideText.tsx`, `OutsideLink`: the anchor for
  untrusted text. The text supplies only `href`, so it cannot set a ping.

## Prior art (external)

The HTML `ping` attribute on `<a>`: the browser sends a POST to the listed URLs
when the link is followed, and the page gets no answer. Evaluated only: a box
report needs the box's own gate, and Firefox leaves `ping` off by default.

## Ontology

- **Opened link**: an `ActivityLine` of kind `navigated`. `detail` is what opened:
  a card path or a web address. Not proof of reading.
- **Card of an entry** (`ActivityLine.card`, exists): the card the action was on.
  Stays required: trigger scripts in boxes read it. A link in the chat's own text
  is on the chat's own card.
- **Chat card** (`.chat.card`, exists): the box's file for one conversation.
- **Ping**: the name of a trick that a page asks to be told. Points at a trick
  (exists). Not a URL.

## Tracks / scope

### Track 1: web links in cards

- **What.** One React `onClick` and `onAuxClick` on the workspace card's panel. It
  logs under the panel's card, as `handleNavigate` does. An embedded card's links
  are in the same panel, so they log once, under the panel's card.
- **Why.** Each page now needs its own handler and its own file.
- **Direction.** `lib/activity/opened-link.ts`:
  `openedWebLink(event): string | null`. It answers an address for a trusted,
  uncanceled primary click or middle click on an `a[href]` whose address is
  `http(s)` on another host. The handler is React's, in the bubble phase: a native
  listener on the panel would run before the link's own handler and miss its
  `preventDefault()`. Enter on a link arrives as a click, so keys are not read.
- **A page that reports its own links** puts `data-link-reported` on the anchor or
  an element around it, and this handler skips it.
- **Limits, accepted.** It is a best-effort record. A link opened from the browser's
  context menu, in a PDF, or in a frame is not seen. Neither is a middle click on a
  card link, or a click whose handler stops propagation.
- **Depends on.** Card content is drawn in the page: `git grep "<iframe"` over
  `src/frontend/src` finds only `VideoEmbed` and the theme studio; `PdfFrame` uses
  an `<object>`.
- **First chunk.** The function, its test, and the handler.

### Track 2: links in the chat's own text

- **What.** The same handler around the transcript, logging under the chat's own
  card. A card link in a message logs the card's path.
- **Direction.** The page's query for the session's label also answers
  `huskPath`. Until it has one (the first moments of a new chat), a link is not
  recorded. The handler skips an anchor inside an embedded card and reads message
  links only, so controls that also open cards do not log.
- **No schema change.** A line's `card` is the `.chat.card` path, and `kind` and
  `detail` are as in Track 1.
- **Depends on.** Every started session gets the file: `start-record.ts` calls
  `ensureChatHusk`; a failure there is logged and leaves the chat without one.

### Track 3: `ping`

- **What.** `<Markdown ping={{ trick: "reading-list-opened", input: { id } }}>` and
  the same prop on `CardLink`. When a link inside is opened, the page's `runTrick`
  gets `{ ...input, href }`.
- **Why `input`.** The address alone does not say which item of a page it came
  from. A real page that tracks opened links stores its own item id beside it.
- **Direction.** `ViewHost` gets `ping(event, trick, input): void`. The widget that
  draws the link calls it from the link's own handler, so in an embedded view the
  inner view and its card are named, once. It refuses an event that is not trusted
  or that was canceled, then uses the page's `runTrick`, and drops a rejection after
  `console.debug`. `bbx view check` supplies one that does nothing.
- **`href` is written last**, over any `input.href`. For untrusted text it is the
  sender's address: the docs say to treat it as input from outside.
- **What the press check proves.** The event check runs in the page. The server
  checks the caller, the view and the card, as it does for a button; it has no
  proof of a press, for either.
- **Depends on.** `AgentViewRenderer.tsx` notes a press in the capture phase, before
  the link's own handler. Middle click fires `auxclick`, which `notePress` does not
  see: it needs `onAuxClickCapture` as well. UNVERIFIED: that a middle click leaves
  the page's activation in place; test it in the browser before the chunk is done.

## Could this be simpler?

Track 1 alone answers most situations, and an activity trigger can already act on
its records. Track 3 is for a page that must change its own data, such as a
reading list, without a chat open: activity is recorded only in a chat. The plan
review recommended Track 1 alone. The boxholder agreed the ping in outline on
2026-12-30, so it stays; the review's changes to Tracks 2 and 3 are in.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| The page closes before the queue sends | Queue tests | Best-effort log, accepted 2026-11-13 | Silent, accepted |
| A script named in `ping` does not name the view | Gate tests | Refused with 403 | `console.debug` in the page; the agent sees nothing. Accepted: `bbx view check` cannot read it either |
| A very long address | Entry tests | `serializeLine` shortens `detail` | Marked `truncated` |
| A trigger reads `last.activity` and the last line is now a link | To add | `navigated` lines come today; the guide's example changes to take the latest line that has the state | Clear in the docs |

## Agent-flow / user-flow edge cases

- Wrong tag: a `ping` that holds a URL is refused by the trick name's pattern. ADDRESSED (`gate.ts`, `VIEW_TRICK_BODY`).
- Fabricated value: the prompt says a record is not proof of reading. ADDRESSED.
- Agent's own presses in its browser look like the person's. DEFERRED: known, and the same for every activity record.
- Two agents, hand-edit drift, stale ref, stored state: no new stored state. ADDRESSED.
- Transition: no change to the shape of a line. ADDRESSED.

## NOT in scope

- A mark on a visited link: the browser has one.
- Links outside a chat (the dashboard, the place page): there is no conversation to
  record them in.
- An answer from the script to the page: a page that wants one uses `runTrick`.

## Open design questions

None in a first chunk.

## Knowledge audits

One `knows_directly` entry: how a page learns that a link in its text was opened.

## What will hold this after it ships

Unit tests for `openedWebLink`, a DOM test for `ping` with a fake host, and the
existing gate tests. No new tier.

## Implementation order

Track 1, Track 2, Track 3, then the docs (`core/views/doc/core.ts`,
`docs/box/triggers.md`, the activity paragraph in `session/prompts.ts`).

## Rollout shape

No data changes. Old log lines stay valid.
