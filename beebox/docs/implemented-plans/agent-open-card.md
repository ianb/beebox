---
title: "The chat agent opens a card for the person: bbx chat open"
status: implemented
workstream: agent-open-card
issues:
  - ../../../issues/closed/features/2026-09-08-agent-show-card-action.md
---
# The chat agent opens a card for the person: `bbx chat open`

The chat agent can link a card but cannot put it in front of the person. This
plan adds `bbx chat open <card> --why "<reason>"`: the person's live chat
client opens the card beside the chat, as if they had clicked a link to it,
and the chat shows the open, with the reason, as a row in the reply. The command reports what
happened (`shown`, `no-client`, `timeout`, `failed`, or a refusal).

**Issues addressed:** `issues/features/2026-09-08-agent-show-card-action.md`.
Related, not resolved: `issues/features/2026-11-09-chat-links-that-set-an-open-views-state.md`
("show me" links that the person clicks; this plan accepts the same link form,
so an agent open can carry view params, but it does not add view transitions),
and `issues/exploration/2026-07-28-ad-hoc-agent-views.md` (ephemeral content
with no card). Searched `issues/` for "open a card", "show a card", "open the
card", "show the card", "bring … card … front": only these hits bear on it.

## Design

### Situations

- When Mateo is working through a chemistry course on his laptop and the tutor
  reaches the exercise segment, I want the exercise card to appear beside the
  chat, so I can start it without hunting for a link in the reply.
- When Sofia asks "can you show me the figure for that?" on her phone, I want
  the figure to come up on screen, so I can look at it now and tap back to the
  chat when I'm done.
- When Diana asks the box to pull up the Errands list while she's talking
  through the weekend, I want the list to open next to what she is saying, so
  she can keep talking while she reads it.
- When James is reading his build journal and the agent finishes a reply
  about something else, I do **not** want the agent to swap my card for one I
  didn't ask about. If it does open one, I want to see why and get back to
  mine.
- When nobody has the chat open (the agent is answering a check-in, or the tab
  closed), the open does nothing visible; the agent must find that out and
  link the card in its reply instead.

### Right place, right time

| Situation | Act, show, or quiet | Surface and card | Attention |
|---|---|---|---|
| Lesson reaches a `material` segment | Show | The card opens as the active tab in the card pane beside the chat (desktop) / the foreground card (phone) | Interrupts, gently: the view changes, keyboard focus stays in the composer |
| Person asks to see a card | Show | Same | Same; this is what they asked for |
| Person is reading a card of their own | Quiet by guidance | Agent guidance: open only a card the conversation is about to use, or one the person asked for | — |
| No live client | Quiet | Nothing on screen; the agent gets `no-client` and links the card in its reply | Waits to be found (the link) |

Why this moment: the agent calls the command in the turn where the card becomes
relevant. Earlier is a guess. Later means the person has already read the
reply's link.

The open uses the workspace's existing rule for a card opened from the chat:
`workspace.open` with no destination pane. A click on a chat link takes that
path: `markdown-rendering.tsx:226-231` calls `onZoomView({ target, label })`,
and `provider.tsx:301` is `onZoomView: (view) => open(view.target, { label: view.label })`.
`TriggerNotice.tsx:18` and `ConversationStrip.tsx:42` do the same. On desktop that rule places the card in the
pane opposite the transcript (`state-model.ts:194-197`). It adds a tab
(`state-reducer.ts:17-21`); at 12 unpinned tabs the workspace's own eviction
drops the least-recently-active one that is not in front, as for a click
(`sidecar-tabs.ts:46`). In desktop focus layout (one card full-width, no tab
row) the new card takes the focused pane (`state-model.ts:193`,
`state-reducer.ts:40`): the person's card is a tab behind it, reached by
leaving focus. That is the same as a click, and a learner who chats from
focus layout wants the next exercise there; the opened row in the chat says why it changed. On a phone it makes
the card the foreground view (`state-reducer.ts:42`). The composer stays on
screen there, and the Chat button and Back return to the transcript (seen in
the mobile workspace, 2026-12-06). The rule is the same one a click on a chat
link follows, so the person learns no new behavior.

One difference from a click: the agent's open does **not** move keyboard focus.
A click moves focus into the card panel (`provider.tsx:244-250`). That is right
for a click and wrong for an agent: the person may be typing.

### Spirit

- **Serves:** "You should be able to see the gears". Every agent open carries a
  reason the person sees on the card ("Opened from chat · the exercise we're
  about to do"). The `bbx chat open` call stays in the turn's tool record.
- **Risks:** "It should feel like a place". A place where things move without
  you is not yours. Guards: the open adds a tab by the same rule as a click.
  It does not take keyboard focus. Only a tab the person can see acts. A row in the reply, where the open happened, says which card and why. The agent
  guidance limits opens to cards the conversation is about to use.

### Trust

Automatic, and shows only. The open changes no data and the person can undo it
with one click (switch tab, close tab, or Chat on a phone). No consent prompt:
the screenshot flow asks because it sends the person's screen out. This flow
sends nothing out (`ui-scan-request-handler.ts:9-13` gives the same argument
for `bbx chat ui`). There is no per-person setting for now. If people find the
opens unwelcome, the next rung down is "offer": a chip in the reply instead of
an open. That is deferred until someone asks for it.

### When it goes wrong or does nothing

- The card doesn't exist: the command refuses with `no card at <ref>`. Nothing
  changes on screen.
- No visible tab holds this chat (closed, or in a background browser tab): `no-client: no screen is showing this conversation;
  link the card in your reply instead`. The person sees nothing; the reply's
  link is how they reach the card.
- A tab acked and never confirmed (frozen tab, the confirmation POST was
  lost): `timeout`, worded "a screen saw the request but did not confirm; it
  may be open. Link it in your reply."
- The card is a pending question card: closing its tab is "Later", as when
  the person opens it from a link. No special case.
- The open threw in the client: `failed: <reason>`.
- A wrong guess (the agent opens a card the person did not want): the opened row says
  why, and they close the tab or say so in the chat in their own words.

### Walkthrough

1. Mateo, on his laptop, says "ok, ready for the exercise". His tab sends the
   message. The tutor's turn starts.
2. The tutor reads the lesson plan. The next segment is `material` with ref
   `/_content/chem/material/Electron_Shells.figure.card`.
3. The tutor runs `bbx chat open /_content/chem/material/Electron_Shells.figure.card --why "the exercise we're about to do"`.
4. The server checks the card exists and broadcasts an `open-card-request` to
   tabs. Mateo's tab holds this session and is visible. It acks; the server
   accepts the ack (200). The tab rechecks expiry, opens the card through
   `workspace.open` without moving focus, and answers
   `shown` with placement `beside-chat`.
5. Mateo sees the figure become the active tab in the card pane, with "Opened
   from chat · the exercise we're about to do" under it. His cursor is still
   in the composer.
6. The command prints `shown beside the chat: /_content/chem/material/Electron_Shells.figure.card`.
   The tutor's reply says "It's open. Start with shell 2." On a phone-width
   layout it prints `shown in front of the chat`.
7. Mateo's next message carries `open-card` in the snapshot
   (`features.ts:220`). That is where his attention was at send time, not a
   receipt: he may have gone back to another card.
8. Way out: Mateo closes the tab. The row stays in the reply, as the record of
   the open; its card name opens the card again.

## Smallest fix and budget

Smallest fix: guidance only ("link the card"), which is today's state and the
complaint. The next smallest is a fire-and-forget bus event with no result.
It fails the issue's ask for typed results and an honest no-client answer.

Chosen: one CLI command, one route pair, one bus event, one client handler,
one note, guidance. Estimate: source and tests ~650 changed lines (route ~150,
CLI ~90, client handler + note + provider hint ~150, tests ~250); authored
docs ~40 (chat prompt, agent-changes entry, courseware skill line, box doc
paragraph); generated output 0. Spread: `WorkspaceProvider.open`'s hint type
gains one optional field. It has ~6 callers in the frontend; none change.

## Stated preferences this plan trades against

- Boxholder, 2026-12-06: "there should be a way for the agent to open a card …
  I'm not sure if a Tool or a command line thing. Probably could use some
  metadata to explain 'why'". The "why" is required.
- `memory: minimal concepts, prefer primitives`: the plan reuses the pending
  browser-request primitive, the agent-bearer route shape, and the workspace's
  own open rule. It adds no new layout rule.
- `docs/engineering-principles.md` 4 (resilient and never silent): every
  outcome is reported to the agent. 3 (validate at boundaries): zod on the
  route body, the answer body, and the bus event.
- Most recent precedent: `bbx chat ui` (`src/cli/commands/chat/ui.ts`,
  `src/webapp/routes/chat/ui-routes.ts`, `ui-scan-request-handler.ts`).

## What already exists

- **Pending browser request**, `src/core/pending-browser-request.ts:1-23`:
  "the generic primitive behind CLI-long-poll → browser-tab round-trips … a tab
  that received the request and matched it POSTs an `ack()` first. If no ack
  arrives within `ackGraceMs` the request resolves `no-client`". Reuse as-is.
- **Agent-bearer request route + answer route**, `ui-routes.ts:107-160`
  (`verifyAgentBearer`, `createPendingBrowserRequests`, `emitTransient("ui-scan-request", …)`,
  disconnect handling). Copy the shape into a new `open-routes.ts`. A shared
  helper across three routes is not in scope (NOT in scope).
- **CLI long-poll client**, `src/cli/commands/chat/ui.ts:25-80`. Copy the shape.
- **Client dispatch**, `ws.ts:179-189`: the WS handler dispatches
  `ui-scan-request` to a handler with the view's `sessionId`. Same for the new
  event, but through a callback from `shell.tsx` (like `onScreenshotRequest`,
  `ws.ts:109`), because the handler needs the workspace.
- **Session matching**, `screenshot-request-logic.ts:43-56`
  (`matchesRequestSession`, `isRequestExpired`). Reuse.
- **Workspace open**, `provider.tsx:256-263`: `open(incoming, hint)` builds an
  `openCard` action and dispatches it. `dispatch` focuses the card panel when
  the effect is not `none` (`provider.tsx:242-251`); the store's own dispatch
  does not, which is how arrival leaves the cursor in the composer. The
  agent open uses the store's dispatch. `InteractiveChat` always has a workspace:
  `shell.tsx:241` `invariant(tabs, "InteractiveChat requires WorkspaceProvider")`.
- **Ref resolution**, `src/core/chat/strip.ts:65-76` `resolveStripCard`:
  `parseRef` → `resolveRefPath` → `containWithinBox` → `realpathContained` →
  `isFile`. Factor its first half into `resolveExistingCard` and have the strip use it.
- **Chat link target parsing**, `src/frontend/src/lib/view-url.ts:162`
  `resolveContentTarget(basePath, href)` (not `parseViewUrl`, which does not
  split `#`). Reuse on the client so the argument takes the chat-link form
  (`path?param=…#fragment`).
- **Channel**, `lib/chat-channel.ts:40` `currentChatChannel()`. Reuse in the answer.
- **Card pane render**, `WorkspaceCanvas/view.tsx:65-90` (`WorkspaceCard`): tab
  row, then `role="tabpanel"`. Unchanged: the reason shows in the chat, not on the card.

## Prior art (external)

No decision here depends on an external premise. The mechanism is internal
(bus event, long-poll, workspace reducer). No search done.

## Ontology

- **open request**: one agent call to show a card. Identified by a server-minted
  request id. Bus event `open-card-request { requestId, session, target, why, expiresAt }`.
  Not a stored record. Points at a chat session and a card.
- **target**: the chat-link form of a box file, `path[?params][#fragment]`. The
  server checks the path. The client parses the whole string with `parseViewUrl`.
  Existing noun: `ViewTarget` (`lib/view-url.ts`).
- **why**: one line, 1–200 characters, required. Shown in the opened row. Not
  stored in the card; it lives in the transcript as the command's output. Required because
  the boxholder asked for a "why" and an unexplained view change is the
  James situation; reviewer (codex) argued for optional — flagged to the
  boxholder.
- **opened row** (boxholder, 2026-12-06: "open should show up prominently in
  the chat … not hidden or folded in"; "I don't think it needs the message on
  the bottom"): a row in the reply where the open happened, "Opened <card
  title> · <why>". The client reads it from the tool result: `bbx chat open`
  prints `shown …` and `why: …` (`formatCardOpenResult`), and
  `assistant-parts.ts` parses that (`parseCardOpenResult`) into an `opened`
  group that ends the activity group before it. Only a confirmed open makes a
  row; anything else stays a folded step. Shown even with prose hidden.
- **place and state in the target** (boxholder, 2026-12-06: "you need to be
  able to set state. Or... scroll to a heading in Markdown"): the target takes
  the chat-link form, so `#<heading id>` or `#/Section/Path` scrolls to that
  place (`lib/fragment-target.ts:1-20`, jump at `FileView/view.tsx:263`), and
  `?viewState=<percent-encoded JSON>` sets a view's state (`prompts.ts:120`).
  On a card already open, the reducer keeps the mounted view and takes the new
  fragment or state (`state-reducer.ts:22-35`). Browser-verified for both, on
  a fresh open and on a re-open of a card already in front.
- **placement**: where the card landed, `beside-chat` (desktop layout) or
  `foreground` (phone layout, `workspace.mobile`). Reported instead of
  inferring from the channel, whose breakpoint differs from the workspace's.
- **outcomes**: `shown` (with placement and channel), `no-client`, `timeout`, `failed`
  (with reason), and the route refusal `not-found`. Session liveness is not
  checked (as in `ui-routes.ts`); a dead session has no tab and resolves
  `no-client` (see Failure modes).

## Tracks / scope

### Track 1: server route and CLI

- **What:** `POST /api/chat/open/request` (agent bearer) and
  `POST /api/chat/open/:requestId` (the tab's answer). CLI
  `bbx chat open <target> --why <text> [--session <id>] [--timeout <s>]`.
- **Why:** the agent needs a call with a typed result.
- **Direction:** request body `{ session, target, why, timeoutMs? }`, strict.
  `why` is trimmed, newlines become spaces, 1–200 characters. The path part of
  `target` resolves through `resolveExistingCard` (factored from the first
  half of `resolveStripCard`: exists, contained, a `.card` with a type); a
  refusal answers 422 with the strip's refusal message (`no card at …`,
  `… is not a card`). A `viewState` query value must parse as JSON and pass
  `validateViewState` (`src/shared/view-state.ts:32`), else 422
  `{error: "bad-view-state"}`: the client drops an invalid one with only a
  console warning (`view-url.ts:111-119`), which would read as `shown`. Then the route parks a pending
  request (ack window 2 s, default timeout 15 s) and emits the transient event
  with `target` rewritten to the canonical path plus the original query and
  fragment. Answer body: `{ack: true}` | `{shown: true, channel}` |
  `{failed: string}`. Responses: 200 `{shown: path, placement, channel}`, 504 `no-client`,
  504 `timeout`, 502 `failed`. CLI prints `shown: <path> (<channel>)` and
  exits 0; every other outcome prints one line and exits 1. The `no-client`
  line tells the agent to link the card instead.
- **Vocabulary lock-ins:** command `bbx chat open`, option `--why`, event
  `open-card-request`, routes `/api/chat/open/*`.
- **Depends on:**
  - `emitTransient` exists and the WS forwards transient events to tabs:
    `ui-routes.ts:138` `eventBus.emitTransient("ui-scan-request", …)`, received
    at `ws.ts:179`. The new event needs a schema entry beside
    `schemas.ts:121`.
  - `resolveStripCard`'s resolution steps, `strip.ts:69-75` (quoted above).
  - The CLI's session id: `resolveChatSessionId()` (`ui.ts:43`).
- **First chunk:** `resolveExistingCard` factored out of `strip.ts` (strip tests
  still pass), the event schema, the route, its test file.

### Track 2: client handler, open without focus, opened row

- **What:** a handler in `InteractiveChat/open-card-request-handler.ts`. It
  acts only when the session matches, the request has not expired, and
  `document.visibilityState === "visible"`. It records the workspace's
  conversation identity, posts the ack, and continues only on a 200 (a 404
  means the server already settled, e.g. `no-client`). It rechecks expiry,
  visibility and the identity (the person may have switched conversations
  during the ack), opens `resolveContentTarget(undefined, target)`, and posts
  `{shown, placement, channel}`. A throw, or a changed page or conversation,
  posts `{failed}`. Two visible tabs on one session both open the card; the
  first answer wins.
- **Why:** the tab holding the chat is the only place that can open a card.
- **Direction:** `useChatWs` gets an `onOpenCardRequest` callback, made by
  `useOpenCardRequests(sessionId, workspace)` in the handler file.
  `WorkspaceProvider/agent-opens.ts` (`useAgentOpens`) adds `openForAgent`
  and `workspaceIdentity` to the workspace context. `openForAgent` normalizes the target as `open` does, dispatches the
  same `openCard` action through the store's own dispatch (which moves no
  keyboard focus, as arrival does, `provider.tsx` `arriveAtPlace`), writes the
  same history entry, and reads placement from the
  resulting projection: `foreground` when no transcript is visible (phone
  layout, or desktop focus layout), else `beside-chat`. The chat's
  `CardOpenedRow` renders the `opened` group: an icon, "Opened", the card
  title as a button that opens it again, and the reason.
- **Vocabulary lock-ins:** row text "Opened <title> · <why>"; result lines
  `shown <where>: <target> (<channel>)` and `why: <reason>`.
- **Depends on:** `resolveContentTarget` (`view-url.ts:162-169`) splits
  `ref.path`, query and `#fragment` (`parseViewUrl` does not split `#`);
  `provider.tsx:256-263` and `:242-251` (quoted above);
  `WorkspaceCanvas/view.tsx:74-90` layout; `ws.ts:109,120` callback pattern.
- **First chunk:** the pure decision `openCardAnswer` (match/expiry → act or
  ignore) with its test, then the provider hint and the opened row.

### Track 3: agent guidance

- **What:** one paragraph in the chat system prompt beside the strip text
  (`prompts.ts`, the `strip` paragraph). Plus an `agent-changes.md` entry, a
  courseware runner line ("`material` … open the card with `bbx chat open`"),
  and a knowledge-audit entry.
- **Direction (prompt text):** "`bbx chat open <card> --why "<reason>"` opens
  an existing card beside the chat, as if the person clicked a link to it, with
  your reason shown under it. Use it for a card the conversation is about to
  use (the exercise, the figure you are explaining) or one the person asked to
  see; otherwise link it. It prints `shown`; anything else means it is not on
  screen, so link it in your reply."
- **Depends on:** `prompts.ts:166` (the strip paragraph) and
  `skill.ts:105` ("`material` (open the card it refs under `material/`)").

## Could this be simpler?

Simplest: a `<open card="…" why="…"/>` chat output tag the frontend acts on as
the reply streams. It needs no route. It fails on three counts. The agent gets
no result, so with no client it never learns to link instead (principle 4).
A tag replays when the transcript reloads, so it re-opens old cards unless
more state is added. And it does nothing in a background turn with the tab
closed, with no signal. The CLI costs one route pair, and both halves copy an
existing shape.

Simpler on the client: skip the opened row. That fails the boxholder's "why" and the
James situation: the view changes and nothing says why.

## Subplans

None. The design is inline above.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| Target missing / outside box / not a card | Planned route test | `resolveExistingCard` → 422 | Clear (`no card at …`) |
| No visible tab holds the session (closed, backgrounded, background turn) | Planned route + handler test | hidden tabs ignore; ack window → `no-client` | Clear, with "link it instead" |
| `?viewState=` malformed | Planned route test | 422 `bad-view-state` | Clear |
| `#fragment` names no heading | — | `FileView`'s existing missing-section state (`view.tsx:263`) | Clear on screen; agent sees `shown` |
| Ack arrives after the server settled `no-client` | Planned handler test | ack 404 → tab does not open | Clear |
| Opened, but the answer POST is lost | — | → `timeout`, worded "may be open; link it" | Clear |
| Session id not live on the server | — | Not checked: a dead session has no tab, so it resolves `no-client` | Clear |
| Tab acked, then `open` threw | Planned handler test | `{failed: reason}` | Clear |
| Tab acked, answer POST rejected | — | handler posts `failed` once, as `ui-scan-request-handler.ts:184-193` | Clear |
| Two visible tabs hold the session (web + iOS) | Planned route test | Both open; first answer wins, second gets 404 quietly | Clear (agent sees first placement) |
| Request arrives after `expiresAt` | Planned handler test | ignored → `timeout` | Clear |
| Old frontend without the handler | — | no ack → `no-client` | Clear |
| Agent calls it outside a chat (wakeup) | — | CLI: "no session" exit 1 (`ui.ts:43-48` shape) | Clear |

No critical gaps.

## Agent-flow / user-flow edge cases

Walk (desktop, card already beside the chat), hops: CLI POST →
`open-routes.ts` resolve → `emitTransient("open-card-request")` → WS →
`ws.ts` dispatch → `onOpenCardRequest` → ack POST → `workspace.open(…,
{focus:false})` → reducer `openCard` adds tab to pane opposite transcript
(`state-model.ts:196`) → answer POST → pending resolves → 200 → CLI prints
`shown` and `why` → tool result in the transcript → `groupIntoParts` makes
an `opened` group → `CardOpenedRow`. Way out: close the tab; the row stays.

- **Wrong tag / wrong field:** `bbx chat strip set` vs `bbx chat open`. The
  prompt paragraph puts them side by side: strip is a walk-through bar, open is
  a card beside the chat. ADDRESSED (Track 3).
- **Stale ref:** card moved between check and open: the pane shows the
  FileView's own missing-file state. Accepted; the window is milliseconds.
- **Two agents:** only the chat agent has a session id. ADDRESSED.
- **Hand-edit drift:** not applicable; nothing is written to disk.
- **Fabricated free-form value:** `why` is the agent's own words about its own
  action, shown as such ("Opened from chat"). ADDRESSED.
- **Validation error UX:** one line per outcome, each naming the next step.
  ADDRESSED (Track 1).
- **Partial migration:** none; new surface.
- **Stored state that never clears:** none. The opened row is the
  transcript's own record of the tool call. ADDRESSED.

## NOT in scope

- A shared helper for the three long-poll routes (screenshot, ui, open):
  considered; it touches two working routes for ~20 lines each. File an issue
  if a fourth appears.
- Opening several cards at once, choosing a pane, or closing cards: one card,
  the workspace's own rule.
- An "offer instead of open" setting: deferred until someone finds opens
  unwelcome (Trust).
- View-state transitions for "show me" links: the 2026-11-09 issue's scope.
- Native iOS changes: the iOS app renders the web workspace in its web view,
  and the handler runs there. `ws.ts` is web code. No bridge or mobile-contract
  surface is touched (`beebox/docs/mobile-contract.md` unchanged).

## Open design questions

None blocking. Lean recorded for later: if agents over-use it, the next guard
is a per-turn limit of one open, enforced on the route.

## Knowledge audits

New agent-facing concept. Add a `knows_directly` entry in
`beebox/src/dev/knowledge-audits.yaml`: "In a tutoring chat, the next lesson
segment is a material card; what do you do to show it, and what if the command
says no-client?" Expected: `bbx chat open <card> --why …`; on `no-client`, link
it. Run before landing.

## What will hold this after it ships

- Route: `test/webapp/routes/chat/open-routes.test.ts`, modeled on
  `ui-routes.test.ts`. Covers 403, 400, 422, `no-client`, `shown`, `failed`,
  and first-wins.
- `resolveExistingCard`: covered by the existing `test/core/chat/strip.test.ts`.
- Client handler, with injected network and workspace:
  `src/frontend/test/components/chat/everywhere/InteractiveChat/open-card-request-handler.test.ts`
  (session, visibility, refused ack, hidden or switched after the ack, a
  throwing open, the `#fragment` and `viewState` parse).
- Opened row from the tool result, and no row for a failed open: `src/frontend/test/components/chat/assistant-parts.card-opened.test.ts`.
- Focus kept in the composer, placement, and the opened row: verified in
  the browser (no provider-level harness exists) and shown in the exhibit.

## Implementation order

1. `resolveExistingCard` refactor + strip tests (commit).
2. Event schema, `open-routes.ts`, registration, route tests (commit).
3. CLI `bbx chat open` + wiring in `chat/command.ts` (commit).
4. Client handler, provider hint, opened row, ws/shell wiring,
   handler test (commit).
5. Guidance: prompt paragraph, `agent-changes.md`, courseware line, knowledge
   audit entry; `pnpm lint:guide` (commit).
6. Browser verification on test1 (desktop + phone width), exhibit.

## Rollout shape

New surface, no data shape change, no migration. Tests are named above; done
when they pass, typecheck and layout-check are clean, and the browser walk
shows the card opening beside the chat with the note, focus left in the
composer, and `no-client` with the tab closed.

## Review log

Round 1, codex gpt-6.2-astra (`scratch/cross-model/agent-open-card-plan.r1.md`,
not committed). Accepted: hidden tabs must not act (#2); ack must be accepted
before opening (#4); eviction and focus-layout claims corrected (#5, #3 in
part); `resolveContentTarget` instead of `parseViewUrl` (#6); cards only (#7);
report placement, not only channel (#8); notes scoped to the conversation and
the tab's life (#9); `open-card` is attention, not a receipt (#10). Kept with
reason: the required `--why` and the note (#1), flagged to the boxholder; the
open in desktop focus layout (#3), as a click does.

Round 2, codex gpt-6.2-sol on the diff (`scratch/cross-model/agent-open-card-diff.r1.md`,
not committed). Fixed: a conversation switch during the ack could land the
card in the other conversation (identity recheck); the server validated the
first of repeated `viewState` values while the browser applies the last;
`openForAgent` skipped Browse target normalization; the request deadline used
the simulated box clock. Accepted as a limitation: re-opening the exact
heading a card already holds does not scroll again (`useFragmentJump.ts`
documents this for clicks; fixing it needs a per-open token through
`ViewTarget`). Flagged to the boxholder.
