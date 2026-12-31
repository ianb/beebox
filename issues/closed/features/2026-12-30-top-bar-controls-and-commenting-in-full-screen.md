---
title: "A full-screen card hides the top bar: keep its controls behind one button, and keep commenting"
workstream: app-cards
area: beebox
needs: [design]
labels: [navigation, full-screen]
filed-by: agent
discovered-by: Ian
discovered-in: worktree-main — the developer's request of 2026-12-30
resolution: implemented
---

**Closed (implemented, 2026-12-30):** Resolved by 79dfb024d, 44017f41e and 8caabdad6: a full-screen card has Select content and a button that shows the top bar. The keyboard shortcut part was built and taken out on the boxholder's direction; it is in 2026-12-30-keyboard-shortcuts-one-pattern-for-the-whole-box.

When a card has the window (the desktop "focus" layout), the top bar is not
shown. The person keeps only the arrows to the pane's other tabs and the button
that leaves full screen. Each control in the top bar is out of reach until the
person leaves full screen.

## What the developer asked for

1. Each control of the top bar stays available while a card is full screen.
   The controls can be behind one button, so the card keeps the window.
2. Commenting stays available: the comment arrow button (point selection) can
   be used on a full-screen card without leaving full screen.

## What the top bar holds

From `beebox/src/frontend/src/components/AppNav/nav.tsx`:

- the place pill, with its landmark and folder menus
- the attention badges (questions, errors)
- the presence heads
- the point selection button (`PointSelection.tsx`)
- the profile menu: Settings, Admin, Web browser, the box page items, point
  selection, Source View, Debug Log, Reload, Sign out

The full-screen controls are the `bbx-companion-focus-controls` group in
`beebox/src/frontend/src/components/chat/workspace/WorkspaceCanvas/view.tsx`.

## Tensions

- One button that opens the whole bar is the smallest change. A menu that
  lists each control is a second copy of the bar, and the two copies can
  drift apart.
- The comment button is used often, and a person points at the card with it.
  It possibly belongs next to the leave-full-screen button, outside the single
  button, so that one press starts a comment.
- The attention badges tell the person that something waits. Behind a button,
  the person does not see them. The single button possibly needs to show that
  a badge is present.
- A card that works as an app wants each pixel. Any control on top of the
  card can cover the card's own controls. See the "Properties" tab report in
  [the app card issue](../../features/2026-12-29-app-cards-with-a-chat-attached.md).

## Related

- [A card that works as an app, with the chat attached](../../features/2026-12-29-app-cards-with-a-chat-attached.md)
  lists "The mark button is missing when a card is full screen" as reported
  and not decided. Item 2 of this issue decides it.

## Research (incomplete)

- [ ] Confirm in the browser which top bar controls are absent in full screen
      on desktop, and what the phone layout shows.
- [ ] Check that point selection works on a full-screen card once its button
      is reachable: the selection overlay, the coordinates, and the card
      reference sent to the chat.
- [ ] Check keyboard and screen reader access to the single button and to the
      controls behind it.
