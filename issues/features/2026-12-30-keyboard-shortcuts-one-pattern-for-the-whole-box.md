---
title: "Keyboard shortcuts: one pattern for all of Bee Box, not one per page"
workstream: unattached
area: beebox
needs: [design]
labels: [keyboard, views]
filed-by: agent
discovered-by: Ian
discovered-in: worktree-app-cards
---

A box agent gave one page its own single-key shortcuts. They work only when the
card has the keyboard, and the message box takes the keyboard when a page opens.
A change that gave the keyboard to a full-screen card was built and taken out
before it landed (branch commit `79dfb024d`).

The developer's direction, 2026-12-30: no work on shortcuts now. If there are
to be any, they are handled globally and given out reasonably, with one pattern
across Bee Box. A page does not choose its own keys.

## To decide when this is taken up

- Who gives out keys, and what a page may ask for.
- Which keys the app keeps. Its own are in
  `beebox/src/frontend/src/components/chat/shortcuts.ts`.
- What a single letter does while the message box has the keyboard.
- How a person sees which keys work.
- Whether the guidance for box agents says now that a page adds no shortcuts. It
  says nothing about them today.
