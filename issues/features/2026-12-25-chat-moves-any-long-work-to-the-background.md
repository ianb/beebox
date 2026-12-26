---
title: "Chat moves any long work to the background and keeps talking"
workstream: unattached
area: beebox
needs: [decision]
filed-by: agent
discovered-by: boxholder
discovered-in: worktree-fast-cheap-box, talking over the speed results, 2026-12-25
---

The boxholder noticed one model start a background process for anything long and
keep talking meanwhile, and found it "really positive". They see how tools are
offered, and the order an agent does things in, as a good direction for speed.

Today the chat prompt (`beebox/src/core/chat/session/prompts.ts`, "Build in the
background") asks for this only for machinery work of more than about a minute: a
view, a figure, a card type. Deep research and a sweep of many cards go to a job card,
which outlives the chat. Nothing is said about the work in between, such as a few
minutes of looking things up or reading, so it stays in the turn and the person waits.

The opening line made first words much faster on the replay bench but hardly moved
the answer itself. Moving long work out of the turn frees the chat for the next
message, which that line does not do.

## To work out

- Which work goes to the background: a rule by expected time, or by kind of work.
- What the person sees while it runs and when it ends, and how they stop it.
- Whether a result can arrive in the middle of another subject without confusion.
- Cost: a background agent loads its own context.
- Commits: `beebox/docs/plans/fast-cheap-box.md` Track 8 leaves a background agent's
  own edits alone, so that agent must commit them.

The bench can measure it, but has no such case yet: none of its 240 final chat runs
started background work. It needs long jobs with a second message sent while the
first is still running, on several models.

Related: [a long turn gives no sign of progress](2026-10-08-long-turn-gives-no-sign-of-progress.md).
