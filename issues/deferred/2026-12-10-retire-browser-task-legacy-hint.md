---
title: "Remove the retired browser-task hint once every box has retire-browser-task-2026-12"
workstream: web-data-sources
area: beebox
activate-on: 2027-03-10
category: code-quality
filed-by: agent
discovered-by: agent
discovered-in: worktree-web-data-sources, Track H
---

Migration `retire-browser-task-2026-12` converts each `*.browser-task.card` to
a `doc` card. Code that exists only for the old shape:

- `beebox/src/cards/retired-types.ts`, the `"browser-task"` entry: the hint a
  box agent sees when guidance written before the retirement names the type.

Safe to remove when every box that matters has `retire-browser-task-2026-12`
in `_config/migrations.jsonl`, production boxes included. Removed too early,
an un-migrated box shows "no schema registered for type browser-task" with no
pointer to source cards.

The migration was retired on 2026-12-23, after every known box had applied it;
its manifest name keeps a registry entry. Only the hint is left. It also covers
`memo`, and it costs two lines.
