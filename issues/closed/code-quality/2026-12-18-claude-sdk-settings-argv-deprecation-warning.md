---
title: "Every SDK-started Claude Code session prints a settingsDelivery deprecation warning"
workstream: secrets-add-grant
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: worktree-secrets-add-grant — a `pnpm knowledge-audit run --filter secrets` run, 2026-12-18
resolution: implemented
---

**Closed (implemented, 2026-12-18):** 42870dad2: boxSessionSettings sets settingsDelivery initialize; settings go over stdin, no --settings argv

Each audit session printed this warning on stderr:

> [CLAUDE_SDK_SETTINGS_ARGV_DEPRECATED] DeprecationWarning: This app starts its own Claude Code (pathToClaudeCodeExecutable or spawnClaudeCodeProcess) and doesn't set settingsDelivery, so its inline settings or sandbox option go on Claude Code's command line, where other users of the machine can read them. ... set settingsDelivery: 'initialize', or set settingsDelivery: 'argv' to keep them on the command line.

Call sites that pass `pathToClaudeCodeExecutable` without `settingsDelivery`:
`beebox/src/core/agent/invoke/run.ts:92`, `beebox/src/services/claude-chat/core.ts:128`,
`beebox/src/services/scan-vision-claude/query.ts:134`,
`beebox/src/scripts/sdk-steering-probe/run.ts:91`.

Two consequences. The warning is noise in every run's output. And on a host
with per-box users, inline settings on the command line are readable by the
other box users, which the warning names as the reason for the change.

To check before fixing: the bundled Claude Code version is 2.1.327 or newer
(the warning says older versions cannot read settings from stdin), then set
`settingsDelivery: "initialize"` at each call site, or in one shared options
helper beside `sdk-binary-path.ts`.
