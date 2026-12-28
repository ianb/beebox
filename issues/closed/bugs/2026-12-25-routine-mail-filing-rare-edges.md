---
title: "Filing routine mail can lose an edit or touch another file in rare cases"
workstream: bug-burn-down
area: beebox
labels: [git, triage]
filed-by: agent
discovered-by: agent
discovered-in: worktree-fast-cheap-box — cross-model review of the mail move, 2026-12-25
resolution: implemented
---

**Closed (implemented, 2026-12-26):** Fixed: a symlinked attachment is not written through, and an unreadable card goes back to the inbox. Accepted as too rare: an edit in the same instant, and a half-staged mail.

`routineMail` is off by default. When it is on, `bbx wakeup` moves a mail card to
its landmark's folder and commits it
(`beebox/src/core/triage/routine/run/file.ts`). A source review by a Codex model
(`gpt-6.2-sol`) found these cases. None was reproduced, and each needs an unusual
box or a coincidence:

- **An edit in the same instant.** After a refused commit, the step reads the card,
  then writes the earlier text back. A save between those two is lost.
- **A card that becomes unreadable** after the move and before a refused commit is
  left in the landmark's folder, not returned to the inbox.
- **A half-staged mail.** If a person staged one version and then edited the file,
  taking the filing back drops the staged version. The edited file is kept.
- **A symlink among the attachments** that points to a document with a link to the
  mail: that document is rewritten.
