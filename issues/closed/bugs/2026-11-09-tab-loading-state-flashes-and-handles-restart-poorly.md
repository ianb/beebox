---
title: "A card tab flashes \"Loading...\" on fast loads and handles a box restart poorly"
workstream: bug-burn-down
area: beebox
labels: [frontend, loading]
filed-by: agent
discovered-by: Ian
discovered-in: "main checkout — boxholder report, 2026-11-09"
resolution: implemented
---

**Closed (implemented, 2026-12-26):** While the box restarts, an opening tab says the box is not answering and opens by itself when it is back. After about 211 s without an answer, the error with Try again appears.

The loading state for a card or file tab is weak in two ways.

**Flash on fast loads.** Most tabs load quickly, but `FileView` shows
`Loading...` as soon as `useFileData` reports `loading`
(`beebox/src/frontend/src/components/FileView/view.tsx`,
`pendingFileViewLabel`). A fast load shows a brief flash of text before the
card. The state should appear only when a load is slow, for example after a
short delay. A slow load should still show it.

**Box restarting.** When the box is down for a restart, a tab that opens has
no earlier body to show. It falls to `FileErrorState`, which shows the
failure in danger colors and a "Try again" button. The person must retry by
hand, and the error reads as a fault, not as a wait. The tab should recognize
that the box is restarting, say so, and load the card when the box is back.

Related: [box first load is slow](2026-10-07-box-first-load-is-slow.md),
[status and error text ignore card material](2026-10-24-status-and-error-text-ignore-card-material.md),
[motion in the app](../../exploration/2026-10-08-motion-in-the-app.md).

## Note 2026-12-26

**The flash is fixed.** The loading text now shows only after 300 ms
(`beebox/src/frontend/src/components/FileView/PendingFileView.tsx`).

**The restart part is mostly answered.** A load that the box does not answer is
retried for about 211 s, and a card's retry goes as soon as the box answers
(`a35cbd012`, 2026-12-01, `beebox/src/frontend/src/lib/trpc/transient.ts`). So a
card tab opened during a restart loads by itself. Two gaps remain:

- During the wait the tab says only "Loading…". It does not say that the box is
  restarting. The danger-colored error with "Try again" still comes after about
  211 s.
- A text file waits out each retry step, up to 30 s, because its fetch does not
  use the early retry (`textQuery` in
  `beebox/src/frontend/src/components/file-view-data.ts`).
