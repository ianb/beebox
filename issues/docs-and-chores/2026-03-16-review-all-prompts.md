---
title: "Review all prompts"
workstream: unknown
area: beebox
---

Read the prompts an agent receives, decide what is redundant, stale, or
misplaced, and comment. This is mostly the boxholder's judgment work.

`pnpm agent-context <situation> --box <box>` in `beebox/` prints one assembled
stack (chat or reactor), layer by layer, with word counts.
[The review procedure](../../beebox/docs/prompts/review.md) says where an
instruction should live and what to trim.

Known at filing time: `schema-gdoc` and `schema-gsheet` share restated guidance,
and several smaller passages repeat across prompts. Chat carried about 9.8k words
always loaded (2026-07-12).

2026-12-23: the browser page and report that listed every prompt were removed
unused, so this now works from `pnpm agent-context`.
