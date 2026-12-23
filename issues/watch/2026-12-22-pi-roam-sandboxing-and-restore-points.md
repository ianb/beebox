---
title: "Re-read Pi Roam when it ships sandboxing or restore points"
workstream: unattached
area: beebox
labels: [competitive-research]
filed-by: agent
discovered-by: agent
discovered-in: worktree-research-pi-roam — both are announced or planned, and unbuilt at the commit read
---

**Trigger:** Pi Roam ships one of these ([changelog](https://pi.dev/changelog),
[source](https://github.com/earendil-works/pi/tree/main/apps/roam)):

- sandboxing for agents or plugins, which the launch post announces;
- an automatic restore point before a plugin update, which `docs/data.md` names
  as unbuilt.

**Re-check:** how the sandbox separates plugin code from the server's data, for
[isolate view and figure code](../decisions/2026-11-13-isolate-view-and-figure-code.md)
and [schemas in the server process](../bugs/2026-10-30-box-schemas-load-inside-the-server-process.md);
and what a restore point does with data written after it, for
[undo the last change to box code](../features/2026-12-22-undo-the-last-change-to-box-code.md).
Also check whether a plugin that crashes the server is now turned off by itself.
Write a follow-up note under `research/pi-roam/`; do not edit the 2026-12-22
snapshot.
