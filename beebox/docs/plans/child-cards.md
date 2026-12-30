---
title: "Child cards: a link inside a card opens on top of it"
status: draft
workstream: app-cards
issues:
  - ../../../issues/features/2026-12-29-app-cards-with-a-chat-attached.md
---
# Child cards: a link inside a card opens on top of it

A card link clicked inside a card opens the target over that card, in the same
tab, with the first card shaded behind it. Closing it is the same as Back. This
is a trial of one navigation pattern, before a wider look at navigation.

**Issues addressed:** related, not resolved:
`2026-12-29-app-cards-with-a-chat-attached.md` (its aim), and
`2026-07-23-mobile-modal-not-split-pane.md` (the phone layout; unchanged here).

## Design

### Situations

- When Priya looks for something to cook, she wants to open a recipe, close it
  and open the next, so she can choose without a row of tabs to clean up.
- When she has chosen, she wants that recipe to stay while she cooks, so it is
  still there after she looks at another tab.
- When Juni compares two books from a shelf, he wants both open at once. He
  does not want the first to close (the case against a child).
- When Priya opens the shopping list from the recipe book, and then follows its
  link to the recipe book, she wants the book she left, not a second one.

### Right place, right time

| Situation | Act, show, or quiet | Surface and card | Attention |
|---|---|---|---|
| Browsing | show on the click | the target, over the card that holds the link | takes the pane; the first card stays in sight |
| Cooking | nothing more | the child stays on its tab | none |
| Comparing | show in the strip | its own tab, by Cmd-click or a button | waits to be found |
| A link back | show the card below | the card already underneath | takes the pane |

### Spirit

- **Serves:** "It should feel like a place": you step into a thing and back out.
- **Risks:** "You should be able to see the gears": a card over a card can hide
  where you are. Guard: the first card and its tab stay visible, and the close
  control names it ("Back to Recipe Book").

### Trust

Shows only; takes no action.

### When it goes wrong or does nothing

A target that does not exist shows the usual missing-card message in the child,
with the same close control. A saved layout whose parent is gone shows the
child as an ordinary tab.

### Walkthrough

1. The recipe book is open beside the chat, on a shelf, second page.
2. Priya clicks a recipe. It opens over the book. The strip still shows one
   tab, the book. The book is shaded around the recipe's edges.
3. She closes it with the ×, Escape, Back, or a click on the shade. The book is
   on the same shelf and page, scrolled where it was.
4. She opens another and presses "Open in its own tab". It joins the strip.

## Smallest fix and budget

Smallest fix: the recipe book draws the recipe inside itself (`<CardRef embed>`).
That repairs one view, and each view must repeat it. The chosen design changes
the one place where links inside a workspace card open. No box file changes.

Estimate: source and tests 650, docs 60, generated 0.

## Stated preferences this plan trades against

- Boxholder: "Child, but rendered in a way that is overtly a child, where you
  kind of 'close out' of it to mean the same thing as 'back', and there's some
  shadowboxing". And: "There would have to be something akin to cmd-click to
  open it in a tab, but also maybe a card can be promoted to a tab."
- Minimal invented concepts: one optional field on a tab; no new layout kind.
- Depth is not limited in the trial. Hub and leaf cards, and what the agent's
  opens do, are left for the navigation study.

## What already exists

| Thing | Where | Reuse |
|---|---|---|
| The one handler for links inside a workspace card | `WorkspaceCanvas/view.tsx`, `onNavigate` on `FileView`; it already passes `originatingPane` | extend |
| Tab registry keyed by path; one tab for each card | `workspace/state-model.ts`, "Path is the tab identity domain" | reuse; a child is an entry in it |
| Back restores a snapshot of the whole arrangement | `WorkspaceProvider/provider.tsx`, `projectHistory` | reuse |
| "Close is Back" when the entry before is the right one | `history.ts`, `shouldRestoreMobileWithBack` | copy the idea |
| Card roots that stay mounted | `WorkspaceCanvas`, keyed by path | reuse |

## Prior art (external)

None needed: no decision depends on an external premise. `inert` is already used
on hidden cards.

## Ontology

- **Tab** (exists, `SidecarTab`): an open card. Identified by its path.
- **Child**: a tab with `over`, the path of the tab it lies on. It is in the same
  pane as that tab, is not in the strip, and cannot be pinned.
- **Root**: a tab without `over`. The strip lists roots.
- **Chain**: a root and the children stacked on it. A tab has at most one child.
  The pane's `activePath` is always the top of its chain.

## Tracks / scope

### 1. State

`SidecarTab.over?: string`. New `workspace/child-cards.ts` holds the chain
helpers: `rootOf`, `topOf`, `chainAbove`. In the reducer:

- `openCard` gains `over?: string`, the card that held the link.
  - The target is below it in its chain: close what lies above the target.
  - The target is a root elsewhere: select it, as today.
  - Otherwise: remove any child already on `over`, then put the target there. If
    it was a child elsewhere, it leaves that place and what lay on it closes.
  - `full` or an explicit `destinationPane`: open as today, with no child.
- `openCard` gains `background?: true`: add a root tab, change nothing in view.
- `promoteTab { path }`: drop `over`; it becomes the last root of its pane, on
  view. What lies on it stays on it.
- `closeTab` on a child shows the tab below; on a root it closes the chain.
- `selectTab` on a root shows the top of its chain. `stepTab` steps by root.
- `moveActive` moves the chain. Eviction counts roots and removes whole chains.
- `retargetCard` renames `over` references.
- `normalizeWorkspaceState` drops an `over` that names a missing tab, a tab in the
  other pane, a cycle, or a parent that already has a child: that tab is a root.

Storage writes `over` only when set. A layout saved before this has none and
reads the same. An older client drops the field and shows tabs.

### 2. Opening and closing

- `WorkspaceCard`'s `onNavigate` passes `over: tab.target.path`.
- Cmd-click or Ctrl-click on a link to a card inside a workspace card opens a
  background tab in the app. Today it opens a browser tab; middle-click and
  Shift-click still do. One handler on the panel.
- Closing with ×, Escape or the shade goes Back when the current history entry
  is the one that opened this child (`openedChild: path` on the entry).
  Otherwise it replaces the entry, as closing a tab does today.
- Escape is ignored in a text field and when the card already handled it.

### 3. Looks

The root stays drawn, inert, with its strip live. A flat tint covers its content.
The top child fills the area under the strip with an inset, 24 px on wide
screens, and on a phone only a strip at the top. A bar on the child holds "Back
to <name>" and "Open in its own tab". Cards between them stay hidden. No blur,
shadow or animation: a household screen on a Raspberry Pi shows these pages.

### 4. Text

`src/core/views/doc/files.ts`: `CardLink` opens over the view. A what's-new line.

- **Depends on:**
  - Every in-card link reaches `onNavigate`: `CardLink` → `makeOpenCard` →
    `onNavigate`; Markdown links → `onNavigate`. UNVERIFIED for lists that use
    `useOpenBeside` (they open in the other pane on purpose and stay so).
  - A card keeps its scroll position under `display: none`: UNVERIFIED; matters
    only for a chain of three.
- **First chunk:** track 1 with its tests.

## Could this be simpler?

Only Back and Cmd-click changes, with the child as a normal tab that closes
itself: it fails on the shading, which the boxholder asked for. A separate
overlay outside the tab registry: it fails on Back, on reload, and on the chat
knowing which card is in front, which all read the registry.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| Saved `over` names a card that is gone | planned | becomes a tab | clear |
| The card below is moved or renamed while a child is open | planned | reference renamed | clear |
| Two cards link to each other | planned | returns to the one below | clear |
| The 13th tab evicts a card with a child in view | planned | the chain in view is protected | clear |
| × after the child pushed its own history | planned | replaces; one Back press may show no change | accepted: harmless |

## Agent-flow / user-flow edge cases

- The agent opens a card: its own tab, as today. If the card is already a child,
  that child comes to the front. ADDRESSED.
- The chat's `open-card` names the child, since it is the card in front.
  ADDRESSED: `foregroundPath` reads `activePath`.
- The agent does not learn what lies below. DEFERRED to the navigation study.
- Phone: same state, one pane. ADDRESSED.
- Stored state that never clears: `over` goes with its tab, on promote, and on
  normalize. ADDRESSED.

## NOT in scope

- Hub and leaf rules, or a depth limit: use will show whether they are needed.
- What agent opens do over a child.
- Links in the chat, and the Browse, landmarks and full-page surfaces.
- Changes to the box's recipe book. It works as it is.

## Open design questions

- Should a link in a list that opens in the other pane on purpose
  (`useOpenBeside`) become a child? Lean: no, until someone misses it.

## Knowledge audits

No new concept for the box agent: `CardLink` keeps its name and use. None.

## What will hold this after it ships

Reducer tests for each rule in track 1, storage round trip, and a pure decision
for "close goes Back". One browser check on the test box, wide and phone, with a
made-up list view.

## Implementation order

1. State, storage and tests. 2. Opening, closing, history. 3. Looks, checked in
the browser. 4. Text. Then code review, screenshots, and the boxholder's word.

## Rollout shape

No data migration. It lands whole.
