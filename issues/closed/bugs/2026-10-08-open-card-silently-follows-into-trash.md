---
title: "An open card panel follows the card into the trash with no sign"
workstream: bug-burn-down
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: worktree-journey-walks-oct — A-lending journey walk, 2026-10-08
resolution: implemented
---

**Closed (implemented, 2026-12-26):** The agent took the lean of the question above: the open card stays and is marked In the trash. No Restore button yet.

In the A-lending walk the agent replaced a first-draft page ("Who has what")
with structured cards and trashed the draft with `bbx rm`. The page was open
beside the chat. The panel kept showing the same content, but its address
changed from `_content/lending/Lending_Ledger.doc.card` to
`_bookkeeping/trash/Lending_Ledger.doc.card` (shots 04, 05, 06). Nothing on
the panel said the card was now in the trash. The walker later asked whether
the page was gone; it was recoverable, but no control restores it
([report](../../../beebox/test/user-stories/journeys/A-lending/reports/2026-10-08.md), rows 14, 81).

## Mechanism

- Trash is a move into the box trash directory
  (`beebox/src/core/commands/trash/command.ts:137-138`; the header at `:4`
  says cards "can be restored manually").
- The workspace follows a moved card: `onMoved` calls `retargetCard`
  (`beebox/src/frontend/src/components/chat/workspace/WorkspaceCanvas/view.tsx:59`).
  A move into trash looks like any other move.

## Not obvious

The report did not confirm whether following into the trash is intended. The
choices: close the panel when the new path is under the trash directory, or
keep it and mark it "In the trash" with a restore control. The agent also did
not say where the page went until the walker had watched it vanish.

Re-reviewed 2026-10-30: Still true. The follow now happens through read-miss recovery (FileView/view.tsx useMovedCardRecovery, core/moved-card-recovery.ts, 0adddf91f) and WorkspaceCanvas/view.tsx:46; neither distinguishes a move into trash.

## Decision needed (2026-12-26)

Still true. Since 2026-12-26 an open text file follows a move as a card does, so
it also follows into the trash.

Question: when the box puts a page you have open into its trash folder, what
should the open tab do?

- **Close the tab.** The screen matches what the box did. You see the page
  vanish, and to get it back you must ask the box. Cost: small.
- **Keep the tab and mark it "In the trash", with a Restore button.** You can see
  what happened, keep reading, and undo it. Cost: medium. No restore action
  exists today, so it must be built.

Lean: keep the tab and mark it. The mark can ship first, without the button. It
fixes the silence, and a tab that closes by itself is a second surprise.
