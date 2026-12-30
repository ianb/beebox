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
click listener queues `{ card, kind: "navigated", detail: <url> }`. Her next
message carries `<activity entries="1" cards="1"/>`. The agent runs
`bbx chat activity` only if it bears on her message.

## Smallest fix and budget

The smallest fix is Track 1 for cards only. Tracks 1 to 3: about 260 lines of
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
  Track 2 makes it optional: a link in the chat's own text is on no card.
- **Ping**: the name of a trick that a page asks to be told. Points at a trick
  (exists). Not a URL.

## Tracks / scope

### Track 1: web links in cards

- **What.** One `click` and `auxclick` listener on the workspace card's panel. It
  reads the nearest `a[href]`, and logs when the address is `http(s)` on another
  host. A card link keeps its own path through `handleNavigate`.
- **Why.** Each page now needs its own handler and its own file.
- **Direction.** `lib/activity/opened-link.ts`:
  `openedWebLink(event: MouseEvent): string | null`. It answers null for a prevented
  click, a right click, or an address on this host. The listener is in the bubble
  phase, so a page that cancels the click is respected.
- **Depends on.** Card content is drawn in the page, not in a frame: `git grep
  "<iframe"` over `src/frontend/src` finds only `VideoEmbed` and the theme studio.
- **First chunk.** The function, its test, and the listener.

### Track 2: web links and card links in the chat

- **What.** The same listener around the transcript, with no card.
- **Direction.** `card` becomes optional in `activityInputSchema`. Its readers:
  `cli/commands/chat/activity.ts:42` prints `chat`; `core/activity/cursor.ts:126`
  needs no change; `cursor.ts:167` counts only entries that have a card;
  `core/activity/log.ts:135` names `chat` in its warning;
  `core/triggers/runner/core.ts:293` already accepts null for the notice's card.
- **Card links in the chat** log at the chat's own navigate callback, with no card
  and the path in `detail`.
- **Vocabulary lock-in.** A trigger script can meet a line with no `card`.
- **Depends on.** Track 1. UNVERIFIED: that no box has a trigger script that needs
  `card`; the type change shows it when the script is next checked.

### Track 3: `ping`

- **What.** `<Markdown ping={{ trick: "reading-list-opened", input: { id } }}>` and
  the same prop on `CardLink`. When a link inside is opened, the page's `runTrick`
  gets `{ ...input, href }`.
- **Why `input`.** The address alone does not say which item of a page it came
  from. A real page that tracks opened links stores its own item id beside it.
- **Direction.** `ViewHost` gets `ping(trick, input): void`, built from `runTrick`,
  which drops a rejection after `console.debug`. `bbx view check` supplies one that
  does nothing.
- **Depends on.** The press check passes: `AgentViewRenderer.tsx` notes a press in
  the capture phase, before the link's own handler. A new tab can end the page's
  `userActivation`; the request is made in the same handler, before that.
  Middle click fires `auxclick`, which `notePress` does not see: it needs
  `onAuxClickCapture` as well.

## Could this be simpler?

Track 1 alone answers most situations, and an activity trigger can already act on
its records. Track 3 is for a page that must change its own data, such as a
reading list, without a chat open: activity is recorded only in a chat.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| The page closes before the queue sends | Queue tests | Best-effort log, accepted 2026-11-13 | Silent, accepted |
| A script named in `ping` does not name the view | Gate tests | Refused with 403 | `console.debug` in the page; the agent sees nothing. Accepted: `bbx view check` cannot read it either |
| A very long address | Entry tests | `serializeLine` shortens `detail` | Marked `truncated` |
| A trigger reads `last.activity` and the last line is now a link | To add | None needed: `navigated` lines come today | Clear in the docs |

## Agent-flow / user-flow edge cases

- Wrong tag: a `ping` that holds a URL is refused by the trick name's pattern. ADDRESSED (`gate.ts`, `VIEW_TRICK_BODY`).
- Fabricated value: the prompt says a record is not proof of reading. ADDRESSED.
- Agent's own presses in its browser look like the person's. DEFERRED: known, and the same for every activity record.
- Two agents, hand-edit drift, stale ref, stored state: no new stored state. ADDRESSED.
- Transition: an old page sends `card`, which stays valid. ADDRESSED.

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
