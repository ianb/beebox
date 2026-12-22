---
title: "box: comment on an interactive figure with its state attached, so the agent can see (or rerender) what the person saw"
workstream: figure-point-select
area: frontend
filed-by: agent
discovered-by: boxholder
discovered-in: worktree-canvas-brushes — keyboard focus discussion after the cavern game (2026-11-24)
resolution: implemented
---

**Closed (implemented, 2026-12-21):** Built as a selection, per beebox/docs/implemented-plans/figure-point-select.md (9a079b461, 10cbb2f4e). The message carries the point, a state line and a replay file that bbx figure run --at renders, from dapple's recording() rather than the activity log. It points at a spot; there is no separate comment control. Only dapple figures record state.

Needs a design pass with the boxholder before any plan.

The boxholder: "it would be cool if I could 'comment' on an interactive and actually comment with all the state, which is roughly what activity logs are supposed to show. Though the state might be noisy, like it might need filtering before being logged. Though also... complete state means the agent could actually rerender the interactive."

What exists to build on:
- The activity log (`beebox/docs/implemented-plans/activity-log.md`) already records each handled event from a dapple figure, with the sketch's `activity(model)` export as the sketch-written filter of its state.
- dapple runs are deterministic: a seed, the params and an events file reproduce every frame headlessly (`cli run`). A comment carrying the seed, the params and the event log since load would let the agent rerender exactly what the person saw, at the frame they commented on, without serializing the model.

Open design questions:
- what the comment carries: the filtered `activity(model)` for the agent to read, the replay (seed, params, events) for exact rerendering, or both;
- how to compress the event log (pointer moves dominate it) and cap its length;
- where the comment control lives, and whether it can point at a spot on the figure;
- figure types other than dapple, which may offer only part of this.
