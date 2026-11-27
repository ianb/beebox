---
title: "On a phone, Show cards after going Back can leave a history step that does nothing"
workstream: print-viewport
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: worktree-print-viewport — cross-model review of the print fix
resolution: implemented
---

**Closed (implemented, 2026-11-26):** Fixed in cd147fe77: shouldRestoreMobileWithBack no longer requires returnRevision === revision - 1; history-index adjacency check remains.

On the phone layout, Show conversation pushes a history entry that records
the revision of the card entry it came from (`returnRevision`). Show cards
then goes Back only when that return entry is the one just before the
current entry (`history.ts:211`, the `10 !== 12 - 1` style adjacency check).
Otherwise it replaces the chat entry with another copy of the card entry.

A reachable sequence: open card A (revision 10), open card B (11), press
Back to A, press Show conversation (pushes 12 with return 10), press Show
cards. The adjacency check fails, so the chat entry becomes a second A
entry, and the next browser Back appears to do nothing.

The revision counter keeps counting after Back, so an entry reached by Back
is never "just before" the next push. Before print-viewport removed the
history write on a breakpoint crossing, a resize between Back and Show
conversation happened to renumber the current entry; the sequence above
needs no resize.

Source: `beebox/src/frontend/src/components/chat/workspace/history.ts`
(return-entry check) and `WorkspaceProvider/provider.tsx` (`dispatch` for
`showChat`).
