---
title: "The security report does not mention Codex connected services"
workstream: bug-burn-down
area: beebox
labels: [security, docs]
filed-by: agent
discovered-by: agent
discovered-in: worktree-bug-burn-down — connected services turned off by default for Codex runs
resolution: implemented
---

**Closed (implemented, 2026-12-28):** Done 2026-12-28: the report's egress table (§3) has the row, marked as not yet reviewed.

A box's Codex agents could use the services connected to the host's ChatGPT account.
A new per-box setting, `codexConnectedApps` in `_config/box.json`, now controls this and
is off by default (`beebox/src/services/codex-binary.ts`, `beebox/src/core/box/config.ts`).

`beebox/docs/security-report.md` has no row for it. Add one with the `security-report`
skill: what a box with the setting on can reach, and that every member of the box acts
through that one account.
