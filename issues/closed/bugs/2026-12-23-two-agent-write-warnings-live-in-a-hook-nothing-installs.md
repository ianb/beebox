---
title: "Two warnings for agent edits never fire: they were added to a hook nothing installs"
workstream: bug-burn-down
area: beebox
labels: [agents, card-validation, hooks]
filed-by: agent
discovered-by: agent
discovered-in: worktree-code-accounting-survey — reading core/ for the code ledger
resolution: implemented
---

**Closed (implemented, 2026-12-26):** Both warnings now come from `bbx validate --hook`, and the unused `cardValidatorHook` is removed. Codex app-server and Pi runs report only paths, so they get the Drive warning but not the third-person one.

`cardValidatorHook` in `beebox/src/core/sdk-hooks.ts` checks a file after an
agent writes it. Only two tests import it. Commit `31bb42a50` (2026-08-13)
removed it from both agent run paths and replaced it with the plugin hook
`bbx validate --hook` (`beebox/plugins/beebox-claude/hooks/hooks.json`, code in
`beebox/src/cli/validate-hook/command.ts`).

Two warnings were added to the old hook after that date. The new hook has
neither, so an agent in a box never sees them:

- **Edits to a synced Google Drive document** (`178042870`, 2026-09-15). The
  warning says that the file mirrors an upstream document and that the edit will
  be pushed. It was written after such edits destroyed two Google Docs.
  `connectorOwnedEditWarning` has no other caller.
- **Third-person wording in a card the person reads** (`3d281fc6d`,
  2026-10-09), such as "the user" or "the boxholder". `thirdPersonWarning` has
  no other caller.

The tests pass because they call the old hook directly.

Checked by search and git history at `0bf3514e5`; no agent was run. The other
protections in the Drive commit, which stop lint from gating synced markdown,
were not checked here.

If the warnings move to `bbx validate --hook`, the rest of the old hook (about
138 lines) has no use. A related report assumes that the third-person check
runs:
[Cards refer to the person as "they"](../../bugs/2026-10-09-cards-refer-to-the-person-as-they.md).
