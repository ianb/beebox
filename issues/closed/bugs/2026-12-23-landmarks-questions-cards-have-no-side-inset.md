---
title: "Landmarks and Questions cards draw to the card edge, under the Properties tab"
labels: [tours]
workstream: bug-burn-down
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: worktree-tour-check — weekly tour check run run-20261223-164004
resolution: implemented
---

**Closed (implemented, 2026-12-26):** The Landmarks and Questions lists are now inset to match the card title.

The Landmarks and Questions system cards have no side inset. Their content
starts at the left edge of the card and ends at the right edge, at desktop and
phone widths. The card title above it is inset, so the two do not line up.

- Landmarks: the line "The places you jump to most." and the "Find a landmark"
  box touch both card edges. The box is as wide as the card (x 20 to 620 for
  both at the default window size). The Properties tab covers the right end of
  the box.
- Questions: the "The box decided for now" heading and text touch the left
  edge. On the right, the first lines run under the Properties tab, so part of
  the text is covered on desktop.

Settings, Admin and Storage show an inset in the same run. All of these cards
render through `SystemCardBoundary`
(`beebox/src/frontend/src/renderers/system-cards.tsx`). The bodies of the two
affected cards, `LandmarksList`
(`beebox/src/frontend/src/components/landmarks/LandmarksList.tsx`) and
`QuestionsList`
(`beebox/src/frontend/src/components/questions/QuestionsList.tsx`), start with a
`Stack` that has no padding.

The choice to make is where the inset belongs: in each list, or in the shared
boundary. Browse and History use the full card width for their own header
strips, so an inset in the shared boundary would change them too.

The 2026-12-16 run reported this as unconfirmed. No landing in the last 14 days
changed either list. No tour expectation failed.

## Evidence

- Tour `nav-pages`, checkpoints `landmarks`, `questions` and `news`, both
  viewports: `beebox/test/tours/.artifacts/nav-pages/2026-12-23T22-44-17-403Z/landmarks.desktop.png`,
  `landmarks.mobile.png`, `questions.desktop.png`, `questions.mobile.png`.

The artifacts directory is not committed; re-run `bin/tour nav-pages` to
reproduce.
