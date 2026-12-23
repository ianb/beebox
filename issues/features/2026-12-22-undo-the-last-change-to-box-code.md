---
title: "A person can undo the last change to the box's own schemas and views"
workstream: unattached
area: beebox
needs: [design]
labels: [views, schemas, competitive-research]
filed-by: agent
discovered-by: agent
discovered-in: worktree-research-pi-roam — neither Pi Roam nor Bee Box has an undo for agent-written code
---

When an agent's change to a schema or a view makes the box worse, I want to put
it back the way it was, so that I can carry on without explaining the problem to
the agent that caused it.

**Today.** Box code is in the box's git repository, so the history is there. The
app lists commits and shows diffs
(`beebox/src/webapp/trpc/routers/history.ts`), but nothing restores a version.
`bbx engine upgrade` reverts a failed upgrade; no command does it for box code. A
person who does not use git can only ask the agent.

**Shape to consider.** In the history, a change that touches `src/schemas/`,
`src/views/` or `src/lib/` offers "Undo this change". Undo makes a new commit and
never rewrites history.

**Open.**

- Cards. Cards written after a schema change may need the new schema. Undo should
  validate the affected cards first and say how many would stop being valid.
- Mixed commits. One commit often holds code and cards. Undoing only the code
  part is probably what the person means, but the label must say so.
- Uncommitted edits. View writes are not committed at once, so the last change may
  not be in the history yet.
- The agent. It must learn that its change was undone, or it may repeat it.

Source: [Pi Roam comparison](../../research/pi-roam/comparison.md), item 4.

**Direction (2026-12-22).** The developer wants some box-recovery problems solved
by [a management agent above the boxes](2026-12-22-management-agent-above-the-boxes.md).
It could do the undo when the box agent is the cause or is down. Whether a
person also gets a direct control is open.
