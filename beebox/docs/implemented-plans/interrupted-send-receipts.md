---
title: "Interrupted chat sends: ask the box before calling them failed"
status: implemented
workstream: codex-cold-send
issues: []
---
# Interrupted chat sends: ask the box before calling them failed

A web chat send whose page reloads before the ack comes back shows a
"Delivery was interrupted" card, even when the box goes on to accept the
message. A send whose network request dies while the page is in the
background is retried once after 2 s and then shown as failed. This plan
makes the saved row clear itself once the conversation shows the message
with the same message id, and makes a backgrounded send wait for the page to
come back before it retries. Round 1 review (codex gpt-6.2-sol) replaced a
proposed receipt endpoint with the acceptance record the box already returns.

**Status (2026-12-09, boxholder decisions):** Track C shipped in its smallest
form: the one existing network retry waits until the page is shown and
online, before and after its 2 s pause, and covers the response-body read.
The retry count stays at one (boxholder: "Eh, it's fine"). Track B (clearing
the recovery card after a reload) was declined by the boxholder ("That's
okay, that part generally went okay"); the round 2 findings on it (box-confirmed
acceptance through history reconciliation, replay between bootstrap and
subscription, exact session matching for a first send) are kept here as the
starting point if it is reopened. The server fix on this workstream (exact
session check without building the whole chat list; scoped Codex plugin
list) cuts the window that leads to the card from about 100 s to about 1 s.
Re-registering the Codex plugin after a deploy prunes the release it pointed
at; this takes under a second and the boxholder accepted it ("Yes, a second
is fine"). Codex's `config.toml` is not edited.

**Issues addressed:** none. Searched `issues/` (open) for "delivery was
interrupted", "pending-web-sends", "receipt-pending", "499", "send …
background". Related only: `issues/code-quality/2026-10-08-pending-send-recovery-copy-size.md`
(size of the same recovery copy; not changed here).

## Design

No design section: this restores the decided meaning of the recovery card
(`pending-sends.ts:4`, "Completed WEB emissions held for delivery") — a card
for a message the box may not have. The only new visible text is one status
line inside the existing card ("Delivery unconfirmed…").

## Smallest fix and budget

Smallest fix: clear a saved row whose message id appears in the
conversation the page already loaded. `chat.bootstrap` returns the box's
recently accepted messages with their ids (`bootstrap-procedure.ts:178-185`,
`pending: acceptedFor(...)`; `accepted-messages.ts:230-243` copies
`messageId`). No new endpoint.

Tracks: B (page: clear saved rows the conversation shows; show its own
accepted message that arrives after load), C (page: network retry waits for
the page to be shown and online, and covers the response body).

Estimate: source and tests about 300 lines; authored docs about 20 (this
plan aside); generated output 0.

## Stated preferences this plan trades against

- Boxholder (handoff, 2026-12-09, paraphrase): the first message to an idle
  chat must not look failed; "having the page go to the background messing
  up the request isn't great either".
- `pending-sends.ts:4`: "No load path sends anything." Kept: nothing here
  sends on load. Retry stays a person's action.
- Memory "Stop over-engineering rare failures": no new ledger or polling.

## What already exists

- Acceptance record on reload: `accepted-messages.ts` `readAcceptedMessages`,
  window `ACCEPTED_WINDOW_MS = 10 * 60 * 1000` (`:52`), each entry carrying
  `messageId`. Folded into the machine's `pendingMessages` by
  `mergeAcceptedIntoPending` (`chat-shared.ts:102`), which matches
  `(pm.messageId ?? pm.uuid) === entry.messageId`. Reuse.
- Own-user echo is dropped: `ws.ts:335` `} else if (currentUser &&
  userMessage.user.email !== currentUser.email) {` — only another user's
  message is appended. A reloaded page therefore never shows its own message
  accepted after load until a refresh. Change.
- Recovery store: `pending-sends.ts:112-113` makes a `pending` row
  `recovered`; `accepted(id)` removes it (`finish` → `remove`). Reuse.
- Recovery card: `FailedConversationSends.tsx:26` shows `rejected` and
  `recovered` rows. Reuse, with new wording for unconfirmed rows.
- Network retry: `api-chat.ts:452-463`, one retry after `setTimeout(r,
  2000)`; `response.json()` is read after the retry scope (`:466`).
  Change.

## Prior art (external)

No decision depends on an external premise beyond observed browser behavior:
a suspended iOS page's `fetch` rejects with `TypeError`, and timers pause
while hidden. Evaluated-only.

## Ontology

- **message id** (existing): the client's id for one send; equals the
  emission id and the optimistic copy's uuid.
- **saved row** (existing `PendingConversationSend`): a web send held in
  sessionStorage until accepted.
- **unconfirmed** (new wording, not a new status): a `recovered` row, or a
  `rejected` row whose rejection was not a definite refusal. The box may
  have it. No new stored field: the reason text changes.

## Tracks / scope

### Track B — clear saved rows the conversation shows

- What: (1) In `ws.ts`, an own-user `chat-user-message` with a `messageId`
  that the machine holds in neither `messages` nor `pendingMessages` is
  folded in as an accepted entry (new machine event `ACCEPTED_MESSAGE`,
  applied through `mergeAcceptedIntoPending`). (2) In `hook.tsx`, a saved
  row in status `recovered` or `rejected` is passed to `accepted(id)` when
  its target's controller snapshot holds an entry whose `messageId` (or
  uuid) equals the row id. (3) A `recovered` row reads "Delivery
  unconfirmed. If the box got it, it appears in the chat and this goes
  away. Retry is safe: the box ignores a copy it already has."
- Why: the incident's "failure" was this card; the box had the message.
- Depends on: Retry reuses the id (`hook.tsx` `onRetry` →
  `capture(row.binding)(row.emission)`; dispatch → `acceptEmission` uses
  `emission.id`; verified by round 1 reviewer and read). Bootstrap
  entries carry `messageId` (`accepted-messages.ts:239`, read).
- First chunk: pure `rowsShownInConversation(rows, entries): string[]` with
  a test; then the event and the hook.

### Track C — network retry waits for the page

- What: a network failure (`TypeError`) on the POST or on reading its body
  is retried with the same message id up to 3 times. Before each retry the
  page waits until `document.visibilityState === "visible"` and
  `navigator.onLine`, waits 2 s, and checks both again immediately before
  the POST. Startup-404 and maintenance-503 retries keep their own rules.
  When retries run out, the receipt is `rejected` without `definitive`, and
  the row reads as unconfirmed (Track B wording) rather than failed.
- Why: a backgrounded iOS page loses its request; one 2 s retry can run
  while still hidden.
- First chunk: `waitUntilShownAndOnline()` and the loop, with a test that
  hidden → visible → hidden during the wait yields one POST, after the page
  is shown again.

## Could this be simpler?

Simplest: Track B (2) alone — clear rows already shown at load. It fails on
the incident: the page reloaded before acceptance, so the load held no
acceptance and the own-user echo was dropped (`ws.ts:335`). B (1) is one
event. Track C is the boxholder's backgrounding request.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| Accepted more than 10 min before reload | no | row stays unconfirmed; Retry dedups (7-day claim) | clear |
| Row cleared but message not visible | planned (B) | clear only on a visible entry | n/a |
| Restore to draft, then the box accepts the original | no | row already removed by Restore; draft send gets a new id | accepted risk: the person chose to resend |
| Page never shown again | planned (C) | waits; no timer runs | clear: still sending |
| Retries exhausted | planned (C) | unconfirmed row | clear |

## Agent-flow / user-flow edge cases

Walk (the incident, after both fixes):
1. Person sends; `hook.tsx` stages a `pending` row; POST issued.
2. Page reloads before the ack; the box keeps handling the POST.
3. New page: the row loads as `recovered` (`pending-sends.ts:113`) and reads
   "Delivery unconfirmed…".
4a. Accepted before the load: bootstrap `pending` holds the id → machine
   `pendingMessages` holds it → hook clears the row.
4b. Accepted after the load: the own-user echo carries the id → B (1) adds
   it → hook clears the row.
Way out: never accepted → the row stays with Retry/Restore/Discard as today.

- Agent-facing edge cases (wrong tag, stale ref, hand edits, fabricated
  values, agent validation UX): not applicable, no agent surface.
- Two tabs, same user: B (1) also shows tab A's message in tab B, which
  today waits for a refresh. ADDRESSED.
- Stored state that never clears: none added.

## NOT in scope

- A "the box is waking" label at 30 s: the server fix (commit 9163f4806)
  makes the ack about a second; the slow-send log shows if it is needed.
- iOS native composer recovery (`NativeComposerView.swift`): separate store.
- Moving the server's in-flight claim before target resolution.

## Open design questions

None in the first chunks.

## Knowledge audits

No new agent-facing concept.

## What will hold this after it ships

Unit tests: the pure row-matching function; the machine event through the
machine's existing test pattern; the retry loop with a stubbed `fetch` and
`document` (`api-chat.send-refusal.test.ts` pattern).

## Implementation order

1. Track B pure function, event, hook; commit.
2. Track C; commit.

## Rollout shape

No data shape change. An old page ignores nothing new; a new page against an
old box behaves as today when bootstrap carries no ids.
