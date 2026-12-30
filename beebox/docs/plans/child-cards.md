---
title: "Child cards: a link inside a card opens on top of it"
status: active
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
- One level deep, which the boxholder raised ("Maybe this is one level deep") and
  the plan review asked for: a link inside a child opens a tab. Hub and leaf
  cards, and what the agent's opens do, are left for the navigation study.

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
- A root has at most one child, and a child has none. While a root has a child,
  the pane's `activePath` is the child.

## Tracks / scope

### 1. State

`SidecarTab.over?: string`. `workspace/child-cards.ts` holds the helpers. In the
reducer:

- `openCard` gains `from?: string`, the card that held the link.
  - A target already open is shown where it is. Asked for from its own child, it
    closes that child. Asked for from anywhere else, its child becomes a tab.
  - A new target opens over `from` when `from` is a root. From a child, with
    `full`, or with a `destinationPane`, it opens as a tab.
- `openCard` gains `background?: true`: add a tab, change nothing in view.
- `promoteTab { path }`: drop `over`; it becomes the last tab of its pane.
- `closeTab` on a child shows its root; on a root it closes the child too.
- `selectTab` on a root shows its child. The arrows and the strip use roots.
- Moving, renaming and evicting a root carry its child. Eviction counts roots.
- `setViewport` to desktop keeps a child that was in front on the phone in front.
- `normalizeWorkspaceState` makes a child a tab when its root is missing, is in
  the other pane, is a child itself, or already has a child.

Storage writes `over` only when set. A layout saved before this has none and
reads the same. An older client drops the field and shows tabs.

### 2. Opening and closing

- `WorkspaceCard`'s `onNavigate` passes `from`. System cards (Browse, the
  dashboard) keep today's behavior, as the source and as the target.
- Cmd-click or Ctrl-click on a card link inside a workspace card opens a tab
  behind (`lib/card-link-click.ts`). The link widgets carry it, because only they
  know the full target. Middle-click and Shift-click stay the browser's.
- Closing with ×, Escape or the shade goes Back when the history entry records
  that the entry before it holds the arrangement the child opened over
  (`WorkspaceProvider/child-actions.ts`). Otherwise the child closes in place.
- A child writes no history entries of its own, so one Back leaves it.
- Closing a child never sends a question's "Not now".
- Escape yields to an open menu or dialog, a text field, and the card itself.
- Focus returns to the link that opened the child.

### 3. Looks

The root stays drawn and inert. The card in front draws the strip. Both desks
share the canvas's tab row and card row through `subgrid`, so they line up. A
flat tint covers the root, and the child starts low enough that the root's title
shows. A bar on the child holds "Back to <name>" and "Open in its own tab". No
blur, shadow or animation: a household screen on a Raspberry Pi shows these.

### 4. Text

`src/core/views/doc/files.ts`: `CardLink` opens over the view. A what's-new line.

- **Not covered:** lists that open in the other pane on purpose
  (`useOpenBeside`), and a view's `navigate` prop, which goes to a route.
- **First chunk:** track 1 with its tests.

## Could this be simpler?

Only Back and Cmd-click changes, with the child as a normal tab that closes
itself: it fails on the shading, which the boxholder asked for. A separate
overlay outside the tab registry: it fails on Back, on reload, and on the chat
knowing which card is in front, which all read the registry.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| Saved `over` names a card that is gone | yes | becomes a tab | clear |
| The card below is moved or renamed while a child is open | yes | reference renamed | clear |
| Two cards link to each other | yes | returns to the one below | clear |
| The 13th tab evicts a card with a child in view | yes | the chain in view is protected | clear |
| The history entry was rewritten while the child was open | yes | closes in place; one Back press may show no change | accepted: harmless |

## Agent-flow / user-flow edge cases

- The agent opens a card: its own tab, as today. If the card is already a child,
  that child comes to the front. ADDRESSED.
- The chat's `open-card` names the child, since it is the card in front.
  ADDRESSED: `foregroundPath` reads `activePath`.
- The agent does not learn what lies below. DEFERRED to the navigation study.
- Phone: same state, one pane. ADDRESSED.
- Stored state that never clears: `over` goes with its tab, on promote, and on
  normalize. ADDRESSED.
- A half-typed answer in a child is lost only when the person closes the child or
  its root, as with a tab. ADDRESSED.

## NOT in scope

- Hub and leaf rules, or a second level: use will show whether they are needed.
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
