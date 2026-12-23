# Agent SDK release applicability

This file is a cumulative, newest-first, beebox-specific view of Agent SDK
releases. The `sdk-update` schedule maintains it: the `run` script beside this
file parses the **Latest reviewed upstream version** line below to decide
whether there is anything to start a session for, so keep that line's shape,
and the persistent monitor session (`prompt.md`, also beside this file) reads
upstream release notes in light of the SDK surfaces beebox actually uses.
`bin/schedules list` shows its last runs. Paths below are repo-relative unless
they start with `src/` or `test/`, which are under `beebox/`. Applied
entries stay here because they can explain regressions and expose future
opportunities elsewhere in the code. The monitor automatically bumps settled
releases and immediately applies beebox-relevant security, memory, and
correctness fixes.

Three channels are assessed. **Runtime** is beebox's own use of the
SDK (`src/core/agent/`, `src/core/chat/session/`, `src/services/claude-chat/core.ts`,
`src/services/scan-vision-claude/core.ts`, `src/core/sdk-hooks.ts`). **Harness** is
the Claude Code the boxholder and every worker session run in — `.claude/hooks/`,
`.claude/agents/finish.md` and the `/finish` flow, `bin/` worktree tooling,
`bin/land`, and the isolation rules worker sessions run under. Most SDK releases
say only "parity with Claude Code v2.1.N", so the itemized detail lives in the
Claude Code changelog, which is read every turn regardless of whether an SDK
release claims parity. A Claude Code change with zero SDK API surface can still
break this repo — v2.1.218's worktree git isolation silently broke `/finish`'s
merge step for days. Claude Code versions that move harness behavior get their
own entries here, labeled as such, with no pin to apply. **Codex** is the
third channel, added 2026-09-05: `@openai/codex` and `@openai/codex-sdk`,
pinned together in `beebox/package.json`, are the binary the box's Codex chats
run (`src/services/codex-sdk-session/core.ts`, `src/services/codex-binary.ts`) and
what the production server's `codex` symlink resolves to — nothing else
updates Codex on the server, so a model upstream adds is invisible to boxes
until the pin moves. Its releases are read from `openai/codex` on GitHub.
Codex entries here are labeled as such; they carry their own pin.

- **Current pins:** Agent SDK `0.3.353`, Codex `0.179.0` (both `@openai/codex`
  and `@openai/codex-sdk`), all in `beebox/package.json`.
  `workstreams-app/package.json` pins the same Agent SDK version, and the
  updater moves both. The root's unmanaged pin is gone (2026-10-27,
  `issues/closed/code-quality/2026-09-01-agent-sdk-split-pin-root-copy.md`).
- **Latest reviewed upstream version:** `0.3.357` (SDK), `2.1.357` (Claude Code), `0.180.0` (Codex)
- **Ledger floor:** `0.3.220` (earlier releases are out of scope)
- **Current recommendation:** Both families moved on 2026-11-22 — Agent SDK
  to `0.3.330`, Codex to `0.171.0`; Agent SDK to `0.3.331` on 2026-11-25; both
  to `0.3.332` / `0.172.0` on 2026-11-26. Agent SDK to `0.3.333` on 2026-12-02, `0.3.334` on 2026-12-03; both
  families to `0.3.335` / `0.173.0` on 2026-12-04; Agent SDK to `0.3.336` on
  2026-12-05; both families to `0.3.337` / `0.174.0` on 2026-12-06. Next:
  Agent SDK to `0.3.339` on 2026-12-09 after
  its production start check; both families to `0.3.340` / `0.175.0` on
  2026-12-10; Agent SDK to `0.3.341` on 2026-12-11; both to `0.3.345` /
  `0.177.0` on 2026-12-12; both to `0.3.346` / `0.177.3` on 2026-12-13; Codex to `0.177.4` on
  2026-12-14; both to `0.3.348` (with `0.3.347`) / `0.178.0` on 2026-12-17.
  Agent SDK to `0.3.351` (with `0.3.349`/`0.3.350`) on 2026-12-18; both to
  `0.3.352` / `0.179.0` on 2026-12-19; Agent SDK to `0.3.353` on 2026-12-20.
  Next: `0.3.354` (2026-12-23T18:19Z; fixes a 0.3.353 regression, see its
  entry), `0.3.355`–`0.3.357` (2026-12-24T05:45Z to 2026-12-25T02:55Z), Codex
  `0.180.0` (2026-12-25T01:47Z). Codex memory v2
  is on for box chats; whether to turn it off is open in
  `issues/decisions/2026-10-28-codex-memory-v2-default-for-box-chats.md`. Before that, it moved to `0.3.325` on 2026-11-14 on
  the **act-now** path (taking 0.3.323 and 0.3.324): 2.1.325 fixes a security
  issue in zstd response decoding, which every beebox Claude session uses.
  The 0.3.323 GLM hold is lifted: 2.1.325 also fixes third-party gateway
  sessions failing every turn on context length instead of compacting. The
  GLM issue stays open for the explicit env setting. Codex stays held at
  `0.164.0` (0.165.0–0.169.0) on
  `issues/decisions/2026-10-28-codex-memory-v2-default-for-box-chats.md`.
- **No landing on 2026-09-24.** That run bumped Codex to `0.156.0` and passed its
  deploy gate, but could not commit: `main` failed `doc-check` on a link to an
  issue moved without `doc-check --fix`
  (`beebox/docs/plans/migration-reliability.md:20`), and this schedule does not
  alter unrelated files, so it restored its changes and stopped. `main` was
  repaired before this turn; the reviews from that run are carried here.
- **No run on 2026-09-14, and nothing was missed.** That run exited with
  `sessionLaunched: false` and an empty log: `0.3.271` was published at 19:47Z,
  after the run started at 17:14Z, so the newest release was `0.3.270` — already
  reviewed the day before. The runner found nothing unreviewed and did not start
  a session, which is the designed no-op path, not a bailed run.

## Codex 0.153.4 — applied 2026-09-05 (boxholder asked for it now)

Bumped ahead of the two-day window at the boxholder's request, once the
default-model decision was made. Verified: beebox typecheck, the Codex
doctests, and the deploy gate's `codex plugin --help`.

## Codex default model — decided 2026-09-05

The boxholder decided Astra as Codex's bundled default is fine; beebox keeps
inheriting the binary's default. `0.153.4` is not held back: take it when it
settles (`issues/closed/decisions/2026-09-04-codex-default-model-becomes-astra.md`).

## Release ledger

### Codex 0.180.0 — pending (published 2026-12-23T01:47Z)

- **Relevant to beebox's Codex chat:** automatic compaction counts the incoming
  prompt before a turn starts, so fewer context overflows.
- Eligible `workspace-write` sessions default to automatic approval review;
  beebox runs `danger-full-access` with `approvalPolicy: "never"`, so
  unaffected, as by the Linux sandbox symlink and bind-mount fixes.
- `codex exec` gains `--effort` and a direct control for memory reads. The
  latter is a second way to act on the open question in
  `issues/decisions/2026-10-28-codex-memory-v2-default-for-box-chats.md`.
- **Action:** Settled path; takeable 2026-12-25T01:47Z.
- **Sources:** [rust-v0.180.0](https://github.com/openai/codex/releases/tag/rust-v0.180.0)

### 0.3.355 – 0.3.357 / Claude Code 2.1.355 – 2.1.357 — pending, unitemized (published 2026-12-22T05:45Z, 18:41Z and 2026-12-23T02:55Z)

SDK parity-only; Claude Code says only "Bug fixes and reliability
improvements" for each. `sdk.d.ts` and `sdk-tools.d.ts` are byte-identical from
0.3.354 through 0.3.357, so the changes are inside the bundled CLI. Three
releases within 33 hours of 2.1.354 suggest follow-up fixes to it; the notes do
not say what.
- **Action:** Settled path; takeable 2026-12-24T05:45Z, 2026-12-24T18:41Z and
  2026-12-25T02:55Z.

### 0.3.354 / Claude Code 2.1.354 — pending (published 2026-12-21T18:19Z); fixes a regression in the current pin

- **RUNTIME, regression in the pin (0.3.353), not act-now:** structured output
  could report success when the content filter stopped the reply. beebox passes
  `outputFormat` for agent runs (`core/agent/invoke/run.ts:101`) and scan
  vision. Both validate the payload with their own Zod schema afterwards, so a
  cut-short payload normally fails there; a partial payload that still fits the
  schema would pass. No failure observed.
- **Models:** Opus 5.6 and Sonnet 5.6 are the new defaults, and start at medium
  effort. beebox's aliases already name them (`2c0a5f43a`, 2026-12-21).
  Checked: `claude-opus-5-6` and `claude-sonnet-5-6` each answered a `query()`
  on the pinned 2.1.353, reporting a 1M context window.
- **RUNTIME, other:** `query()` no longer ends before a just-woken background
  subagent reports (its answer was lost), or stops background work after 10
  minutes while a wakeup is pending; `outputFormat` works when `agent` names an
  agent with a `tools` list; `@`-mentions in queued messages are honored when
  one has an image; fewer prompt cache misses after restarts.
- **HARNESS:** a background subagent with its own worktree no longer edits the
  main checkout when resumed after a limit; deleting a background session no
  longer removes another stopped session's uncommitted changes in its worktree;
  `/code-review --base` reviews the right side again; a start-up warning when
  `MEMORY.md` exceeds its 200-line or 25KB load limit.
- **Action:** Settled path; takeable 2026-12-23T18:19Z.
- **Sources:** [SDK 0.3.354](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03354), [Claude Code 2.1.354](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21354)

### 0.3.353 / Claude Code 2.1.353 — APPLIED 2026-12-20 (published 2026-12-18T17:39Z)

- **RUNTIME, wanted with 0.3.352:** `result` is no longer empty when a reply
  switches to a fallback model partway through (the same `resultText` path as
  0.3.352's fix, `core/agent/invoke/run.ts:166` → `core/agent/json.ts:89`);
  every later message no longer fails after a tool call with very deeply nested
  input; `interrupt()` now ends a running Bash command after a message
  interrupted the turn (beebox chat Stop); tool calls queued after a short
  `sleep` no longer run before it ends.
- **SDK:** a whitespace-only `systemPrompt` no longer fails every turn; HTTP MCP
  calls survive a dropped notification stream; Claude is no longer told the
  user refused calls when a `PreToolUse` callback couldn't run.
- **HARNESS:** `find` with both `-prune` and `-delete` is now refused (it
  deleted files in the pruned folder); `/rewind` no longer overwrites files
  only a previous conversation edited; subagents no longer start in an empty
  folder after the launch folder is renamed (2.1.348 regression).
- **Action:** Applied 2026-12-20. Verified: typecheck (beebox and workstreams-app), steering probe (4/4) on bundled CLI 2.1.353, `pnpm -C beebox test` (17,246 pass, 2 fail, 8 skip on a quiet host; the filed `doc-lifecycle-check` failure and the card-shot os error 35).
- **Sources:** [SDK 0.3.353](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03353), [Claude Code 2.1.353](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21353)

### Codex 0.179.0 — APPLIED 2026-12-19 (published 2026-12-17T22:51Z)

Retrying a sandboxed command without sandbox restrictions now needs separate
approval; read-only sandbox restrictions hold through symlinks; MCP tools come
back on later turns after a temporary HTTP startup failure; no duplicate or
partial replies after reconnecting to Cloud threads. TUI conveniences
otherwise. Nothing beebox must adjust.
- **Action:** Applied 2026-12-19; the deploy gate passed on `codex-cli 0.179.0`.
- **Sources:** [rust-v0.179.0](https://github.com/openai/codex/releases/tag/rust-v0.179.0)

### 0.3.352 / Claude Code 2.1.352 — APPLIED 2026-12-19 (published 2026-12-17T15:29Z)

- **RUNTIME, wanted:** *"Fixed `result` holding only the last text block of
  Claude's final reply, or nothing when the reply ended in thinking."* beebox
  agent runs copy `result` into `resultText` (`core/agent/invoke/run.ts:166`),
  and `core/agent/json.ts:89` extracts structured output from it when none was
  returned, so a truncated `result` could lose JSON in an earlier block.
  Whether the current pin has the bug is not stated; settled path, not
  act-now. Also wanted: resumed sessions no longer lose earlier conversation
  after an empty message or a background job's report (beebox resumes chats);
  an empty `content: []` user message no longer fails with "does not support
  assistant message prefill".
- **RUNTIME, other:** subagents stopped by `TaskStop` or a budget limit are no
  longer told the user refused; Esc after a command started no longer reads as
  a rejection (Claude could redo the work); very long sessions' transcripts no
  longer grow by gigabytes from repeated compaction tool lists.
- **HARNESS:** removing a worktree no longer deletes files of a mount inside it
  (Linux/WSL); `claude purge` no longer deletes a similarly named project's
  sessions; deny/ask rules can target one MCP tool parameter.
- **Action:** Applied 2026-12-19. Verified: typecheck (beebox and workstreams-app), steering probe (4/4) on bundled CLI 2.1.352, `pnpm -C beebox test` (17,241 pass, 1 fail, 8 skip on a quiet host; the filed `doc-lifecycle-check` failure).
- **Sources:** [SDK 0.3.352](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03352), [Claude Code 2.1.352](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21352)

### 0.3.349 – 0.3.351 / Claude Code 2.1.349 – 2.1.351 — APPLIED 2026-12-18 (published 2026-12-16T15:21Z to 22:48Z)

0.3.350 / 0.3.351 are parity-only and 2.1.350 / 2.1.351 are unitemized.
- **SDK changes, checked:** `query()`, `startup()` and `prewarm()` now copy
  the options they are sent, so later changes to those objects are not sent;
  beebox builds query options per call. `query()` starts no process when its
  `abortController` is already aborted; a session the SDK refuses stops its
  process at once. Also fixes `setMcpServers()` with bad configs, `forkSession()`
  copies losing messages, and an `interrupt()` just before `close()` being
  dropped.
- **RUNTIME (2.1.349):** a session resumed after a mid-reply crash is told a
  command or edit may already have run, instead of running it again; written
  unicode escapes such as `\u00e9` are no longer turned into characters in
  files and commands; idle compaction no longer replaces a conversation when
  it is turned off; subagents no longer mix facts between pages fetched at
  once. It also fixes 2.1.347/2.1.348 regressions: long Bash commands whose
  heredoc mentions a denied command (rules only; beebox runs
  `bypassPermissions`), `$PWD` in sandboxed aliases, Bedrock/Vertex model
  fallback.
- **Action:** Applied 2026-12-18. Verified: typecheck (beebox and
  workstreams-app), steering probe (4/4) on bundled CLI 2.1.351,
  `pnpm -C beebox test` (17,236 pass, 2 fail, 8 skip on a quiet host; the filed
  `doc-lifecycle-check` failure and the card-shot os error 35).
- **Sources:** [SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md), [Claude Code 2.1.349](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21349)

### Codex 0.178.0 — APPLIED 2026-12-17 (published 2026-12-15T22:13Z)

New chats with no model configured default to GPT-6.3 Astra for eligible
accounts (box Codex chats that set no model follow it; the stale `astra` alias
is `issues/code-quality/2026-12-11-astra-alias-still-pins-gpt-6-2.md`).
Switching, resuming or forking keeps each chat's permissions and workspace
folders; `codex exec resume`/`fork` keep model and effort; Unix shutdown stops
child processes left by local MCP servers; Linux/macOS sandboxes keep
workspace metadata read-only when writable folders overlap.
- **Action:** Applied 2026-12-17; the deploy gate passed on `codex-cli 0.178.0`.
- **Sources:** [rust-v0.178.0](https://github.com/openai/codex/releases/tag/rust-v0.178.0)

### 0.3.348 / Claude Code 2.1.348 — APPLIED 2026-12-17 with 0.3.347 (published 2026-12-15T17:16Z)

- **Pairs with 0.3.347:** 2.1.348 fixes 2.1.347 regressions: HTTP MCP servers
  losing tools after a short network loss; every message failing behind a
  gateway or cloud proxy that refuses a new beta header; resumed sessions
  failing with 400 on non-Claude models behind a gateway; auto mode resending
  up to 13 times behind gateways; auto mode refusing edits to files that hooks
  mention. beebox's runtime uses none of those paths (direct API, no MCP
  servers, `bypassPermissions`), but taking the pair avoids shipping known
  regressions.
- **SDK, wanted by beebox's chat:** `includePartialMessages` now sends an
  interrupted reply's `message_stop` before the interrupt notice (web chat
  streams partial messages). `UserPromptSubmit` hooks get `attachments`.
- **RUNTIME:** Claude no longer restarts a stopped background command or agent
  after a session reopens; messages typed during `/compact` are no longer sent
  as separate turns; a session resumed right after compaction no longer
  overwrites its file backups.
- **HARNESS:** stopping a `gh` call no longer signs the person out of the
  GitHub CLI (`gh` 2.103+); marketplace updates no longer delete unpushed
  changes in the marketplace folder; a symlinked `.git/hooks` is renamed, not
  deleted, after a sandboxed command.
- **Action:** Applied 2026-12-17 with 0.3.347. Verified: typecheck (beebox and workstreams-app), steering probe (4/4) on bundled CLI 2.1.348, `pnpm -C beebox test` (17,225 pass, 7 fail, 8 skip on a quiet host; all filed or known: `doc-lifecycle-check`, `issues/bugs/2026-12-14-trigger-runner-and-trace-tests-fail-on-main.md`, the card-shot os error 35, and the new `issues/bugs/2026-12-17-schedules-branch-test-red-after-run-id-prefix.md`).
- **Sources:** [SDK 0.3.348](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03348), [Claude Code 2.1.348](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21348)

### 0.3.347 / Claude Code 2.1.347 — APPLIED 2026-12-17 with 0.3.348 (published 2026-12-14T17:04Z)

- **SDK, breaking for some hosts:** read-only or `acceptEdits` Bash commands
  containing `$`, brackets, comments, assignments, newlines or non-ASCII now go
  to `canUseTool` (denied with no callback). beebox runs `bypassPermissions`,
  so unaffected. Also: the SDK ignores a last output line with no newline (only
  custom `spawnClaudeCodeProcess`; beebox uses the bundled binary);
  `credential_expires_at` also covers an Enterprise Admin Console sign-in;
  `getSessionMessages()` no longer drops turns after an unanswered prompt;
  `renameSession()`/`tagSession()` no longer undone by a large message.
- **RUNTIME:** Claude no longer told to carry on without asking after
  `/compact`; a 403 from a firewall or proxy no longer says to `/login`;
  `SessionStart` hooks appending to `CLAUDE_ENV_FILE` no longer repeat lines at
  every resume; Claude no longer overwrites unread memories in `MEMORY.md`.
- **HARNESS:** a new check refuses `rm` of the home folder, whole disk or a
  top-level system folder, even in scripts; `/rewind` stops agents the removed
  messages started; subagents can write report/summary `.md` files again.
- **Action:** Applied 2026-12-17 together with 0.3.348.
- **Sources:** [SDK 0.3.347](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03347), [Claude Code 2.1.347](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21347)

### Codex 0.177.4 — APPLIED 2026-12-14, nothing relevant (published 2026-12-12T21:59Z)

No release notes; its one commit stops composer predictions inheriting the
source turn's access program. Applied 2026-12-14; the deploy gate passed on
`codex-cli 0.177.4`; `pnpm -C beebox test` 17,034 pass, 5 fail on a quiet host
(the filed `doc-lifecycle-check` and
`issues/bugs/2026-12-14-trigger-runner-and-trace-tests-fail-on-main.md`).

### Codex 0.177.1 / 0.177.3 — APPLIED 2026-12-13 (published 2026-12-11T05:52Z and 23:26Z)

0.177.1 has no release notes. 0.177.3 makes GPT-6.3 Astra the bundled default
(also on Bedrock and Vertex). beebox's `astra` alias pins `gpt-6.2-astra`;
filed: `issues/code-quality/2026-12-11-astra-alias-still-pins-gpt-6-2.md`.
- **Action:** Applied 2026-12-13; the deploy gate passed on `codex-cli 0.177.3`. The bundled catalog names the new model `gpt-6.3-astra` (noted in the alias issue).
- **Sources:** [rust-v0.177.3](https://github.com/openai/codex/releases/tag/rust-v0.177.3)

### 0.3.346 / Claude Code 2.1.346 — APPLIED 2026-12-13 (published 2026-12-11T18:48Z); control-message check passed

- **SDK, check when taken:** prompt streams and `Query.streamInput()` now refuse
  control messages with a `TypeError` that ends the `query()`. beebox chat
  streams user input (steering); the steering probe and suite must pass on
  this version. Also: shell commands with a long `timeout` are no longer
  stopped early after moving to the background; MCP tool lists update without
  `tools.listChanged`; `sessionStore` resume works after login expiry.
- **RUNTIME:** "Prompt is too long" after a large `CLAUDE.md` changes, and
  summaries cut off at the output limit, fixed; commands with a timeout over 10
  minutes no longer stopped early in the SDK; Claude no longer undoes the
  person's edits to a file it wrote; Grep finds matches at the end of CRLF
  lines.
- **HARNESS:** deleting a background session in `claude agents` no longer
  deletes a worktree another session uses, with its uncommitted changes;
  `/cd` loads the folder's `AGENTS.md`.
- **Action:** Applied 2026-12-13. The steering probe (4/4: steer, boundary race, priority now, priority later) passed on bundled CLI 2.1.346, so the prompt-stream control-message refusal does not touch beebox's steering. Also verified: typecheck (beebox and workstreams-app), `pnpm -C beebox test` (17,074 pass, 1 fail, 8 skip on a quiet host; the filed `doc-lifecycle-check` failure).
- **Sources:** [SDK 0.3.346](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03346), [Claude Code 2.1.346](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21346)

### Codex 0.176.0 / 0.177.0 — APPLIED 2026-12-12 (published 2026-12-10T19:52Z and 2026-12-11T00:32Z)

0.176.0: approval requests go to the person by default (beebox runs
`approvalPolicy: "never"`); switching threads no longer drops streaming reply
parts or misroutes pending input; legacy MCP servers that reject discovery
connect again; `codex exec review` errors instead of hanging; the TypeScript
SDK no longer needs the MCP SDK installed for its types. 0.177.0: steering
messages sent during automatic compaction reach the next request; five minutes
for loading project instructions; hook-controlled shell and patch arguments no
longer leak into model metadata; sandbox protections for workspace metadata
kept on resume.
- **Action:** Applied 2026-12-12; the deploy gate passed on `codex-cli 0.177.0`.
- **Sources:** [rust-v0.176.0](https://github.com/openai/codex/releases/tag/rust-v0.176.0), [rust-v0.177.0](https://github.com/openai/codex/releases/tag/rust-v0.177.0)

### 0.3.345 / Claude Code 2.1.345 — APPLIED 2026-12-12 (published 2026-12-10T19:03Z); 0.3.342–0.3.344 never published

- **SDK deprecations, checked clear:** leaving `settingsDelivery` unset is
  deprecated (a future release defaults to `'initialize'`); beebox passes no
  inline `settings` or `sandbox`. Passing `assistant` or `compact_boundary`
  messages into a `query()` prompt stream or `streamInput()` now warns; beebox's
  `type: "assistant"` objects are its own chat messages, none fed to the SDK.
  Also: `setModel()` no longer ignored for a turn when it lands as the turn
  starts (beebox chat switches models); tool calls after `AskUserQuestion` in
  the same reply wait for the answer; hooks get `model` and `context_window`.
- **RUNTIME:** conversations no longer stuck on "Prompt is too long" when MCP
  tools are too large; pictures and documents no longer silently removed when
  the API refuses one; Claude no longer waits for background agents that
  finished, after a rewind or retry; high memory at each prompt when editing
  very large files fixed. 2.1.345 also auto-switches Fable 5.2 → 5.1 and Opus
  5.5 → 5 for messages flagged as cryptanalysis.
- **HARNESS:** worktree sessions and subagents no longer refuse loops and
  `source`; parallel subagents' Bash no longer waits minutes on a slow
  `git status`; subagents' worktrees no longer stay locked or get deleted
  early; scheduled-task subagents no longer get the whole task.
- **Action:** Applied 2026-12-12. Verified: typecheck (beebox and workstreams-app), steering probe (4/4) on bundled CLI 2.1.345, `pnpm -C beebox test` (17,073 pass, 2 fail, 8 skip on a quiet host; the filed `doc-lifecycle-check` failure and the card-shot os error 35).
- **Sources:** [SDK 0.3.345](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03345), [Claude Code 2.1.345](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21345)

### 0.3.341 / Claude Code 2.1.341 — APPLIED 2026-12-11 (published 2026-12-09T18:21Z)

- **SDK:** one invalid definition in the `agents` option no longer drops every
  agent (valid ones load, with a warning); `resumeSessionAt` with
  `forkSession` works for a message from before a compaction;
  `plugin_errors` now also lists missing managed plugins; new
  `customHeadersHelper` setting.
- **RUNTIME:** images no longer dropped from the conversation; compaction no
  longer fails with many large images ("Autocompact is thrashing"); `-p`
  resumes no longer miss earlier messages; memory no longer grows by a
  gigabyte when Claude edits large files many times in one turn in `-p`.
- **HARNESS:** sessions with top-level `"defaultMode": "default"` no longer
  start in auto mode; `claude doctor`/`update` no longer hang 10 minutes when
  npm or git is unresponsive; failed Xcode/Swift/Gradle test runs piped
  through another command are marked failed.
- **Action:** Applied 2026-12-11. Verified: typecheck (beebox and workstreams-app), steering probe (4/4) on bundled CLI 2.1.341, `pnpm -C beebox test` (17,048 pass, 2 fail, 8 skip with `BBX_TEST_IGNORE_LOAD=1` under memory-pressure level 2; the filed `doc-lifecycle-check` failure and the card-shot os error 35).
- **Sources:** [SDK 0.3.341](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03341), [Claude Code 2.1.341](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21341)

### Codex 0.175.0 — APPLIED 2026-12-10 (published 2026-12-09T01:53Z)

`codex exec --cloud` for scripted Cloud tasks; `/diff` covers the whole
worktree from a subdirectory; plugins may declare hooks; local `codex exec` on
Unix can be interrupted with a blocked output pipe; `--add-dir` directories
kept when starting local conversations. Nothing beebox must adjust.
- **Action:** Applied 2026-12-10; the deploy gate passed on `codex-cli 0.175.0`.
- **Sources:** [rust-v0.175.0](https://github.com/openai/codex/releases/tag/rust-v0.175.0)

### 0.3.340 / Claude Code 2.1.340 — APPLIED 2026-12-10 (published 2026-12-08T20:09Z)

- **SDK deprecation, checked clear:** the `@modelcontextprotocol/sdk` (MCP SDK
  v1) peer dependency is replaced by `@modelcontextprotocol/server` (v2) in a
  0.3.x release at least 7 days out; apps importing the v1 package without
  declaring it must add it, and `createSdkMcpServer().instance` becomes v2.
  beebox and workstreams-app neither import nor declare the MCP SDK and do not
  call `createSdkMcpServer`.
- **Changed:** `acceptEdits` no longer covers `mv` (beebox runs
  `bypassPermissions`); auto mode blocks flagged browser/simulator MCP actions.
- **RUNTIME:** no hang when git doesn't respond (quit, resume, worktrees);
  messages no longer missing from a conversation resumed after a mid-response
  kill; a killed `grep`/`diff` no longer reads as "No matches"/"Files differ";
  MCP tools recover after a slow remote reply. `lockedEffortLevel` setting.
- **HARNESS:** some plugins turned off by 2.1.339's update are restored (a
  2.1.339 regression); `pkill`/`kill` no longer end their own session.
- **Action:** Applied 2026-12-10. Verified: typecheck (beebox and
  workstreams-app), steering probe (4/4) on bundled CLI 2.1.340,
  `pnpm -C beebox test` (16,999 pass, 2 fail, 8 skip with
  `BBX_TEST_IGNORE_LOAD=1` under memory-pressure level 2; the filed
  `doc-lifecycle-check` failure and the card-shot os error 35).
- **Sources:** [SDK 0.3.340](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03340), [Claude Code 2.1.340](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21340)

### 0.3.339 / Claude Code 2.1.339 — APPLIED 2026-12-09 (published 2026-12-07T19:44Z); production start check passed; 0.3.338 never published

- **Check before applying (production):** the Claude Code binaries are now
  compiled ahead of time. On Linux they need a stack limit of at least 540 KB
  and *"may fail to start with `vm.overcommit_memory=2`, at some `ulimit -d`
  values under 7 GB"*. Production runs this binary inside per-box systemd units
  (`beebox/deploy/systemd/box-sandbox.conf`: `MemoryHigh=2G`,
  `MemoryMax=2560M`, cgroup limits; no `LimitDATA` or `LimitSTACK`, so the
  `ulimit -d` case does not apply). The host's `vm.overcommit_memory` could
  not be read from this run. The run that takes 0.3.339 must confirm, after
  the deploy, that a box's Claude session still starts (a chat turn or agent
  run on a production box); if it does not, revert the pin and file it.
- **SDK:** partly streamed text is kept as an `aborted: true` assistant
  message when the connection breaks; `askWhenAutoModeCannotCheck` (auto mode
  only).
- **RUNTIME:** the first message after a pause or resume is no longer sent
  (and billed) twice; Edit no longer rewrites every line ending in mixed
  CRLF/LF files; numeric env vars keep their unit (`64k` = 64000).
- **HARNESS:** worktrees are no longer removed right after work was saved in
  them, while a workflow runs in them, or when the session launched in them;
  recurring scheduled tasks no longer skip a run after a restart; auto mode's
  built-in check is ending for direct connections (warning shown).
- **Check result (2026-12-09):** the production host runs
  `vm.overcommit_memory=0`, x86_64, 3 GB RAM; the box unit
  (one production `beebox-box@` unit) has `LimitDATA=infinity`,
  `LimitSTACK=infinity`, `MemoryMax=2560M`. The
  `@anthropic-ai/claude-agent-sdk-linux-x64@0.3.339` binary, unpacked in a temp
  directory on the host, printed `2.1.339 (Claude Code)` both plainly and
  inside a `systemd-run --scope -p MemoryMax=2560M -p MemoryHigh=2G`; the temp
  directory was removed.
- **Action:** Applied 2026-12-09. Verified: typecheck (beebox and
  workstreams-app), steering probe (4/4) on bundled CLI 2.1.339,
  `pnpm -C beebox test` (16,701 pass, 4 fail, 8 skip with
  `BBX_TEST_IGNORE_LOAD=1` under memory-pressure level 2; all filed or known:
  `issues/bugs/2026-12-09-full-suite-red-canvas-brushes-e4b35623.md`,
  `issues/bugs/2026-12-02-figure-gpu-test-fails-dapple-marked.md`, and the
  card-shot os error 35).
- **Sources:** [SDK 0.3.339](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03339), [Claude Code 2.1.339](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21339)

### Codex 0.174.0 — APPLIED 2026-12-06 (published 2026-12-04T02:05Z)

`codex exec` honors configured approvals for new chats and inherits the saved
policy when resuming or forking, declining requests that need interactive
approval (beebox runs `approvalPolicy: "never"`); read-only chats keep their
restrictions across resumes; Linux sandboxes enforce rules through symlinks;
interrupting during startup keeps the accepted prompt. New: `codex --cloud`,
reasoning-summary choice, tabbed `/status`.
- **Action:** Applied 2026-12-06; the deploy gate passed on `codex-cli 0.174.0`.
- **Sources:** [rust-v0.174.0](https://github.com/openai/codex/releases/tag/rust-v0.174.0)

### 0.3.337 / Claude Code 2.1.337 — APPLIED 2026-12-06 (published 2026-12-04T17:11Z)

- **SDK, behavior change for auto mode only:** a run with an action auto mode
  could not check now ends `is_error: true` and throws
  (`CLAUDE_CODE_DISABLE_UNCHECKED_ACTIONS_ERROR=1` opts out). beebox runs
  `bypassPermissions`, so unaffected. Also: `task_notification` gains
  `unfinished_at_resume`; transcripts gain `api-request-route` rows (beebox's
  readers skip unknown types); `--replay-user-messages` echoes a message whose
  turn was interrupted before any output.
- **RUNTIME/HARNESS:** git branch and status kept after compaction in folders
  with slow `git status`; worktree sessions no longer refuse commands naming a
  path like `tests/eval`; `/loop` tasks no longer run twice after forking an
  open session; `--allowedTools` with old tool names no longer stops launch (a
  2.1.333 regression).
- **Action:** Applied 2026-12-06. Verified: typecheck (beebox and workstreams-app), steering probe (4/4) on bundled CLI 2.1.337, `pnpm -C beebox test` (16,587 pass, 3 fail, 8 skip on a quiet host; the known card-shot os error 35 and the filed `figure-gpu.test.ts`).
- **Sources:** [SDK 0.3.337](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03337), [Claude Code 2.1.337](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21337)

### 0.3.336 / Claude Code 2.1.336 — APPLIED 2026-12-05 (published 2026-12-03T18:12Z)

- **SDK:** `query()` now carries the error's text when a background agent
  reports back after a failed turn; `PermissionDecisionClassification` gains
  `config`; SDK-hosted Remote Control resends rejected uploads in smaller parts.
- **RUNTIME:** subagents and `/clear` no longer wait 30 s before their first
  request in folders with a very slow `git status`; HTTP MCP tools no longer
  take up to 25 s to appear; a resumed conversation no longer misses its last
  messages after a crash with feature flags off; a message stopped right after
  sending is no longer lost in SDK sessions. `BASH_DEFAULT_BACKGROUND_TIMEOUT_MS`
  is new for SDK background shells.
- **HARNESS:** exiting a worktree session no longer hangs up to 10 minutes on
  slow git; a line says when automatic compaction gives up.
- **Action:** Applied 2026-12-05. Verified: typecheck (beebox and workstreams-app), steering probe (4/4) on bundled CLI 2.1.336, `pnpm -C beebox test` (16,558 pass, 3 fail, 8 skip on a quiet host; the known card-shot os error 35 and the filed `figure-gpu.test.ts`).
- **Sources:** [SDK 0.3.336](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03336), [Claude Code 2.1.336](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21336)

### Codex 0.173.0 — APPLIED 2026-12-04 (published 2026-12-02T02:16Z)

Shares MCP connections by default and supports older local servers that need
`initialize` first; synchronous command and MCP tool hooks can set
`onFailure: "block"`; running threads pick up updated approval requirements on
config reload; WebSocket rejection reasons are reported even when the upload
stalls. Nothing beebox must adjust.
- **Action:** Applied 2026-12-04; the deploy gate passed on `codex-cli 0.173.0`.
- **Sources:** [rust-v0.173.0](https://github.com/openai/codex/releases/tag/rust-v0.173.0)

### 0.3.335 / Claude Code 2.1.335 — APPLIED 2026-12-04 (published 2026-12-02T21:55Z)

- **SDK:** new `Interrupt` hook event; `get_usage` gains `utilization_precise`;
  the Agent tool's `tool_use_result.content` no longer opens with the list of
  tools the subagent called (beebox renders subagent results generically);
  Read's PDF page images come from `tool_result`, not `file.outputDir`.
- **RUNTIME:** a running command's result is kept in the transcript when
  `claude -p` is stopped with SIGTERM; `~/.claude.json` no longer reset on an
  I/O error at startup.
- **HARNESS:** starting several worktree-isolated agents at once no longer
  fails with "failed to read commondir"; the git status Claude sees at start no
  longer carries color codes when `color.ui=always`.
- **Action:** Applied 2026-12-04. Verified: typecheck (beebox and workstreams-app), steering probe (4/4) on bundled CLI 2.1.335, `pnpm -C beebox test` (16,547 pass, 2 fail, 8 skip with `BBX_TEST_IGNORE_LOAD=1` under memory-pressure level 2; both failures are the filed `figure-gpu.test.ts`).
- **Sources:** [SDK 0.3.335](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03335), [Claude Code 2.1.335](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21335)

### 0.3.334 / Claude Code 2.1.334 — APPLIED 2026-12-03 (published 2026-12-01T18:58Z)

- **RUNTIME behavior change:** auto-compact's per-model default moves to about
  400K tokens on most 1M-context models (rolling out); long beebox chats will
  compact earlier. A model's `autoCompactWindow` under `modelSettings` keeps
  1M. No action unless earlier compaction shows up as a problem.
- **RUNTIME fixes:** requests no longer fail with thinking off on models that
  can't turn it off; a tool call with a non-object input no longer breaks every
  later request; no false "Prompt is too long" after an output-limit cut with
  no text; compaction no longer keeps draft notes ahead of the summary. SDK:
  `duration_ms` on shell `task_notification`s; `resume_target_not_found`
  startup reason.
- **HARNESS:** resuming an unchanged worktree no longer drops an unpushed
  commit only its branch had; worktrees no longer start from the wrong branch
  after Claude moves into another repository; `/cd` loads the new folder's
  CLAUDE.md after leaving a worktree.
- **Action:** Applied 2026-12-03. Verified: typecheck (beebox and workstreams-app), steering probe (4/4) on bundled CLI 2.1.334, `pnpm -C beebox test` (16,545 pass, 4 fail, 8 skip with `BBX_TEST_IGNORE_LOAD=1` under memory-pressure level 2; `browser/host/start.e2e.test.ts` passed alone, the rest are the known card-shot os error 35 and `issues/bugs/2026-12-02-figure-gpu-test-fails-dapple-marked.md`).
- **Sources:** [SDK 0.3.334](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03334), [Claude Code 2.1.334](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21334)

### 0.3.333 / Claude Code 2.1.333 — APPLIED 2026-12-02 (published 2026-11-30T19:07Z)

- **SDK, breaking for some hosts:** `mcpServersDelivery` now defaults to
  `'initialize'`; apps that start their own Claude Code older than 2.1.326 with
  stdio/HTTP/SSE `mcpServers` must update it or set `'argv'`. beebox runs the
  bundled binary of the same SDK release (`resolveClaudeCodeBinary()`) and
  passes no MCP servers, so nothing to set. Also: `getSessionMessages` no
  longer hangs on transcripts over 2 GiB; `getSubagentMessages()` keeps
  parallel tool calls; `tool_progress` heartbeats carry a `description`.
- **RUNTIME:** first prompts, subagents and `-p` no longer wait up to 10
  minutes on a stalled `git status` (30 s now); large reads and MCP results no
  longer hang 10+ minutes when a token count gets no answer; HTTP MCP calls no
  longer hang 5 minutes after a closed stream; SDK model switches retry an
  "overloaded" check for 2.5 s; Linux memory/CPU runaway while a build churns
  files in the repo fixed.
- **HARNESS:** an `asyncRewake` hook exiting 2 in a loop now stops after 8
  wakes; Claude can stop one agent of a workflow; `/code-review` follows the
  default branch's REVIEW.md.
- **Action:** Applied 2026-12-02. Verified: typecheck (beebox and workstreams-app), steering probe (4/4) on bundled CLI 2.1.333, `pnpm -C beebox test` (16,547 pass, 2 fail, 8 skip; run with `BBX_TEST_IGNORE_LOAD=1` under memory-pressure level 2; both failures are `test/deploy/figure-gpu.test.ts`, filed as `issues/bugs/2026-12-02-figure-gpu-test-fails-dapple-marked.md`, unrelated to the SDK).
- **Sources:** [SDK 0.3.333](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03333), [Claude Code 2.1.333](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21333)

### Codex 0.172.0 — APPLIED 2026-11-26 (published 2026-11-24T00:03Z)

`codex exec resume` restores saved sandbox permissions, working directory and
workspace roots; provider errors are reported as soon as they arrive, naming
the spend limit hit; interrupting a parent turn keeps child agents' queued
replies; optional stdio MCP servers with cached tool lists start on first call.
Nothing beebox must adjust.
- **Action:** Applied 2026-11-26; the deploy gate passed on `codex-cli 0.172.0`.
- **Sources:** [rust-v0.172.0](https://github.com/openai/codex/releases/tag/rust-v0.172.0)

### 0.3.332 / Claude Code 2.1.332 — APPLIED 2026-11-26 (published 2026-11-24T22:09Z); re-read 2026-11-25

- **SDK, breaking for some callers:** `Query.setPermissionMode()` resolves with
  `{ mode }` (code typed `Promise<void>` stops compiling); beebox does not call
  it. New `PreSkillShellCommand` hook event (beebox's callbacks return early on
  other events). Auto mode no longer misses mid-turn user messages where
  feature flags aren't fetched.
- **RUNTIME:** turns no longer end in "Prompt is too long" after repeated
  auto-compaction failures; compaction asks for a shorter summary after three
  cut-off replies; Read no longer hangs on a named pipe nothing writes to; no
  freeze when a hook prints without end or with very large output; SSE MCP
  servers recover after their stream is cut.
- **HARNESS:** CLAUDE.md and rules are no longer sent twice after entering a
  worktree under `.claude/worktrees`; skills from MCP servers (beta).
- **Action:** Applied 2026-11-26. Verified: typecheck (beebox and workstreams-app), steering probe (4/4) on bundled CLI 2.1.332, `pnpm -C beebox test` (16,097 pass, 1 fail, 8 skip on a quiet host; the known agent-browser os error 35 in `card-shot/run.e2e.test.ts`).
- **Sources:** [SDK 0.3.332](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03332), [Claude Code 2.1.332](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21332)

### 0.3.331 / Claude Code 2.1.331 — APPLIED 2026-11-25 (published 2026-11-23T18:35Z)

- **SDK:** Edit/Write results now report a `canUseTool` `updatedInput` change
  (beebox passes no `canUseTool`); `listSessions()` with no limit no longer
  opens every transcript at once (could drop sessions at the open-file limit);
  `rewindFiles()` no longer deletes files after a failed restore.
- **RUNTIME:** `/compact` and auto-compact no longer lose part of the summary
  when it quotes certain XML tags; a reply that goes silent mid-thinking is
  retried once instead of failing the turn; MCP calls no longer hang up to 30
  minutes on malformed replies; a custom endpoint returning a nameless tool call
  no longer crashes the session. `CLAUDE_CODE_DISABLE_RESPONSE_COMPRESSION` is
  new, for proxies that cut compressed replies.
- **HARNESS:** PushNotification no longer tells headless (scheduled) runs the
  terminal was active; a Workflow agent's shells and MCP servers stop when it
  reports; `@file#10-12` attaches those lines. From 2026-11-30, managed
  `extraKnownMarketplaces` auto-update by default.
- **Action:** Applied 2026-11-25. Verified: typecheck (beebox and workstreams-app), steering probe (4/4) on bundled CLI 2.1.331, `pnpm -C beebox test` (16,097 pass, 1 fail, 8 skip on a quiet host; the failure is the agent-browser os error 35 in `card-shot/run.e2e.test.ts`, see `issues/closed/bugs/2026-07-10-agent-browser-screenshot-flake.md`).
- **Sources:** [SDK 0.3.331](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03331), [Claude Code 2.1.331](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21331)

### Codex 0.171.0 — APPLIED 2026-11-22 (published 2026-11-20T00:44Z)

GPT-6.2 Sol and Astra join the model catalogs, with Sol as the default
selection (beebox's `sol` alias decides what box chats ask for). Drafts and
queued follow-ups keep their thread when switching or resuming; permission
profiles survive a working-directory change; a late completion event no longer
cancels a newer turn's approval; earlier edits survive in aggregate diffs while
steering. TUI workspace on by default; `codex exec --remote`.
- **Action:** Applied 2026-11-22; the deploy gate passed on `codex-cli 0.171.0`. beebox's `sol` alias already pins `gpt-6.2-sol`.
- **Sources:** [rust-v0.171.0](https://github.com/openai/codex/releases/tag/rust-v0.171.0)

### 0.3.330 / Claude Code 2.1.330 — APPLIED 2026-11-22 (published 2026-11-20T19:18Z)

- **SDK:** `query()` now fails when `settings` is a JSON string that doesn't
  parse (beebox passes objects); a `settings_not_in_effect` warning when a
  settings file fails validation; SDK MCP results no longer lost or swapped on
  a reconnect (the 0.3.326 fix, redone).
- **RUNTIME:** no freeze for minutes right after compacting a very long
  conversation; WebFetch no longer freezes or returns empty on some pages;
  `--resume` no longer opens empty when the last message's timestamp is bad;
  an MCP server declared by subagents is no longer shut down while others use it.
- **HARNESS:** `ExitWorktree` and the worktree exit dialog no longer delete a
  worktree another running session is working in; concurrent saves of user
  settings no longer lose changes.
- **Action:** Applied 2026-11-22. Verified: typecheck (beebox and workstreams-app), steering probe (4/4) on bundled CLI 2.1.330, `pnpm -C beebox test` (15,945 pass, 1 fail, 5 skip on a quiet host; the failure is the agent-browser os error 35 in `card-shot/run.e2e.test.ts`, now noted with a reopen recommendation in `issues/closed/bugs/2026-07-10-agent-browser-screenshot-flake.md`).
- **Sources:** [SDK 0.3.330](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03330), [Claude Code 2.1.330](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21330)

### 0.3.328 / 0.3.329 / Claude Code 2.1.328 / 2.1.329 — APPLIED 2026-11-21 (published 2026-11-18T23:13Z and 2026-11-19T18:42Z); re-read 2026-11-20

0.3.329 (re-read 2026-11-20): memory fixes for long SDK sessions (idle
sessions release large tool results after 30 s; no growth from
`--replay-user-messages`; an in-process MCP server that never answers no
longer retains memory); a `managed_hooks_not_loaded` warning. 2.1.329:
`~/.claude.json` no longer reset on a stalled save; status-line scripts that
print forever no longer freeze the prompt.
- **SDK 0.3.328:** inline `agents` definitions win over same-named file agents;
  `CLAUDE_CODE_DISABLE_DEFERRED_TOOL_RESUME` stops resume from running a
  hook-deferred tool call; `mcp_tool` hooks gain `onFailure`; the model no
  longer says background agents still run after an SDK interrupt stopped them.
- **RUNTIME (2.1.328):** automatic compaction now rebuilds the system prompt as
  `/compact` does (it reused the old one); token counts no longer double a
  retried reply; `CLAUDE_STREAM_IDLE_TIMEOUT_MS` now lengthens the 5-minute
  limit on gateways (GLM); third-party providers no longer drop MCP tools whose
  schema starts with `anyOf`. HARNESS: zsh Bash commands with a word starting
  `=` no longer fail; a scheduled-tasks file typo no longer deletes the task.
- **Action:** Applied 2026-11-21 with Codex 0.170.0. Verified: typecheck
  (beebox and workstreams-app), steering probe (4/4) on bundled CLI 2.1.329,
  Codex deploy gate on `codex-cli 0.170.0`, `pnpm -C beebox test` (15,866
  pass, 5 skip).

### Codex 0.169.1 / 0.170.0 — APPLIED 2026-11-21; 0.165.0–0.169.0 APPLIED 2026-11-19 by the boxholder (published 2026-11-17T22:21Z and 2026-11-18T03:40Z)

0.169.1 has no release notes. 0.170.0: oversized WebSocket requests fall back to
HTTP without needless retries; MCP OAuth credential races fixed; permission
updates and child threads keep their sandbox restrictions; WebRTC voice, OTel
header refresh, same-named MCP servers across environments. No memory change.
Held behind `issues/decisions/2026-10-28-codex-memory-v2-default-for-box-chats.md`.
- **Sources:** [rust-v0.170.0](https://github.com/openai/codex/releases/tag/rust-v0.170.0)

### 0.3.327 / Claude Code 2.1.327 — APPLIED 2026-11-19 (published 2026-11-17T20:35Z); breaking-change check passed

- **Breaking, RUNTIME:** `query()`, `startup()` and `prewarm()` refuse options
  that can't be sent to Claude Code (circular or BigInt fields); hook options
  must be real arrays (an event's value and a matcher's `hooks`). beebox's
  hooks (`core/sdk-hooks.ts`) return `hooks: [...]` arrays; the suite and probe
  will show any refused option when taken.
- **SDK:** `createSdkMcpServer()` servers in an agent's `mcpServers` are
  deprecated (beebox uses none); 0.3.326's SDK MCP reconnect fix and its string
  ids are reverted; remote MCP servers are retried for about a day after a drop.
- **RUNTIME fixes:** resumed sessions no longer lose answers after an empty
  reply or killed command, or stored messages after a resend with the same
  UUID; a compaction right after an output-limit cut keeps that reply's tool
  call; `claude -p` no longer hangs when a model-settings fetch stalls; Grep
  paging with `head_limit`/`offset` no longer repeats or skips results.
- **HARNESS:** `claude mcp add-json <name> -` reads JSON from stdin;
  `/status` lists broken agent, skill and hook files; `claude mcp add/remove`
  no longer deletes other keys from `.mcp.json`.
- **Action:** Applied 2026-11-19. The breaking option and hook-array checks held: typecheck (beebox and workstreams-app), steering probe (4/4) on bundled CLI 2.1.327, `pnpm -C beebox test` (15,866 pass, 5 skip). The Codex deploy gate also passed on the boxholder's `codex-cli 0.169.0`.
- **Sources:** [SDK 0.3.327](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03327), [Claude Code 2.1.327](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21327)

### 0.3.326 / Claude Code 2.1.326 — APPLIED 2026-11-18 (published 2026-11-16T18:44Z); re-read 2026-11-17

- **SDK:** `mcpServersDelivery: 'initialize'` sends `mcpServers` over stdin
  instead of the command line; the command-line default is deprecated, and an
  app that sets `pathToClaudeCodeExecutable` without choosing gets a
  `DeprecationWarning` once per process. beebox sets that path
  (`resolveClaudeCodeBinary()`) and passes no MCP servers. **Check when taken**
  whether the warning appears; if so, set `'initialize'`. Also: a hook request
  that arrives during start-up is answered instead of refused; secrets are
  masked in the `description` passed to `canUseTool`; SDK MCP request ids are
  now strings.
- **RUNTIME fixes:** resumed sessions no longer lose recent turns after a crash
  when the previous turn ended with an empty reply, or earlier history when
  memory ran low; a `max_tokens` over the model's limit is retried at the
  API's maximum; parallel MCP calls no longer read each other's saved results;
  a PreToolUse hook's `updatedInput` survives when several hooks answer.
- **HARNESS:** startup warning for incomplete `--allowedTools` entries; rules
  added in `/permissions` now warn when the settings file can't be written;
  `grep` in the Bash tool no longer skips some text files; background service
  no longer ends other users' processes on a reused PID.
- **Check result (2026-11-18):** a `query()` with `pathToClaudeCodeExecutable`
  set and no MCP servers raised no process warning, so beebox leaves
  `mcpServersDelivery` unset.
- **Action:** Applied 2026-11-18. Verified: typecheck (beebox and
  workstreams-app), steering probe (4/4) on bundled CLI 2.1.326,
  `pnpm -C beebox test` (15,820 pass, 5 skip).
- **Sources:** [SDK 0.3.326](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03326), [Claude Code 2.1.326](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21326)

### 0.3.324 / 0.3.325 / Claude Code 2.1.324 / 2.1.325 — APPLIED 2026-11-14, act-now (published 2026-11-13T18:47Z and 20:05Z)

0.3.324 is parity-only; 2.1.324 has no changelog section.
- **Act-now, RUNTIME security:** *"Fixed a security issue in how
  zstd-compressed responses are decoded."* Every beebox Claude session decodes
  API responses through the bundled CLI.
- **Lifts the 0.3.323 GLM hold:** *"Fixed sessions on many third-party gateways
  and Foundry stopping with a context length error on every turn instead of
  compacting."* GLM runs through such a gateway. The explicit env fix in
  `issues/bugs/2026-11-13-glm-sessions-assume-1m-context-on-claude-code-2-1-323.md`
  is still worth doing; not verified against GLM here.
- **SDK, checked clear:** the `sandbox` option no longer auto-approves
  sandboxed Bash (beebox sets no sandbox); read-only git in an untrusted repo
  now goes through the permission flow (agent runs and chat use
  `bypassPermissions`; scan vision has no tools); deny rules now remove an
  in-process SDK MCP tool from the list; `archiveSession()` / `listSessions()`
  `archived`; `hook_no_verdict` warning when a PreToolUse hook can't answer.
- **RUNTIME fixes:** recent turns no longer go missing from a session resumed
  after an unclean stop; subagents cut off at the output limit are asked for
  the whole answer again.
- **HARNESS:** sandboxed Bash follows the normal permission flow unless
  `autoAllowBashIfSandboxed`; scheduled tasks and `/loop` ask before running a
  skill that declares `allowed-tools` or hooks (`Skill(name)` in
  `permissions.allow` runs it unattended); isolated worktree sessions are
  refused `git bisect run`; several Bash permission gaps closed.
- **Action:** Applied 2026-11-14 ahead of the settling window. Verified:
  typecheck (beebox and workstreams-app), steering probe (4/4) on bundled CLI
  2.1.325, `pnpm -C beebox test` (15,416 pass, 9 fail, 4 skip; all in four
  files unrelated to the SDK: two deploy tests,
  `issues/bugs/2026-11-14-deploy-tests-red-after-release-switch.md`; the filed
  `issues/bugs/2026-11-13-cross-box-probe-box-install-test-fails-on-mac.md`;
  and the agent-browser os error 35 in `card-shot/run.e2e.test.ts`).
- **Sources:** [SDK 0.3.325](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03325), [Claude Code 2.1.325](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21325)

### Codex 0.168.0 / 0.169.0 — HELD with 0.165.0–0.167.2 (published 2026-11-13T03:54Z and 08:37Z)

0.168.0: open and resumed chats keep their saved model provider; steering
messages reach running turns sent during the final transcript save (both apply
to beebox's Codex chat); provider browsing, side-conversation workspace,
audio recordings. 0.169.0: interrupted turns close cleanly and a delayed abort
no longer interrupts a later turn; `codex exec` keeps project config and MCP
servers off in untrusted directories (`--trust` saves trust); bundled SQLite
3.54 with WAL fixes; custom model providers from the terminal. No memory
change. Held behind
`issues/decisions/2026-10-28-codex-memory-v2-default-for-box-chats.md`.
- **Sources:** [rust-v0.168.0](https://github.com/openai/codex/releases/tag/rust-v0.168.0), [rust-v0.169.0](https://github.com/openai/codex/releases/tag/rust-v0.169.0)

### 0.3.323 / Claude Code 2.1.323 — APPLIED 2026-11-14 with 0.3.325 (published 2026-11-12T20:33Z)

- **Hold, RUNTIME:** unrecognized model IDs now get a 1M context window
  (was 200K), and Anthropic says sessions on smaller-window vendors' models
  "can fail every turn until `/clear`". beebox runs `glm-*` models through the
  claude engine (`core/glm-key.ts`) with no context setting. Filed:
  `issues/bugs/2026-11-13-glm-sessions-assume-1m-context-on-claude-code-2-1-323.md`.
  Take 0.3.323 once the fix sets `CLAUDE_CODE_DISABLE_1M_CONTEXT=1` for GLM
  runs (or GLM is retired, 2026-12-15).
- **SDK:** a tool whose permission check errors after a PreToolUse hook allowed
  it now goes to `canUseTool` (beebox's hooks never allow); `tool_progress`
  heartbeats while hooks run long; `forkSession()` and `getSessionMessages`
  compaction fixes; `canUseTool` no longer suggests allow rules for writes to
  `.git` or `.claude`.
- **RUNTIME fixes:** `/compact` no longer summarizes away an unanswered
  message; a resumed session no longer joins the next message to an old
  interrupted one; non-streaming requests recover from the errors streaming
  ones do; memory spike after Claude changes a very large file fixed;
  finished subagent transcripts are freed sooner.
- **HARNESS:** a long list of Bash permission and sandbox fixes (rules through
  `sudo`/`env`, wildcard allow rules, `rm` judged from the wrong folder, Write
  past a Read deny, the sandbox switching off mid-session). The sandbox now
  refuses `git worktree add/move/remove` and commits in other worktrees; this
  repo's `.claude/settings.json` does not enable the sandbox, so worker
  sessions are unaffected. `--permission-mode auto` falls back to Manual when
  auto mode is unavailable. The laptop already runs 2.1.323.
- **Sources:** [SDK 0.3.323](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03323), [Claude Code 2.1.323](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21323)

### Codex 0.167.2 — HELD with 0.165.0–0.167.1, nothing relevant (published 2026-11-11T22:44Z)

Turns incremental tool updates on by default for Google Cloud Vertex AI.
beebox's Codex runs on the OpenAI provider. Held behind
`issues/decisions/2026-10-28-codex-memory-v2-default-for-box-chats.md`.

### Codex 0.167.1 — HELD with 0.165.0–0.167.0, nothing relevant (published 2026-11-10T21:32Z)

Unitemized release; its two commits add opt-in incremental tools for OpenAI
Responses and restrict legacy incremental tools to Bedrock. beebox uses
neither. Held behind
`issues/decisions/2026-10-28-codex-memory-v2-default-for-box-chats.md`.

### 0.3.321 / 0.3.322 / Claude Code 2.1.321 / 2.1.322 — APPLIED 2026-11-12 (published 2026-11-09T19:03Z and 2026-11-10T01:57Z); 0.3.320 never published

- **Model:** Claude Fable 5.2 (`claude-fable-5-2`) is the default Fable. beebox's
  `fable` alias still pins 5.1; `claude-fable-5-2` verified on the current pin
  (0.3.319). Filed:
  `issues/code-quality/2026-11-10-fable-alias-still-pins-fable-5-1.md`.
- **RUNTIME, wanted:** a turn no longer ends with "EPROTO: The TLS handshake
  failed" when the connection breaks mid-reply (a 2.1.302 regression the
  current pin carries; no beebox failure observed, so settled path); sessions
  no longer hang on save when memory runs out reading a transcript; high
  memory in long sessions reading single lines of large files fixed; resumed
  sessions read `initialize` during boot, so hooks register before start-up
  work. SDK: all hooks were dropped when one `hooks` event was `undefined`
  (beebox passes defined arrays); PreToolUse `ask` reasons fixed.
- **HARNESS, security:** MCP OAuth no longer sends refresh tokens to another
  host on a redirect; a read-only Bash command no longer runs outside the
  sandbox without a prompt; deny rules now cover the file a `cp`/`mv` into a
  directory writes; Bash commands no longer run in the wrong folder when
  several are sent at once. The account-email check now refuses only commands
  that also name a User-Agent, so scheduled runs no longer stop at its prompt.
- **Action:** Applied 2026-11-12, SDK pins only. Verified: typecheck (beebox and workstreams-app), steering probe (4/4) on bundled CLI 2.1.322, `pnpm -C beebox test` (15,108 pass, 2 fail, 4 skip; run with `BBX_TEST_IGNORE_LOAD=1` under memory-pressure level 2; `file-watcher.test.ts` passed alone, `card-shot/run.e2e.test.ts` failed alone with the agent-browser os error 35 recorded in `issues/closed/bugs/2026-07-10-agent-browser-screenshot-flake.md`; neither imports the SDK). The two Codex test failures from 10-30 and 11-07 are fixed on main.
- **Sources:** [SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md), [Claude Code 2.1.321](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21321)

### Codex 0.167.0 — HELD with 0.165.0 / 0.166.0 (published 2026-11-06T01:40Z)

Saved chats stay visible after switching model providers, and a chat that
cannot resume offers its transcript; automatic compaction accounts for output
retained from failed responses; network approval prompts close when their
requests end. New: `codex agents --no-daemon`, backend switching in the
session picker, image previews, opt-in system proxy settings. No change to
memory. Settles 2026-11-08T01:40Z; held behind
`issues/decisions/2026-10-28-codex-memory-v2-default-for-box-chats.md`.
- **Sources:** [rust-v0.167.0](https://github.com/openai/codex/releases/tag/rust-v0.167.0)

### 0.3.319 / Claude Code 2.1.319 — APPLIED 2026-11-08 (published 2026-11-06T00:59Z)

- **HARNESS, security:** fixed a sandbox escape when creating a worktree, a
  Bash permission bypass through a crafted environment prefix, Bash deny/ask
  rules missing quoted words, and a `sed` command skipping the permission check
  in accept-edits and auto mode. The laptop already runs 2.1.319. beebox's
  runtime uses `bypassPermissions` with no sandbox, so none is act-now there.
- **Changed:** self-paced `/loop` now ends when a turn finishes without
  rescheduling (`CLAUDE_CODE_LOOP_KEEPALIVE=1` restores the old behavior);
  PostToolUse hooks run on tool calls that finish after an interrupt;
  `permissions.denyInsteadOfPrompting` is new; auto mode with feature flags off
  no longer falls back to the built-in classifier.
- **RUNTIME:** background Bash commands that finish almost instantly no longer
  lose their output; Write no longer ends the turn as a refusal when it cannot
  read the file; failed SDK runs on a full disk report their own error. SDK:
  MCP task support (opt-in, `CLAUDE_AUTO_BACKGROUND_TASKS=1`);
  `session_writes_lost` only on exit 0; `deleteSession()` rejects with
  `ENOTEMPTY` when the folder remains.
- **Action:** Applied 2026-11-08, SDK pins only. Verified: typecheck (beebox and workstreams-app), steering probe (4/4) on bundled CLI 2.1.319, `pnpm -C beebox test` (14,383 pass, 3 fail, 2 skip; the two known Codex test failures, `issues/bugs/2026-10-30-codex-boundary-test-red-after-native-store.md` and `issues/bugs/2026-11-07-codex-turn-timeout-test-red.md`).
- **Sources:** [SDK 0.3.319](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03319), [Claude Code 2.1.319](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21319)

### 0.3.318 / Claude Code 2.1.318 — APPLIED 2026-11-07 (published 2026-11-03T21:55Z)

- **SDK, worth adopting:** result messages gain optional
  `credential_expires_at`, when the stored claude.ai sign-in ends. Each
  production box runs on its own long-lived Claude token, and an expired
  sign-in stopped this schedule on 2026-10-20. Filed:
  `issues/features/2026-11-04-warn-before-box-claude-login-expires.md`.
  Also: `config_file_invalid` startup failure reason; an interrupt now lists a
  message held behind a model change.
- **RUNTIME:** custom slash commands that fail no longer print nothing in SDK
  sessions; a message sent right after a model change is cancelled by Stop in
  headless sessions; non-interactive launches no longer replace an invalid
  `~/.claude.json` with defaults; unattended runs stop rewriting
  `~/.claude.json` on every run; `--continue` no longer loses the earlier
  conversation after a malformed tool call's retries run out (a 2.1.314
  regression, which the current pin `0.3.316` carries).
- **HARNESS:** macOS sessions with many running Bash commands no longer stall
  while memory grows; jobs no longer exit `Not logged in` when another terminal
  signs in again to the same account; version cleanup no longer deletes the
  binary of a process owned by another user; background subagents move shell
  commands to the background after 3 minutes.
- **Action:** Applied 2026-11-07, SDK pins only, so Codex stayed held. Verified: typecheck (beebox and workstreams-app), steering probe (4/4) on bundled CLI 2.1.318, `pnpm -C beebox test` (14,383 pass, 3 fail, 2 skip; run with `BBX_TEST_IGNORE_LOAD=1` under memory-pressure level 2 at low load; failures: the known `issues/bugs/2026-10-30-codex-boundary-test-red-after-native-store.md` and the new `issues/bugs/2026-11-07-codex-turn-timeout-test-red.md`, neither SDK-related). An earlier full run stalled six unrelated files for ~655 s together; they pass on their own.
- **Sources:** [SDK 0.3.318](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03318), [Claude Code 2.1.318](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21318)

### 0.3.317 / Claude Code 2.1.317 — APPLIED 2026-11-05 (published 2026-11-03T00:02Z)

- **SDK:** hook matchers gain `onFailure: "block"`, so a callback that throws
  or returns invalid output blocks the action. Checked: beebox's two SDK hooks
  (`core/sdk-hooks.ts`) are a PostToolUse card validator and a PreToolUse
  `git mv` nudge, both advisory; blocking on their failure would turn a hook
  bug into blocked work, so neither adopts it. Also new: a
  `session_writes_lost` system message after the result when a full disk kept
  the CLI from saving the transcript; `file_unchanged` removed from
  `FileReadOutput` (beebox does not reference it).
- **RUNTIME:** `claude -p` exits 1 when a full disk lost transcript writes;
  very long conversations no longer lose their earlier summary when compaction
  shortens its own request; partial Grep/Glob results at the time limit are no
  longer treated as complete; SendMessage to a running background agent moves
  its command to the background instead of waiting; lower memory in headless
  sessions with many plugin commands.
- **HARNESS:** a new check asks before a web or shell call sends the account
  email address to the network; subagents on a different model use that
  model's effort; Ctrl+C no longer stops all background agents when clearing
  typed text.
- **Action:** Applied 2026-11-05, SDK pins only, so Codex stayed held. Verified: typecheck (beebox and workstreams-app), steering probe (4/4) on bundled CLI 2.1.317, `pnpm -C beebox test` (14,356 pass, 1 fail, 2 skip; the known `issues/bugs/2026-10-30-codex-boundary-test-red-after-native-store.md`).
- **Sources:** [SDK 0.3.317](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03317), [Claude Code 2.1.317](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21317)

### 0.3.315 / 0.3.316 / Claude Code 2.1.315 / 2.1.316 — APPLIED 2026-11-02 (published 2026-10-30T21:04Z and 2026-10-31T00:39Z)

0.3.315 is parity-only, and 2.1.315 has no changelog section. 0.3.316 adds
`permissions.blockReadsExemptPaths` to `Settings` (beebox sets none). 2.1.316:
- **RUNTIME:** shell commands no longer stay running when Claude Code exits by
  itself (refused credentials); network requests no longer hang on a cut-off
  compressed response; sub-agents keep an inherited model when a background job
  wakes them; `CLAUDE_CODE_SUBAGENT_EFFORT` is new.
- **HARNESS:** Bash-tool scripts no longer stop after their first command when
  `SHELLOPTS` is exported (relevant to strict shell setups); multi-line bash
  aliases survive; a resumed conversation restores its plan after `/clear`.
- **Deprecation:** fast mode on Opus 4.8 ends 2026-11-30. Checked:
  `shared/model-ids.ts` only maps the old `claude-opus-4-8` name to current Opus.
- **Action:** Applied 2026-11-02, SDK pins only, so Codex stayed held. Verified: typecheck (beebox and workstreams-app), steering probe (4/4) on bundled CLI 2.1.316, `pnpm -C beebox test` (14,248 pass, 1 fail, 2 skip; the known `issues/bugs/2026-10-30-codex-boundary-test-red-after-native-store.md`).
- **Sources:** [SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md), [Claude Code 2.1.316](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21316)

### Codex 0.166.0 — HELD with 0.165.0 (published 2026-10-29T19:47Z)

Preserves approval and permission settings on resume and fork; reasoning-token
accounting survives resume and fork, avoiding premature compaction (both apply
to beebox's Codex chat); app-server start and stop races fixed; `codex queue
--resume`; `codex doctor --network-only`; keyboard transcript selection. No
new memory behavior. Settles 2026-10-31T19:47Z; held behind
`issues/decisions/2026-10-28-codex-memory-v2-default-for-box-chats.md`, since
it includes 0.165.0.
- **Sources:** [rust-v0.166.0](https://github.com/openai/codex/releases/tag/rust-v0.166.0)

### 0.3.314 / Claude Code 2.1.314 — APPLIED 2026-11-01 (published 2026-10-30T00:14Z); 0.3.313 never published

- **RUNTIME:** long SDK turns with many subagents no longer keep each
  subagent's tool results until the turn ends (memory); `claude -p` exits 1 and
  prints the error when startup fails, where it exited 0 silently; a broken
  unparseable reply and its retry prompts leave the conversation when Claude
  gives up; a PreCompact hook's output is cut at 10,000 characters; idle
  compaction also runs with telemetry off.
- **SDK:** a settings file left out of `settingSources` no longer supplies auto
  mode rules or saved permission consents (scan vision passes
  `settingSources: []`; agent runs use `bypassPermissions`).
  `permissions.blockWritesOutsideWorkingDirectories` is new in `Settings`.
- **HARNESS:** Bash-matching hooks now also run on Monitor shell commands;
  sandbox protections now apply to a worktree entered by `claude -p --resume`;
  background diff refreshes no longer take `.git/index.lock` (a cause of git
  commands failing at that moment); Bash clears inherited `which` aliases.
- **Action:** Applied 2026-11-01, SDK pins only, so Codex stayed held. Verified: typecheck (beebox and workstreams-app), steering probe (4/4) on bundled CLI 2.1.314, `pnpm -C beebox test` (14,131 pass, 1 fail, 2 skip; the known `issues/bugs/2026-10-30-codex-boundary-test-red-after-native-store.md`).
- **Sources:** [SDK 0.3.314](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03314), [Claude Code 2.1.314](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21314)

### Codex 0.165.0 — HELD pending a decision (published 2026-10-27T20:09Z)

- **Held:** *"Enabled memory v2 by default for fresh profiles."* Box Codex
  chats run as per-box users with fresh Codex homes, and `CODEX_FIXED_CONFIG`
  (`beebox/src/services/codex-binary.ts:18`) sets no memory key, so every box's
  Codex chats would start keeping Codex-side memories outside the box's cards.
  Decision filed: `issues/decisions/2026-10-28-codex-memory-v2-default-for-box-chats.md`.
  Take 0.165.0 (settles 2026-10-29T20:09Z) once it is decided, with the memory
  key pinned if the answer is off.
- Also: GPT-6.1 Terra in the catalogs; built-in Vertex AI provider; reasoning
  effort changes mid-conversation on by default; queued agent messages no
  longer restart work after an interrupt; no retry when a provider reports a
  model not found; remote MCP requests cancelled when dropped; a marketplace
  URL validation gap closed.
- **Sources:** [rust-v0.165.0](https://github.com/openai/codex/releases/tag/rust-v0.165.0)

### 0.3.312 / Claude Code 2.1.312 — APPLIED 2026-10-30 (published 2026-10-27T18:37Z)

SDK: `Settings` type gains auto-mode keys; AskUserQuestion answers can carry
`unanswered`; `resolveSettings()` reads managed auto-mode settings as the CLI
does. beebox uses none. Claude Code 2.1.312, for this repo: Write no longer
overwrites a very large CLAUDE.md or rules file after reading only its start;
`paths:` skills are found after a Bash `cd` deeper into the repo; a command
with an invalid name no longer stops all commands loading (which could leave
`claude -p` with no output); prompt/agent hooks run at most 24 at a time; a
subagent's `autoCompactWindow` now lowers the global window.
- **Action:** Applied 2026-10-30, SDK pins only, so Codex stayed held. Verified: typecheck (beebox and workstreams-app), steering probe (4/4) on bundled CLI 2.1.312, `pnpm -C beebox test` (13,722 pass, 2 fail, 2 skip; both failures are source- or clock-based: `issues/bugs/2026-10-29-encrypted-backup-summary-test-depends-on-clock.md`, `issues/bugs/2026-10-30-codex-boundary-test-red-after-native-store.md`).

### 0.3.311 / Claude Code 2.1.311 — APPLIED 2026-10-29 (published 2026-10-26T19:49Z)

- **RUNTIME, wanted:** `claude -p` and SDK sessions no longer save transcript
  messages out of order or keep messages that were taken back — beebox reads
  and resumes SDK transcripts (`core/usage.ts`, chat session code); no
  beebox failure observed, so settled path. Also: requests the API marked
  not-to-retry are no longer retried for minutes; subagents can use MCP tools
  from servers that connect after they start; a 200K+ request in a
  standard-context session compacts instead of stopping on "Usage credits
  required for 1M context"; Write/Edit no longer stall 5 s on very large
  changes; shell commands that hit their timeout return output so far.
- **SDK:** `ModelUsage` splits cache creation into 5m/1h lifetimes; background
  start-up work waits for the first model request (up to ~10 s) when a message
  arrives during start-up; minimum Node 18.14 (beebox runs Node 24).
- **HARNESS:** `SubagentStop` hooks now run once per subagent instead of about
  twice a minute; a subagent's isolated worktree is no longer removed while a
  background subagent it started still works in it; stale MEMORY.md /
  CLAUDE.md after auto-compaction fixed; `--output-format json`/`stream-json`
  escape DEL, C1 and format characters (parsed values unchanged).
- **Action:** Applied 2026-10-29 (`beebox` and `workstreams-app` pins). Verified: typecheck (beebox and workstreams-app), steering probe (4/4) on bundled CLI 2.1.311 (now hoisted to the root `node_modules`), `pnpm -C beebox test` (13,464 pass, 1 fail, 2 skip; the failure is a clock-dependent admin test, `issues/bugs/2026-10-29-encrypted-backup-summary-test-depends-on-clock.md`).
- **Sources:** [SDK 0.3.311](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03311), [Claude Code 2.1.311](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21311)

### 0.3.310 / Claude Code 2.1.310 — APPLIED 2026-10-26 (published 2026-10-23T21:21Z)

SDK parity-only. 2.1.310, for this repo: lower memory in SDK and `-p` sessions
during compaction with a very large transcript (beebox chat sessions run long);
compaction after "Prompt is too long" no longer keeps too much dense text such
as base64, so the next request does not fail again; an MCP tool call that times
out on an unanswered elicitation tells Claude not to repeat it. HARNESS:
background cleanup no longer deletes recent files when `cleanupPeriodDays` is
very large; read prompts show where a symlink leads.
- **Action:** Applied 2026-10-26. Verified: typecheck, steering probe (4/4) on bundled CLI 2.1.310, `pnpm -C beebox test` (12,997 pass, 2 fail, 2 skip; both in `ui-scan.annotations.test.ts`, a duplicate DOM id from `b43325339`).

### Codex 0.164.0 — APPLIED 2026-10-25 (published 2026-10-23T04:48Z)

- **Relevant to beebox's Codex chat:** resuming a session restores its saved
  thread settings instead of global defaults, and finds compressed histories;
  a failed compaction no longer leaves a partial summary in history; queued
  prompts wait for pending permission selections (beebox runs
  `approvalPolicy: "never"`).
- macOS sandbox hardening (case-variant metadata paths, replaceable symlinks
  to executables) — beebox runs `danger-full-access`. Credential masking for
  remote Bash; enterprise MCP sign-in; `/presets`; inline `/model` arguments;
  Bedrock setup wizard on by default. Disk-usage pruning of unused installs.
- **Action:** Applied 2026-10-25; the deploy gate passed on `codex-cli 0.164.0`.
- **Sources:** [rust-v0.164.0](https://github.com/openai/codex/releases/tag/rust-v0.164.0)

### 0.3.309 / Claude Code 2.1.309 — APPLIED 2026-10-25 (published 2026-10-22T20:35Z)

- **HARNESS, security and isolation fixes:** sandboxed Bash no longer runs the
  shell's startup files outside the sandbox before each command; sandboxed
  commands can no longer modify the `--mcp-config` file; worktree-isolated
  sessions now refuse some locale-prefixed and zsh arithmetic commands the
  isolation guard missed; Bash permission checks now prompt for wrapped or
  prefixed `cd … && git` compounds; an `Edit(path)` deny now blocks Bash
  redirects in subshell commands; worktrees Claude Code creates ignore git
  replace refs and no longer fetch objects on demand. The laptop already runs
  2.1.309.
- **Changed:** `sed -i` now gets the ordinary Bash prompt and runs as written
  (no edit preview), and `/rewind` no longer restores it.
- **RUNTIME:** a disabled MCP server is no longer reconnected by a later
  permission prompt in SDK sessions; long tool output previews no longer cut
  through an emoji and break `jq` on transcripts (beebox parses transcripts
  with `JSON.parse` per line). 0.3.309: `extractFromBunfs()` extracts into a
  per-user temp directory and re-extracts on byte mismatch; host
  `managedSettings` keep `disableAllHooks` and related keys (beebox passes
  none).
- **Action:** Applied 2026-10-25. Verified: typecheck, steering probe (4/4) on bundled CLI 2.1.309, `pnpm -C beebox test` (12,906 pass, 7 fail, 2 skip; all 7 in `test/deploy/box-install.test.ts`, which builds its own fixtures and was red on main after `b3bef5f26`).
- **Sources:** [SDK 0.3.309](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03309), [Claude Code 2.1.309](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21309)

### 0.3.305 – 0.3.308 / Claude Code 2.1.305 – 2.1.308 — APPLIED 2026-10-23 (0.3.305/0.3.306) and 2026-10-24 (0.3.307/0.3.308) (published 2026-10-20T19:29Z to 2026-10-22T04:19Z)

0.3.306 and 0.3.308 are parity-only; 2.1.306 is cloud-only and 2.1.308 is
unitemized.
- **RUNTIME:** 2.1.307 makes `setModel()` wait up to 15 s (was 5 s) for the API
  to confirm a model, so a slow confirmation no longer refuses the switch
  (beebox chat switches models); forks launched together are each told which
  launch is theirs (fork subagents are on by default since 0.3.302); HTTP MCP
  tool calls are no longer sent twice when the connection closes mid-call;
  unparseable tool calls are retried up to twice before the turn ends;
  subagent transcripts no longer record placeholder token usage.
- **SDK:** 0.3.305 stops a `setMcpServers` server being replaced by a
  same-named server from user settings, and fixes `startup()` with
  `initializeTimeoutMs: null` (beebox uses neither); `get_usage` gains
  `recommendations`/`fix`. 0.3.307 adds `wakeup_source` / `scheduled_for` to
  wakeup lifecycle frames.
- **HARNESS:** 2.1.305 fixes new worktrees in a bare repository starting from
  local HEAD instead of the default branch, unchanged subagent worktrees not
  being cleaned up, and Workflow resume re-running completed agents; 2.1.307
  fixes MCP servers staying failed in headless runs after the Mac sleeps while
  they connect. 2.1.305 adds `sandbox.allowNestedUserNamespaces`, which weakens
  the Linux sandbox's file protections when set; this repo does not set it.
- **Action:** `0.3.305` and `0.3.306` applied 2026-10-23. Verified: typecheck,
  steering probe (4/4) on bundled CLI 2.1.306, `pnpm -C beebox test` (12,502
  pass, 1 fail, 2 skip; the known `ui-scan.annotations` failure). `0.3.307` and
  `0.3.308` applied 2026-10-24: typecheck, steering probe (4/4) on bundled CLI
  2.1.308, `pnpm -C beebox test` (12,785 pass, 2 skip).
- **Sources:** [SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md), [Claude Code changelog](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md)

### 0.3.304 / Claude Code 2.1.304 — APPLIED 2026-10-22 (published 2026-10-19T19:48Z)

- **HARNESS, data-loss fix:** *"Fixed `claude --worktree` removing the worktree
  and its branch without asking at exit when HEAD was detached or on another
  branch, which could lose commits."* Native `--worktree` sessions are one of
  this repo's worktree paths. The laptop already runs Claude Code 2.1.304, so
  worker sessions have it; the pin does not carry the harness.
- **RUNTIME:** model switches, messages and interrupts no longer wait behind a
  context-usage check in SDK sessions (beebox chat steers mid-turn); a
  PreToolUse deny reason is no longer replaced by a timeout error when an SDK
  callback hook on the same call times out (beebox registers PreToolUse
  callbacks, `core/sdk-hooks.ts:159`); subagents no longer forget their latest
  work when messaged right after finishing; lower memory in long or resumed
  conversations; auto-mode classifier context no longer stored per request.
- **SDK:** `startup()` no longer counts SessionStart/Setup hook time toward its
  60 s limit, and keeps only the newest `hook_progress` per hook (beebox calls
  `query()`, not `startup()`); `getContextUsage()` row ids; browser-SDK
  `suspendSseStream` / `resumeSseStream`.
- **Action:** Applied 2026-10-22 with `0.3.303`. Verified: typecheck, steering probe (4/4) on bundled CLI 2.1.304, `pnpm -C beebox test` (12,413 pass, 1 fail, 2 skip; the failure is `ui-scan.annotations.test.ts`, which reads frontend source only and was red on main before this bump).
- **Sources:** [SDK 0.3.304](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03304), [Claude Code 2.1.304](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21304)

### 0.3.303 / Claude Code 2.1.303 — APPLIED 2026-10-22 with 0.3.304, unitemized (published 2026-10-18T21:15Z)

SDK parity-only; Claude Code 2.1.303 says only "Bug fixes and reliability
improvements". Nothing to assess. Applied 2026-10-22 with `0.3.304`.

### 0.3.302 / Claude Code 2.1.302 — APPLIED 2026-10-18 (published 2026-10-16T16:47Z); fork check passed

- **RUNTIME behavior changes, check when taken:**
  - Fork subagents (`subagent_type: "fork"`) are now on by default in SDK
    sessions, and a subagent's own Agent calls run in the foreground by default.
    beebox agent runs and chat (`bypassPermissions`) can now fork; the taking
    run should confirm nothing in beebox's subagent/task rendering
    (`core/chat/session/messages.ts` task events) mishandles a fork.
    `CLAUDE_CODE_FORK_SUBAGENT=0` turns it off.
  - An omitted `permissionMode` now starts in `default` on third-party providers
    or with telemetry off. Checked: every beebox `query()` either passes
    `bypassPermissions` (agent runs via `run.ts`, chat) or runs with
    `tools: []` (`services/scan-vision-claude/core.ts`).
- **Fixes:** structured output no longer delivers a refused response as
  `structured_output`; Read refuses image sources over 128 MB instead of loading
  them whole; "Prompt is too long" when stopping during compaction; prompt
  cache miss when a mid-session tool is reloaded through ToolSearch.
- **HARNESS:** worktree isolation no longer refuses to create or resume
  worktrees under git 2.56+ when a stray `.git` file points at a missing
  directory; `claude plugin` subcommands no longer exit before a queued
  settings write finishes; prompt/agent hooks run at most 12 at a time;
  `/config` gains an Idle compaction row.
- **Fork check (2026-10-18):** a `bypassPermissions` SDK session asked to use
  a fork made one `Agent` call with `subagent_type: "fork"` and emitted
  `task_started`, `task_updated` and `task_notification`. Every message went
  through `adaptSdkMessage` (`core/chat/session/messages.ts`) without error;
  beebox's task handling does not branch on `subagent_type`.
- **Action:** Applied 2026-10-18. Verified: typecheck, steering probe (4/4) on bundled CLI 2.1.302, `pnpm -C beebox test` (12,087 pass, 2 skip; lower than 10-17 because main converted the doctests, with more test files run).
- **Sources:** [SDK 0.3.302](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03302), [Claude Code 2.1.302](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21302)

### Codex 0.163.0 — APPLIED 2026-10-17 (published 2026-10-15T21:30Z)

- **Check when taken:** *"Daybreak is enabled by default for eligible
  accounts."* In 0.161.0 it was opt-in, with automatic Cyber routing omitted by
  default. beebox's Codex chat (`services/codex-sdk-session/core.ts`) sets no
  Daybreak or Cyber option, so it now gets the account's default. The taking
  run should confirm a box Codex thread still runs on the expected model and
  route.
- **Fixes relevant to beebox's Codex chat:** a resumed thread restores its
  permissions and network approvals; local commands finish when a child keeps
  an output pipe open; a follow-up sent mid-response now steers the turn.
- Network proxy hardening (permission before DNS, duplicate `Host` rejected).
  The bundled patched `zsh` is gone (beebox sets no shell flags). New `/config`
  search, leader key, `/daemon` restart, parallel read-only tools.
- **Daybreak check (2026-10-17):** a thread built with beebox's own
  `codexSdkThreadOptions` / `codexSdkConfig` (danger-full-access, no model) in a
  fresh git repository answered normally; its rollout recorded
  `cyber_access_program: "standard"`, so Daybreak did not route it to a Cyber
  program. Its model came from this laptop's `~/.codex/config.toml`
  (`gpt-6-astra`), so the probe does not show what a production box inherits.
- **Action:** Applied 2026-10-17; the deploy gate passed on `codex-cli 0.163.0`.
- **Sources:** [rust-v0.163.0](https://github.com/openai/codex/releases/tag/rust-v0.163.0)

### 0.3.301 / Claude Code 2.1.301 — APPLIED 2026-10-17 (published 2026-10-15T14:35Z)

- **SDK:** per-tool `permission_policy` on SDK MCP servers; `BUILTIN_TOOL_NAMES`
  and `LEGACY_TOOL_NAME_ALIASES` exports (could replace the hand list in
  `shared/known-tools.ts`, which renders only a subset); `reloadPlugins({
  addPlugins })`; `setModel()` works at a usage limit. A full disk that blocks
  login refresh now reports `invalid_request` with null status, not
  `authentication_failed`/401 — checked: beebox keys on neither code.
- **Claude Code, RUNTIME:** a tool call cut off mid permission check by a
  mid-turn message is no longer reported as user-rejected (beebox chat steers
  mid-turn); Grep/Glob report a failed search instead of no matches; Read no
  longer reads `.parquet`/`.xlsm`/`.epub`/`.heic` as text.
- **Claude Code, HARNESS:** quitting no longer removes a `WorktreeCreate`-hook
  worktree that may hold unpushed commits without asking — this repo creates
  worktrees through such a hook; full-disk refresh errors now name the disk;
  short commands exiting mid token refresh no longer cause sign-outs.
- **Action:** Applied 2026-10-17. Verified: typecheck, steering probe (4/4) on bundled CLI 2.1.301, `pnpm -C beebox test` (12,713 pass, 2 skip).
- **Sources:** [SDK 0.3.301](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03301), [Claude Code 2.1.301](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21301)

### 0.3.300 / Claude Code 2.1.300 — APPLIED 2026-10-16 (published 2026-10-14T14:28Z); transcript-row check passed

- **Check before applying (RUNTIME):** 2.1.300 *"changed local session
  transcripts to also record each API request's system prompt, tools and
  parameters."* beebox reads SDK `.jsonl` transcripts (`core/usage.ts`,
  `core/chat/session/deliver-user-message.ts`, `transcript-paths.ts`). The
  readers stream line by line (`jsonlLines`), so a large row does not load a
  whole file, but the run that takes this version should look at one fresh
  transcript: the new row type, its size per turn, and that `core/usage.ts`
  and the chat history views skip it.
- **SDK changes, checked clear:** `updatedInput` from PreToolUse /
  PermissionRequest hook callbacks is now validated and unknown keys dropped
  (beebox hooks in `core/sdk-hooks.ts` return no `updatedInput`);
  `thinking: disabled` / `maxThinkingTokens: 0` become adaptive on models that
  cannot turn thinking off (beebox sets neither); `importSessionToStore` keeps
  rows with U+2028/U+2029; the 0.3.292 `suppressAlwaysAllowRule` is reverted.
- **Claude Code, RUNTIME:** resuming an SDK session no longer loses messages a
  compaction kept after an output-limit cut, or the compaction summary after a
  retried reply (compactions from this version on) — beebox resumes chat
  sessions; exit now force-kills background commands 1.5 s after asking.
- **Claude Code, HARNESS:** SessionEnd hooks now run on exit with a background
  command still running; `--worktree` no longer starts from the wrong commit
  when a tag or branch looks like a commit ID, and its starting git status names
  the new worktree's branch; plugin `WorktreeCreate`/`WorktreeRemove` hooks now
  run with `--worktree` (this repo's are settings hooks); Claude stops polling
  or sleeping on a background command's output file.
- **Check result (2026-10-16):** a fresh 2.1.300 SDK session (one Bash call)
  wrote three new row types: `api-request-shape` (1 row, 28 KB),
  `api-request-blob` (3 rows, 30 KB) and `api-request` (about 1.5 KB per
  request), about 61 KB in total, beside 110 KB of existing `attachment` rows.
  `core/usage.ts` keeps only `assistant` rows; `renderSessionCompact`
  (`core/chat/transcript-render.ts`) rendered the transcript with no new-row
  text. Transcripts grow, but no reader breaks.
- **Action:** Applied 2026-10-16. Verified: typecheck, steering probe (4/4) on bundled CLI 2.1.300, `pnpm -C beebox test` (12,572 pass, 2 skip).
- **Sources:** [SDK 0.3.300](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03300), [Claude Code 2.1.300](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21300)

### 0.3.299 / Claude Code 2.1.299 — APPLIED 2026-10-15 (published 2026-10-14T00:23Z); re-read 2026-10-14, not act-now

`0.3.297` / `0.3.298` were never published to npm (their changelog lines are
parity-only).
- **Checked, not act-now:** *"Fixed a regression in 2.1.296 where cloud and
  headless sessions could run an approved tool call twice if a new message
  arrived as the session resumed after a restart."* The pin bundles 2.1.296.
  The path is the hosted interrupted-turn re-run
  (`CLAUDE_CODE_RESUME_INTERRUPTED_TURN`), which beebox does not set.
- **SDK:** CronCreate/CronList `nextFireAt`; elicitation `property_order`;
  queued content-block messages no longer run together without a line break
  when merged (beebox chat queues steering messages; formatting only); reserved
  MCP server names refused.
- **Claude Code, RUNTIME:** memory no longer grows without bound when debug
  output goes to an unread stderr (beebox passes no debug flags); SDK sessions
  leave auto mode when the host switches to a model without it; streams through
  a custom `ANTHROPIC_BASE_URL` wait 300 s, not 180 s.
- **Claude Code, HARNESS:** idle compaction for 200K+ token terminal
  conversations idle ~54 min (`"idleCompaction": false` turns it off);
  `/usage` warnings for max effort and workflows; a sandboxed shell can no
  longer write into a `--plugin-dir` folder.
- **Action:** Applied 2026-10-15. Verified: typecheck, steering probe (4/4) on bundled CLI 2.1.299, `pnpm -C beebox test` (12,458 pass, 2 skip).

### Codex 0.162.1 — APPLIED 2026-10-13, nothing relevant (published 2026-10-09T19:44Z)

Fixes a TUI crash on multi-line asynchronous questions, and startup failures
from feature-setting differences between a running background server and CLI
defaults. beebox drives Codex through `@openai/codex-sdk` with no TUI and no
background server. Applied 2026-10-13 with `0.162.0`; the deploy gate passed on `codex-cli 0.162.1`.
- **Sources:** [rust-v0.162.1](https://github.com/openai/codex/releases/tag/rust-v0.162.1)

### 0.3.296 / Claude Code 2.1.296 — APPLIED 2026-10-13 (published 2026-10-09T16:59Z)

- **SDK:** `initialize` reports `claude_code_version`; `AgentDefinition` gains
  `autoCompactWindow`; the `sandbox` option now merges with an inline
  `settings.sandbox` block (beebox passes neither); MCP description limit 2,048
  → 4,096 (no MCP servers in beebox runtime).
- **Claude Code, RUNTIME:** SDK cost figures now price Sonnet 5.5 cache reads at
  $0.10/Mtok (was $0.20) — beebox cost displays that read SDK totals will drop
  for Sonnet 5.5; `CLAUDE_CODE_RESUME_INTERRUPTED_TURN` no longer re-runs a
  finished turn; resumed subagents are no longer told a shutdown-interrupted
  tool call was user-rejected; Edit refuses non-UTF-8 files instead of
  mangling non-ASCII characters.
- **Claude Code, HARNESS:** Esc during a `UserPromptSubmit` hook no longer ends
  headless sessions or lets the unchecked prompt through; Bash checks now prompt
  for `BASH_ARGV0` assignment tricks; secret redaction in shared transcripts
  and debug logs catches more values; `--debug` logs each command hook's
  outcome and duration (useful for slow `.claude/` hooks).
- **Action:** Applied 2026-10-13 (two days late; see the recommendation). Verified: typecheck, steering probe (4/4) on bundled CLI 2.1.296, `pnpm -C beebox test` (12,384 pass, 2 skip).
- **Sources:** [SDK 0.3.296](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03296), [Claude Code 2.1.296](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21296)

### Codex 0.162.0 — APPLIED 2026-10-13 with 0.162.1 (published 2026-10-08T18:55Z)

- **Linux sandbox hardening** (startup with several denied files; writable
  sandbox-construction executables rejected; ripgrep config can no longer weaken
  deny-glob masks). Checked: beebox runs box Codex chats with
  `danger-full-access` (`beebox/src/services/codex-sdk-session/sandbox.ts`), so
  no sandbox is in play and this is not act-now.
- New TUI threads respect server model and reasoning-summary defaults (explicit
  overrides kept); `apply_patch` preserves CRLF; `Retry-After` honored. New:
  managed Git worktree tools (behind the worktrees feature), `/copy`, clickable
  URLs, custom-provider web access and remote compaction. None used by beebox.
- **Action:** Applied 2026-10-13 with `0.162.1`.
- **Sources:** [rust-v0.162.0](https://github.com/openai/codex/releases/tag/rust-v0.162.0)

### 0.3.295 / Claude Code 2.1.295 — APPLIED 2026-10-13 with 0.3.296 (published 2026-10-08T18:22Z)

- **SDK, verify when taken:** option values are now sent in the same argument
  as their flag (`--flag=value`). beebox passes options only through `query()`,
  so the steering probe and suite cover it.
- **SDK fixes:** streamed assistant text keeps its `citations`;
  `rate_limit_event` `allowed_warning` now carries the overage fields, and
  `SDKRateLimitInfo` gains `overageEnabled` (beebox's quota classification reads
  limit messages; no change needed). MCP-related caps and fixes do not apply
  (no MCP servers in beebox runtime).
- **Claude Code, RUNTIME:** `claude -p` prints on stderr what a run is waiting
  for when it stays open after its last turn (pairs with 0.3.292's
  background-command wait); a skill's `allowed-tools` and `effort` no longer
  dropped in `-p` runs; `--tools` now applies to built-in tools that register
  after launch.
- **Claude Code, HARNESS:** new `onFailure: "block"` for command/HTTP hooks (a
  hook that cannot start or times out blocks the action) — an option for this
  repo's guard hooks, not adopted here; subagents in their own linked worktree
  no longer see the parent session's git branch/status; an async SessionStart
  hook's unchanged context is no longer re-added on each resume;
  `CLAUDE_ENV_FILE` variables now reach Bash after `/resume` or `/branch`;
  background sessions no longer inherit `FORCE_COLOR=3`; a file is no longer
  treated as read after a `cat` that printed nothing, and Edit no longer trusts
  an unchanged mtime.
- **Action:** Applied 2026-10-13 with `0.3.296`; the `--flag=value` option passing held under the steering probe and the suite.
- **Sources:** [SDK 0.3.295](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03295), [Claude Code 2.1.295](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21295)

### 0.3.294 / Claude Code 2.1.294 — APPLIED 2026-10-13 with 0.3.296, nothing relevant (published 2026-10-08T16:36Z)

SDK parity-only. 2.1.294 fixes `prompt` and `agent` hooks written as
instructions allowing what they should block, and how Stop/SubagentStop prompt
hooks are judged. Checked: `.claude/` defines no `prompt` or `agent` hooks.
Applied 2026-10-13 with `0.3.296`.

### Codex 0.161.0 — APPLIED 2026-10-09 (published 2026-10-07T15:58Z)

- **GPT-6.1 Sol is the default model** in the bundled and Bedrock catalogs.
  beebox's `sol` alias still pins `gpt-6-sol`
  (`beebox/src/shared/model-ids.ts`); tracked in the open alias issue.
- **Thread resume includes the latest committed history** — relevant to
  beebox's Codex chat, which resumes threads (`services/codex-sdk-session/core.ts`).
  No observed beebox failure, so settled path.
- Approved filesystem escalation keeps denied reads and network restrictions;
  launch permissions survive reconnects; SQLite corruption detected earlier and
  the damaged database kept as a backup; retries honor server retry guidance.
- New and opt-in: `/mcp login`, voice device selection, Daybreak (off by
  default), `cyberAccessProgram` in the TypeScript SDK. beebox uses none.
- **Action:** Applied 2026-10-09; the deploy gate passed on `codex-cli 0.161.0`. *Corrected 2026-10-17:* this entry said boxes now inherit GPT-6.1 Sol. A box with no configured model gets whatever default its Codex home and the server resolve; that was not verified.
- **Sources:** [rust-v0.161.0](https://github.com/openai/codex/releases/tag/rust-v0.161.0)

### 0.3.293 / Claude Code 2.1.293 — APPLIED 2026-10-09 (published 2026-10-07T17:21Z)

- **SDK:** adds optional `subagent_type` to `background_tasks_changed` entries.
  No beebox use.
- **Claude Haiku 5.5** (`claude-haiku-5-5`) is now the default Haiku on the
  Anthropic API. beebox's `haiku` alias pins `claude-haiku-4-5-20251001`; noted
  in the open alias issue.
- **HARNESS:** fixed Claude treating its own last pre-compaction actions as done
  after compaction and redoing or retracting finished work (long worker
  sessions); path-scoped rules and nested `CLAUDE.md` files now load when a file
  is viewed with `cat`/`head`/`sed -n`/`grep` in Bash, so worker sessions may
  pick up nested instruction files they used to miss; `SendMessage` no longer
  suggested when a tool list removes it. Reverted: the 2.1.281 auto-mode denial
  wording, and the 2.1.290 cloud `/loop` wakeup fix (cloud only).
- HTTP MCP memory leak fixed; beebox runtime configures no MCP servers.
- **Action:** Applied 2026-10-09. Verified: typecheck, steering probe (4/4) on bundled CLI 2.1.293, `pnpm -C beebox test` (11,981 pass, 2 skip); `claude-haiku-5-5` answered a `query()` on this pin.
- **Sources:** [SDK 0.3.293](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03293), [Claude Code 2.1.293](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21293)

### Codex 0.160.1 — APPLIED 2026-10-07, nothing relevant (published 2026-10-05T18:33Z)

Backport to 0.160: remote stdio MCP servers launched with explicitly configured
remote environment variables keep `SYSTEMROOT`, `TEMP` and `TMP` (a Windows
executor fix). beebox runs Codex on macOS and Linux and configures no remote
stdio MCP servers. Applied 2026-10-07; the deploy gate passed on `codex-cli 0.160.1`.
- **Sources:** [rust-v0.160.1](https://github.com/openai/codex/releases/tag/rust-v0.160.1)

### 0.3.292 / Claude Code 2.1.292 — APPLIED 2026-10-08 (published 2026-10-06T17:14Z); background-command check passed

- **RUNTIME, behavior change to check before applying:** *"Fixed one-shot
  `claude -p` and Agent SDK runs stopping a background command 5 seconds after
  the final result … both are now waited for."* A beebox agent run
  (`core/agent/invoke/run.ts`, `bypassPermissions`) that starts a background
  Bash command could now stay open after its result. `runAgent` has no
  wall-clock bound of its own (abort only through the caller's `signal`).
  Before taking this version, confirm whether `runAgent` returns at the
  `result` message or waits for the process to exit; if the second, the
  schedules or chat that call it need a bound.
- **SDK additions, no beebox use:** `agent_id` on subagent messages,
  `parent_task_id` / `run_id` on task events, typed `ListAgents` results,
  `recipient_kind` on SendMessage, `suppressAlwaysAllowRule` in `canUseTool`
  options (beebox passes no `canUseTool`). Subagents with declared auto mode now
  use `canUseTool` when auto mode is unavailable.
- **Claude Code, HARNESS:** `<system-reminder>` tags in hook output are now
  escaped (checked: `.claude/` hooks emit none). Agent tool gains `effort`.
  Fixed scheduled tasks after `/resume`/`/clear` never firing, and a background
  session's `/loop` stopping after a process restart. Stdio MCP servers now
  negotiate protocol 2026-07-28 by default (beebox runtime configures no MCP
  servers). `claude -p` / SDK first turn no longer waits on HTTP/SSE MCP
  `resources/list`. Security fixes (UNC paths, 8.3 names, sandbox read-deny
  re-points, mid-read link swaps) are Windows-only or sandbox-only here.
- **Check result (2026-10-08):** `consumeAgentStream` (`beebox/src/core/agent/invoke/stream.ts`) waits at most `STREAM_END_GRACE_MS` (10 s) after the `result` message, then terminates the CLI. An agent run cannot be held open by a background command.
- **Action:** Applied 2026-10-08 on the settled path. Verified: typecheck, steering probe (4/4) on bundled CLI 2.1.292, `pnpm -C beebox test` (11,731 pass, 2 skip).
- **Sources:** [SDK 0.3.292](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03292), [Claude Code 2.1.292](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21292)

### 0.3.291 / Claude Code 2.1.291 — APPLIED 2026-10-08 with 0.3.292 (published 2026-10-06T03:33Z); probed, not act-now

SDK parity-only. Claude Code 2.1.291 fixes two regressions: cloud sessions
dropping permission answers (2.1.290; not beebox), and *"the last messages of a
session could be lost when quitting"* (2.1.288). The pin bundles 2.1.289, and
beebox resumes chat and agent sessions from the `.jsonl` transcript, so this
was probed on the current pin: five SDK sessions (`query()` to completion, as
`runAgent` does) all kept their final reply in the transcript. The normal
SDK end path is not affected; an interrupted or aborted session was not probed.
- **Action:** Applied 2026-10-08 with `0.3.292`.

### 0.3.290 / Claude Code 2.1.290 — APPLIED 2026-10-07 (published 2026-10-05T18:15Z); re-read 2026-10-06

- **RUNTIME, wanted by beebox's chat:** *"Fixed `includePartialMessages`
  streams leaving a message without `message_stop` when the stream was cut,
  interrupted or fell back to non-streaming."* Follows the 0.3.287 fix; the web
  chat streams partial messages (`webapp/routes/chat/register.ts:100`).
- **SDK, no beebox use:** WebFetch `offset`; Claude in Chrome results keep
  `_meta`; deny/ask rules now catch `toolAliases` tools under wildcards;
  `--replay-user-messages` duplicate-uuid timing; `resume_reason` widened.
  The type diff also adds an `OfferChromeSetup` tool and an `idleCompaction`
  setting; neither is in the changelog, and beebox's renderers fall back for
  unknown tools (`shared/known-tools.ts`).
- **Claude Code, HARNESS:** fixed background agents failing with "Agent stalled"
  and Workflow subagents restarting after a Mac wakes from sleep (this laptop
  sleeps); `/loop` and scheduled tasks now survive compaction; Bash permission
  checks now prompt for `rg` / `git grep` with shell-expanded wildcards and for
  some zsh variable names (worker sessions under manual rules may see more
  prompts); unbounded memory on very large HTTP MCP responses (beebox runtime
  has no MCP servers).
- **Action:** Applied 2026-10-07 on the settled path. Verified: typecheck, steering probe (4/4) on bundled CLI 2.1.290, `pnpm -C beebox test` (13,184 pass, 2 skip).
- **Sources:** [SDK 0.3.290](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03290), [Claude Code 2.1.290](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21290)

### 0.3.289 / Claude Code 2.1.289 — APPLIED 2026-10-05 (published 2026-10-03T20:12Z); re-read 2026-10-05

SDK parity-only; `sdk.d.ts` byte-identical to `0.3.288`. Claude Code 2.1.289 is
mostly mod/plugin rendering fixes. What touches this repo:
  - **Bash deny/ask rules under sandbox auto-allow** no longer miss a command
    behind an env-var prefix with an expanded value (`TZ="$HOME" rm -rf build`)
    or after a bare variable assignment. HARNESS: worker sessions run with
    permission rules; this closes a bypass only when the sandbox auto-allows
    commands. RUNTIME: beebox agents run `bypassPermissions` without the
    sandbox, so unaffected.
  - Deny rules on a nested part of a compound shell command now hold over a
    user-installed mod's approval on managed machines (not this setup).
  - `Read` deny rules now apply to IDE @-mentions through a symlink (IDE only).
- **Beebox applicability:** no change needed; the harness fix arrives with the
  installed Claude Code, not this pin.
- **Action:** Applied 2026-10-05 on the settled path.

### 0.3.288 / Claude Code 2.1.288 — APPLIED 2026-10-05 (published 2026-10-02T18:33Z)

- **Upstream:** SDK parity-only. 2.1.288 is large; what touches this repo:
  - Mid-response API timeouts no longer fail the turn — non-interactive sessions
    and subagents continue from the partial response, and thinking-only responses
    are retried.
  - *"Fixed headless (`-p` / SDK) sessions occasionally ignoring SIGTERM when a
    supervisor such as `timeout` or systemd sends SIGCONT alongside it."* The
    schedule runner kills a run at its `timeout`, and prod boxes run under
    systemd.
  - Resume robustness: `--resume` no longer drops files a compaction had just
    restored, no longer misses saving a turn's last response, no longer loads a
    transcript cut short by a concurrent rewrite, and no longer drops earlier
    thinking from conversations started on 2.1.286 or earlier.
  - "Prompt is too long" instead of auto-compacting when the last reply reported
    zero token usage — the wedge family.
  - Reporting a message to another session as delivered when that session held
    it — corrected, with SDK sessions now able to learn of it mid-turn.
- **Beebox applicability:** fixes only; nothing to adjust.
- **Action:** Applied 2026-10-05 with `0.3.289`.
- **Sources:** [Claude Code 2.1.288](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21288)

### Codex 0.159.3 / 0.160.0 — APPLIED 2026-10-05 (published 2026-09-30T23:02Z and 2026-10-01T20:26Z)

`0.159.3` adds optional account-security reminders for local ChatGPT sign-ins.
`0.160.0`: sessions can start outside a project with workspace defaults where
policy permits, and resumes restore saved permissions; unsent queued messages
resume after reconnection without duplicate sends; subagents receive their
environment's configuration or preparation failure; SQLite stalls during
connection setup are fixed and initialization errors are no longer masked as
timeouts; explicit provider model catalogs no longer include unsupported bundled
models. No removals.
- **Action:** Applied 2026-10-05, both versions and both pins; the deploy gate passed on `codex-cli 0.160.0`. A 2026-10-03 attempt was reverted before commit because a registry stall left `node_modules/@openai/codex-darwin-arm64` at `0.159.2`.
- **Sources:** [rust-v0.159.3](https://github.com/openai/codex/releases/tag/rust-v0.159.3), [rust-v0.160.0](https://github.com/openai/codex/releases/tag/rust-v0.160.0)

### 0.3.287 / Claude Code 2.1.287 — APPLIED 2026-10-05 (published 2026-10-01T17:03Z)

- **SDK, wanted by beebox's chat:** *"Fixed `includePartialMessages` streams
  sending a cut-short reply's `message_stop` late or never, so apps could show
  the reply as still in progress."* The web chat registers with
  `includePartialMessages: true` (`webapp/routes/chat/register.ts:100`) and the
  frontend renders the text deltas (`chat-actors.ts`), so a reply cut short could
  have stayed "in progress" on screen.
- **SDK, checked and clear:** a WebFetch or WebSearch call that steps aside for
  a priority `now` message now returns `tool_use_result: { detachedToolCall: true }`,
  with the result in a later turn — the same priority-`now` change as `0.3.286`.
  beebox reads `tool_use_result` only transcript-side, for `toolUseResult.file.base64`
  media (`cli/lib/session-media-extract.ts`, `session-oversize.ts`); the new shape
  has no `file` and is ignored. MCP `structuredContent` over 1 MB is now omitted —
  beebox has no MCP servers.
- **2.1.287, relevant:** a folder's CLAUDE.md is no longer attached a second time
  after a resume or a compaction — beebox resumes constantly; `claude -p` and SDK
  sessions no longer repeat a model fallback on every later message after a
  mid-reply model switch; tool heartbeats now reach SDK hosts while the response
  stream is stalled; a dangerous `rm` no longer loses its always-ask safeguard when
  the same command redirects to a `~` or wildcard path. New: "Claude Mods",
  plugins that may modify deeper behavior, and a built-in side-agent mod;
  `bareElicitationCapability` for MCP servers that stop connecting after the URL
  prompt change (beebox has none).
- **Action:** Applied 2026-10-05 with `0.3.289`; the `includePartialMessages` fix for beebox's web chat is now in the pin. The steering probe passed on bundled CLI 2.1.289, and `pnpm -C beebox test` passed (12,778 pass, 2 skip). A 2026-10-03 attempt was reverted with the Codex bump when `pnpm install` stalled.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03287), [Claude Code 2.1.287](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21287)

### Codex 0.159.2 — APPLIED 2026-10-02 (published 2026-09-30T00:03Z)

A single fix: console windows no longer flash on Windows when Codex launches
background processes and sandboxed commands. Nothing for beebox.
- **Action:** Applied 2026-10-02 on the settled path (~70h old), both pins.
  Deploy gate on the workspace binary:
  `CODEX_HOME=$(mktemp -d) node_modules/.bin/codex plugin --help` exits 0 on
  `codex-cli 0.159.2`.
- **Sources:** [Codex rust-v0.159.2](https://github.com/openai/codex/releases/tag/rust-v0.159.2)

### 0.3.286 / Claude Code 2.1.286 — APPLIED 2026-10-02 (published 2026-09-30T17:17Z); the steering probe passed

- **The change the steering probe gates on:** *"Changed a person's priority
  `now` message to move running shell commands, agents and MCP calls to the
  background and join the running turn instead of stopping it."* beebox's chat
  steering sends priority `now` messages, and `beebox/src/scripts/sdk-steering-probe/run.ts`
  has a "priority now (soft interrupt, not lost)" scenario that today expects the
  message answered in its own turn after the interrupt. Read literally, `0.3.286`
  answers it inside the running turn instead, which is the kind of shift the
  probe exists to catch and which would then need `docs/chat-session-lifecycle.md`
  and the chat steering design reconciled before shipping. Not verified ahead of
  time: the probe resolves the bundled binary through beebox's own install
  (`src/core/sdk-binary-path.ts` has no override), and swapping the SDK under a
  running suite would corrupt it. The probe will decide when this reaches the
  pin, no earlier than 2026-10-02.
- **SDK, checked and clear:** *"Changed the TypeScript Agent SDK to leave an
  omitted `permissionMode` to Claude Code, so a settings `defaultMode` now
  applies and, on third-party providers or with telemetry off, the session starts
  in auto mode like `claude -p`."* Checked every `query()` site. Agent runs
  (`core/agent/invoke/run.ts:82`) and chat (`services/claude-chat/core.ts`) pass
  `bypassPermissions`. Scan vision (`services/scan-vision-claude/core.ts`) omits it but
  runs with `tools: []` and `settingSources: []`, so no `defaultMode` can load and
  auto mode has nothing to review. `bin/agent-quotas-requests.ts` also omits it,
  for a usage query.
- **SDK, relevant:** foreground subagents no longer miss the task-tracking tools
  when they are listed in `tools`/`allowedTools` — relevant if
  `issues/decisions/2026-09-11-todowrite-leaves-default-tools-on-current-models.md`
  is ever resolved by opting in.
- **2.1.286, relevant:** `--resume` / `--continue` no longer lose every turn after
  a batch of parallel tool calls when the earlier session crashed; API 400s after
  a tool or hook returned a non-text value are fixed (beebox's SDK hooks return
  objects, as the protocol expects); every turn failing when the API refuses the
  model an alias resolves to now retries once on the previous model of the same
  tier. Several more secret-redaction fixes in logs and transcripts.
- **Action:** Applied 2026-10-02 on the settled path (~52h old).
  **The expectation above was wrong.** The steering probe ran first, on an idle
  machine, and all four behaviors held — including "priority now", whose
  scenario pushes during a running `sleep 8` Bash call, which is exactly the case
  the changelog describes. The message was still answered in its own turn after
  the interrupt (two results), not joined into the running one. To rule out the
  probe testing a stale CLI, checked the binary it resolves:
  `resolveClaudeCodeBinary()` returns this install's
  `@anthropic-ai/claude-agent-sdk-darwin-arm64/claude`, which reports 2.1.286 —
  so the updater's "(binary: 2.1.226)" line is only the root copy, as already
  filed. The changed behavior may be gated on something the SDK's priority field
  does not carry; on what beebox sends, nothing changed.
  `pnpm -C beebox test`: **12,720 pass, 4 fail, 2 skipped**. All four failures
  are `test/core/pdf/extract.integration.test.ts`, which runs the real
  `uvx docling` subprocess and times out at 300s on this machine, alone as well
  as in the suite. It touches neither the Agent SDK nor Codex, so it is not
  this bump's.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03286), [Claude Code 2.1.286](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21286)

### Codex 0.159.0 / 0.159.1 — APPLIED 2026-10-01 (published 2026-09-29T08:10Z and 20:36Z)

- **Removals, checked clear:** `0.159.0` removes automatic follow-up prompt
  suggestions with the `tui.prompt_suggestions` setting, and the bundled
  `plugin-creator` skill. Nothing in `beebox/src`, `beebox/plugins`, `bin/` or
  `.claude/` references either.
- **`0.159.0`, relevant:** `.aws` directories are protected by default under
  writable roots, and approved commands keep explicit filesystem denials; an
  opt-in `instant_interrupt` lets new input steer mid-response; app-server clients
  can paginate thread history from an item.
- **`0.159.1`** makes GPT-6.1 Sol the default in the bundled and Bedrock
  catalogs. beebox's `sol` alias names `gpt-6-sol`, one step behind again — noted
  on `issues/code-quality/2026-09-28-sonnet-alias-still-pins-sonnet-5.md`.
- **Action:** Applied 2026-10-01 on the settled path, both versions and both pins. Deploy gate on the workspace binary:
  `CODEX_HOME=$(mktemp -d) node_modules/.bin/codex plugin --help` exits 0 on
  `codex-cli 0.159.1`.
- **Sources:** [rust-v0.159.0](https://github.com/openai/codex/releases/tag/rust-v0.159.0), [rust-v0.159.1](https://github.com/openai/codex/releases/tag/rust-v0.159.1)

### 0.3.285 / Claude Code 2.1.285 — APPLIED 2026-10-01 (published 2026-09-29T17:35Z)

- **Behavior change to watch:** *"Changed Bash/PowerShell `timeout` to bound a
  `run_in_background` command (was ignored; default 30 min, max 2 h); the
  `stopped` task notification for a stop at that limit says why."* Background
  commands a box agent starts were previously unbounded; from this release they
  stop at 30 minutes unless the call sets a longer `timeout`, capped at 2 hours.
  Long conversions or transcriptions started in the background are the shape that
  would notice. The stop arrives as a `stopped` task notification, which the chat
  task strip already renders. Not filed; worth checking if long background work
  starts ending early once this is pinned.
- **SDK, relevant:** switching models mid-session with `setModel` no longer
  leaves the new model on the built-in output-token limit and auto-compact
  window; `toggleMcpServer(name, false)` now closes a not-yet-connected server;
  `rewind_conversation` stops a backgrounded MCP call its message started;
  `getSubagentMessages()` now includes messages a subagent read while running.
- **2.1.285, relevant:** synchronous hooks no longer hang while a background
  process the hook started keeps its output open — this repo's hooks do start
  background work; fork subagents now keep the parent's plan or `dontAsk` mode,
  which the `manual-tests` schedule uses; a rare auth failure when two sessions
  recover a crashed process's refresh lock at once is fixed — the concurrency
  family again.
- **Action:** Applied 2026-10-01 on the settled path (~52h old). The background-Bash timeout change is now live for box agents. `pnpm -C beebox test`: **12,634 pass, 2 skipped, 0 fail**. `sdk-steering-probe`:
  all four steering behaviors pass.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03285), [Claude Code 2.1.285](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21285)

### Codex 0.158.0 — APPLIED 2026-09-30 (published 2026-09-28T05:12Z)

- **Checked and clear:** *"Terminal input approval is enabled by default for
  commands running with elevated permissions."* A new approval default could put
  a prompt in front of beebox's unattended Codex chat, so checked:
  `src/services/codex-sdk-session/core.ts` runs with `approvalPolicy: "never"`
  and the box sandbox (`CODEX_BOX_SANDBOX`), so nothing waits on an approval.
- Also: MCP servers needing pre-registered OAuth client secrets
  (`codex mcp add --oauth-client-secret`), bearer tokens on direct exec-server
  WebSocket connections, approval reviews retrying when new user input arrives,
  command-completion events now carrying early output and reporting launch
  failures, and sandbox fixes on Windows, Linux and macOS. No removals.
- **Action:** Applied 2026-09-30 on the settled path (~65h old), both pins. Deploy gate on the workspace binary:
  `CODEX_HOME=$(mktemp -d) node_modules/.bin/codex plugin --help` exits 0 on
  `codex-cli 0.158.0`.
- **Sources:** [Codex rust-v0.158.0](https://github.com/openai/codex/releases/tag/rust-v0.158.0)

### 0.3.284 / Claude Code 2.1.284 — APPLIED 2026-09-30 (published 2026-09-28T17:15Z)

- **2.1.284 — Sonnet 5.5.** *"Added Claude Sonnet 5.5 (`claude-sonnet-5-5`), now
  the default Sonnet model on the Anthropic API."* beebox resolves `sonnet` to
  `claude-sonnet-5` in `beebox/src/shared/model-ids.ts`, the same staleness as
  the Opus alias a week ago. Probed on the current pin (`0.3.283`, CLI 2.1.283):
  `model: "claude-sonnet-5-5"` starts and answers, so the table can move without
  waiting for this release. Filed:
  `issues/code-quality/2026-09-28-sonnet-alias-still-pins-sonnet-5.md`.
- **SDK, relevant:** *"Fixed `query()` closing stdin before a follow-up turn
  woken by a finished background agent, which failed that turn's hooks,
  `canUseTool` and SDK MCP calls with 'Stream closed'."* beebox registers
  `PreToolUse` and `PostToolUse` callbacks (`src/core/sdk-hooks.ts`) — the Write/
  Edit validator and the `git mv` nudge — so on a turn woken by a background agent
  those would have failed. Also: `getSessionMessages()` / `forkSession()` fixes
  (beebox calls neither), and Elicitation hook `{ decision: 'block' }` now
  honored.
- **2.1.284, relevant:** Agent SDK sessions no longer crash when a user message
  contains an image with a malformed `source`, nor fail every later turn after a
  malformed document block — beebox chat sends user images, and this is the
  twelfth permanent-wedge fix this ledger has tracked. "Prompt is too long" after
  compacting now compacts once more instead of persisting. An overloaded error
  right after a thinking block is now retried. Auto-memory loading neutralizes
  invisible characters and markup-imitating tags in `MEMORY.md`.
- **Action:** Applied 2026-09-30 on the settled path (~53h old). `pnpm -C beebox test`: **12,630 pass, 2 skipped, 0 fail**. `sdk-steering-probe`:
  all four steering behaviors pass, including "priority now" — the scenario
  `0.3.286` is expected to change.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03284), [Claude Code 2.1.284](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21284)

### 0.3.283 / Claude Code 2.1.283 — APPLIED 2026-09-28 (published 2026-09-25T18:49Z); reviewed 2026-09-26 after its changelog appeared

First recorded 2026-09-25 as a bound, when neither changelog had a section for
it and there was no `v2.1.283` tag. **Re-read 2026-09-26** once both appeared;
the changelogs confirm what the type diff below showed and add the following.

- **SDK, checked and clear:** *"Changed stream-json output to include warnings
  and notices raised during a turn as `system/informational` messages; it
  previously dropped them."* A new message shape could become chat noise, so
  checked: `adaptSdkMessage`'s `system` case
  (`src/core/chat/session/messages.ts`) maps only `init` and the four task
  subtypes and returns `null` for any other subtype, so these are dropped as
  before. The `unknown` sentinel catches only unrecognized top-level types.
  Surfacing those warnings would be a deliberate choice, not an accident. Also:
  `getSessionMessages()` / `forkSession()` no longer return a rewound-away branch
  (beebox calls neither); omitting `max_thinking_tokens` in
  `set_max_thinking_tokens` now leaves the budget alone (beebox does not send it).
- **2.1.283, relevant:** SDK sessions no longer lose a deferred tool call or a
  finished tool result when a turn ends early, or a held approval prompt after a
  worker restart; the Skill tool now says a skill's plugin failed to load instead
  of calling it uninstalled (beside the new `plugin_errors` field below); stdio
  MCP servers still starting at session end are no longer left running.
  `/doctor prompt-audit` audits CLAUDE.md files, skills, agents and commands for
  prompting patterns written for older models — this repo has many of each, which
  makes it a candidate to run. Managed `sandbox` settings with one invalid value
  now fail closed instead of being ignored.

What the type diff showed at the first look:

What the published package shows: `sdk.d.ts` differs from `0.3.282` by 38 lines,
all additive or clarifying — nothing removed or renamed. Bundled CLI is 2.1.283.
- **`plugin_errors`** on the init message: plugin load-time errors, with `path`
  for an SDK `plugins` entry that did not load at all. beebox loads its own
  validator plugin through `plugins` in `src/core/agent/run.ts` (moved to `beebox/src/core/agent/invoke/run.ts`), and until now a
  failed load was silent; this is the field that would surface it.
- Managed-settings `availableModelsMatch` (`prefix` | `exact`) and `deniedModels`;
  the `availableModels` doc now says a `claude-opus-5` entry also allows
  `claude-opus-5-5`.
- `max_thinking_tokens` omitted now leaves the budget unchanged (null resets
  it), and the startup-failure reason list gains a managed-model case.
- **Action:** Applied 2026-09-28 on the settled path (~75h old). `pnpm -C beebox test`: **12,041 pass, 2 skipped, 0 fail**. `sdk-steering-probe`
  (now at `beebox/src/scripts/sdk-steering-probe.ts` after the layout move in
  `079410e97`): all four steering behaviors pass.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03283), [Claude Code 2.1.283](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21283)

### Codex 0.157.1 — APPLIED 2026-09-28 with 0.157.0, nothing to assess (published 2026-09-26T01:06Z)

The release notes say only that highlights "could not be determined: the supplied
PR index is empty, and the GitHub tag comparison returned 404" — their notes
generator failed, so the release is opaque. Nothing to assess on beebox's path.
- **Action:** Applied 2026-09-28 on the settled path, with `0.157.0`, both pins together. Deploy gate on the workspace binary:
  `CODEX_HOME=$(mktemp -d) node_modules/.bin/codex plugin --help` exits 0 on
  `codex-cli 0.157.1`.
- **Sources:** [Codex rust-v0.157.1](https://github.com/openai/codex/releases/tag/rust-v0.157.1)

### Codex 0.157.0 — APPLIED 2026-09-28 with 0.157.1 (published 2026-09-25T02:35Z)

GPT-6 Sol and Luna with Bedrock support and migration prompts for older models
(beebox already resolves `sol`/`luna` to `gpt-6-*`); fullscreen transcripts and
automatic background-server startup on by default for eligible *interactive*
sessions; network restrictions now enforced across redirects and ongoing HTTP
and WebSocket traffic; retries and a five-minute timeout for transient file
uploads; configured proxy routing fixed for realtime connections and web search.
No removals, so beebox's plugin path is not at risk; the deploy gate confirms at
bump time.
- **Action:** Settled path; takeable 2026-09-27 with the deploy gate.
- **Sources:** [Codex rust-v0.157.0](https://github.com/openai/codex/releases/tag/rust-v0.157.0)

### 0.3.282 / Claude Code 2.1.282 — APPLIED 2026-09-26 (published 2026-09-24T15:53Z)

- **SDK:** a smaller `@anthropic-ai/claude-agent-sdk/core` entry point for apps
  that bundle the SDK; `prewarm()` / `SpareProcess.claim()` (alpha) to start a
  Claude Code process before its session is known — relevant to chat-run start
  latency if it ever matters; host-supplied managed settings gain marketplace
  allow/block lists. Nothing beebox depends on changes.
- **2.1.282, relevant:** more resumed-session fixes where earlier messages were
  re-sent in a changed form and reasoning was dropped; sessions failing every
  turn on "Invalid `data` in `redacted_thinking` block" now drop thinking blocks
  and retry once — the eleventh permanent-wedge fix this ledger has tracked;
  every request failing with a 400 when history holds web-search results the API
  cannot decrypt (for example from a turn answered through a third-party
  gateway); requests failing for up to a minute with an "another Claude Code
  process is refreshing it" login error after that process died mid-refresh — the
  concurrency family; and Bash hiding a full disk quota behind "Exit code 1".
  Bash permission rules with a mid-pattern `:*` in settings files now match;
  this repo's schedules pass rules on the command line, where they already did.
- **Action:** Applied 2026-09-26 on the settled path (~53h old). `pnpm -C beebox test`: **11,519 pass, 0 fail**. `sdk-steering-probe`: all four
  steering behaviors pass.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03282), [Claude Code 2.1.282](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21282)

### Codex 0.156.0 / 0.156.1 — APPLIED 2026-09-25 (published 2026-09-22T19:55Z and 2026-09-23T02:45Z)

- **`0.156.1`** adds GPT-6 Sol and GPT-6 Luna to the model picker and makes the
  rate-limit switch prompt recommend GPT-6 Luna. beebox names its Codex models
  itself: `luna` and `sol` now resolve to their GPT-6 IDs in
  `beebox/src/shared/model-ids.ts`, while `terra` intentionally remains on
  `gpt-5.6-terra` because GPT-6 has no Terra model. Tracked with the Opus 5.5
  update in `issues/closed/code-quality/2026-09-22-opus-alias-still-pins-opus-5.md`.
- **`0.156.0`, relevant:** worktree support is now **enabled by default** in the
  agent command center, and worktree sessions can be created from it. Codex
  worker sessions here get their worktrees from `bin/workstreams create` and run
  `codex exec` inside one, so this should not collide, but it is the second
  harness (after Claude Code's `--worktree`) with its own worktree model beside
  this repo's. Streamed answers and plans are now preserved when a turn fails, is
  interrupted, or receives a subagent completion event — a correctness fix for
  beebox's Codex chats. Sandbox isolation gaps closed on Windows, Linux and macOS.
  No removals, so beebox's plugin path (`codex plugin … --json`) is not at risk;
  the deploy gate confirms at bump time.
- **Action:** Applied 2026-09-25 on the settled path, both versions and both
  pins together (`0.156.0` had first been bumped and gate-checked on 2026-09-24,
  then restored when that run could not commit). Deploy gate on the workspace
  binary: `CODEX_HOME=$(mktemp -d) node_modules/.bin/codex plugin --help` exits 0
  on `codex-cli 0.156.1`.
- **Sources:** [rust-v0.156.0](https://github.com/openai/codex/releases/tag/rust-v0.156.0), [rust-v0.156.1](https://github.com/openai/codex/releases/tag/rust-v0.156.1)

### 0.3.281 / Claude Code 2.1.281 — APPLIED 2026-09-25 (published 2026-09-23T17:02Z)

- **SDK, checked and clear:** the `Settings` type's `attribution` field becomes
  `boolean | {...}`, so code reading `attribution.commit` needs a narrow. Nothing
  in `beebox/src` or `bin/` reads that field. Also relevant: permission and
  dialog callbacks are no longer invoked for requests arriving after `close()`,
  and control requests issued after a query closed no longer hang or leak —
  beebox closes runs on stop and park. `sdk.mjs` shrinks from 1.47 MB to 0.97 MB.
  `conversation_reset` gains `trigger`, `user_message_uuid` and `timestamp`,
  which makes it easier to adopt for
  `issues/features/2026-07-11-adapt-conversation-reset-sdk-message.md`.
- **2.1.281, relevant:**
  - *"Fixed `--setting-sources` (and SDK `settingSources`) not being forwarded to
    spawned sessions."* The schedule runner passes `--setting-sources user`, so
    teammates and background sessions a scheduled run spawned were starting
    without that restriction.
  - *"Fixed a recursive `rm` whose target is only command-substitution output,
    such as `rm -rf "$(pwd)"`, running unprompted in auto and
    `--dangerously-skip-permissions` mode; it now asks."* Worker sessions run
    `--dangerously-skip-permissions` and box agents `bypassPermissions`, so such a
    command now stops for a prompt; in an SDK session with no `canUseTool`, or a
    `dontAsk` schedule, that means it is refused. The safer outcome; the escape
    hatch is `CLAUDE_CODE_DISABLE_SUBSTITUTION_RM_PROMPT=1`.
  - Non-interactive and SDK sessions no longer fail on the next turn after their
    starting directory is deleted mid-session — this repo's worktree teardown
    moves directories out from under live sessions.
  - Two more permanent-wedge fixes, the ninth and tenth this ledger has tracked:
    stream-json/SDK sessions failing every turn when an earlier assistant message
    had plain-string content, and "tool_use.name: String should have at most 200
    characters".
  - Several proxy stream-handling fixes (a cleanly closed stream shown as
    complete, "Content block not found" on a dropped event, duplicated events
    running tool calls twice) — relevant to beebox's `BBX_LOG_PROMPTS=1` proxy
    path.
  - *"Fixed CLAUDE.md and rules files from an `--add-dir` directory inside the
    working directory being sent to the model twice."* beebox's shape is the
    reverse: a landmark-bound chat runs with the cwd in a subdirectory and
    `additionalDirectories: [boxRoot]` (`chat/session/start.ts:158`), so the added
    directory is the cwd's *parent*. Whether that shape duplicates is unverified.
- **Action:** Applied 2026-09-25 on the settled path (~52h old). `pnpm -C beebox test`: **11,453 pass, 0 fail** (a 21-minute run).
  `sdk-steering-probe`: all four steering behaviors pass.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03281), [Claude Code 2.1.281](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21281)

### 0.3.280 / Claude Code 2.1.280 — APPLIED 2026-09-24 (published 2026-09-22T15:51Z)

- **SDK — adopt when it lands:** a `verbatimPrompts` option, *"prompts are
  delivered as written — no `@path` expansion, no slash-command dispatch and, on
  current CLIs, no ambient attachments."* beebox builds prompts from text it does
  not author — chat messages, including other people's in thread-mode chats — and
  never intends that text to be read as CLI syntax. Checked against the current
  pin before writing this: the expansion does apply to beebox's prompt shapes.
  Security-relevant; the details are tracked outside this public file. The
  recommendation is to set `verbatimPrompts: true` on every SDK `query()` beebox
  makes once `0.3.280` is in the pin. **Done, and verified 2026-09-29:** agent runs
  (`core/agent/invoke/run.ts`) and scan vision set `verbatimPrompts: true`, and
  chat turns carrying text the boxholder did not type go out with the SDK's
  per-message `client_composed: true` (`services/claude-chat/core.ts`), landed in
  `aedbbdbb4` and `2952eb805`. Re-probed on the pinned `0.3.283`: the same
  chat-shaped prompt is expanded without the flag and not expanded with it. Slash-command dispatch is already
  unreachable from chat, because every chat prompt starts with a wrapper tag
  (`<typed>`, `<speech>` or `<chat-message …>`), never a leading `/`.
- **SDK, other:** `fireReason` on task-notification origins,
  `readMcpResource()` and MCP Apps `_meta` (beebox has no MCP servers),
  `askSideQuestion()` now seeing the running turn, and `rate_limit_event` emitted
  when an unattended retry starts a usage-limit wait.
- **2.1.280 — Opus 5.5.** *"Added Claude Opus 5.5 (`claude-opus-5-5`), now the
  default Opus model."* beebox's `opus` alias now resolves to
  `claude-opus-5-5` (`beebox/src/shared/model-ids.ts`), and retired Opus IDs
  normalize forward. Tracked in:
  `issues/closed/code-quality/2026-09-22-opus-alias-still-pins-opus-5.md` — **resolved 2026-09-23/24**: `opus` now resolves to `claude-opus-5-5`, and `sol`/`luna` to `gpt-6-*`. 2.1.280 also
  moves Pro and Team Standard plans' default from Sonnet to Opus, which reaches
  beebox only on paths that leave the model unset.
- **2.1.280, runtime-relevant:** writes through a symlinked path are now judged
  by where they land, not their in-tree spelling — the Edit/Write counterpart of
  2.1.268's symlink deny-rule fix, and relevant to `manual-tests`' and
  `tour-check`'s Edit/Write denies. Resuming a session with unfinished background
  agents, shells or workflows no longer starts a model turn on its own before
  anyone types — on a chat surface that would look like the agent speaking
  unprompted. Messages sent to a background subagent are no longer lost in SDK
  sessions while it finishes its turn; a finished subagent's report survives a
  compaction; background shell tasks no longer report benign non-zero exits
  (`grep` with no matches) as failures. Conversations failing every turn on "role
  'system' must precede an 'assistant' message" is the eighth permanent-wedge fix
  this ledger has tracked. And the advisor-tag 400 behind a proxy (2.1.275's
  regression) now retries without the tag, which covers beebox's
  `BBX_LOG_PROMPTS=1` proxy path even outside the `0.3.276` repair.
- **Action:** Applied 2026-09-24 on the settled path (~51h old), out of band
  from a main session. The model-bump workstream had already moved
  `MODEL_ID.opus` to `claude-opus-5-5`. The `0.3.278` pin bundles Claude Code
  2.1.278, which refuses that model, so chat turns on Opus failed with *"Claude
  Code 2.1.278 does not support this model; version 2.1.280 or newer is
  required"*. A real `query()` on `claude-opus-5-5` through `0.3.280` reports
  `claude_code_version: 2.1.280` and succeeds. Steering probe passes. Typecheck
  clean.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03280), [Claude Code 2.1.280](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21280)

### 0.3.279 / Claude Code 2.1.279 — never published

The SDK changelog carries a `0.3.279` parity section; npm has no such version
and Claude Code has no `2.1.279` section. The sixth such gap.

### Codex 0.155.1 — APPLIED 2026-09-22 with 0.155.0 (published 2026-09-18T20:09Z)

A single fix: *"New local TUI sessions now leave reasoning summaries disabled by
default, fixing request rejection by providers that do not support them."* It
repairs `0.155.0`'s new live-reasoning-summary display, but only for **TUI**
sessions. beebox runs Codex through `@openai/codex-sdk`
(`src/services/codex-sdk-session/core.ts`), not the TUI, so `0.155.0` carries no
regression on beebox's path and the two need not be taken as a pair here.
- **Action:** Applied 2026-09-22 on the settled path (~95h old), both pins
  together, with `0.155.0`. Deploy gate on the workspace binary:
  `CODEX_HOME=$(mktemp -d) node_modules/.bin/codex plugin --help` exits 0 on
  `codex-cli 0.155.1`, listing the `add` / `list` / `marketplace` / `remove`
  subcommands `ensure-codex-plugin.ts` drives.
- **Sources:** [Codex rust-v0.155.1](https://github.com/openai/codex/releases/tag/rust-v0.155.1)

### 0.3.278 / Claude Code 2.1.278 — APPLIED 2026-09-22, nothing relevant (published 2026-09-19T01:49Z)

- **Upstream:** SDK parity-only. 2.1.278 changes auto mode to default to the
  server-side classifier for Claude API and Enterprise users and on Bedrock,
  Vertex, Foundry and gateways, and adds an `Auto mode server` row to `/status`.
- **Beebox applicability:** None. Box agents run `bypassPermissions`, worker
  sessions `--dangerously-skip-permissions`, and the schedules run
  `bypassPermissions` or `dontAsk`; nothing here runs in auto mode.
- **Action:** Applied 2026-09-22 on the settled path (~90h old), taking `0.3.275`–`0.3.277` with it. `pnpm -C beebox test`: **11,142 pass, 2 fail**, both in
  `test/frontend/lib/ui-scan/annotations.doctest.md`, which the `full-suite`
  schedule independently reports as already red at baseline on `main`
  (`6cff502f`, without this bump). `sdk-steering-probe`: all four steering
  behaviors pass.
- **Sources:** [Claude Code 2.1.278](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21278)

### Codex 0.155.0 — APPLIED 2026-09-22 with 0.155.1 (published 2026-09-17T23:19Z)

`@openai/codex-sdk` `0.155.0` published in lockstep. No removals or renamed
entry points this time, so nothing on beebox's plugin path
(`codex plugin … --json`) or its SDK session is at risk; the deploy gate will
confirm at bump time. Worth knowing: accepted prompts are now saved even when
compaction fails before a turn starts (a correctness fix for Codex chats that
compact), switching accounts now invalidates the previous identity's cached
model catalogs and remote-control state, and WSL sandbox escapes were closed —
Windows-only. New surface: experimental `/voice`, live reasoning summaries,
Touch ID for MCP requests, configurable daemon update schedules.
- **Action:** Settled path; takeable 2026-09-20 with the deploy gate.
- **Sources:** [Codex rust-v0.155.0](https://github.com/openai/codex/releases/tag/rust-v0.155.0)

### 0.3.277 / Claude Code 2.1.277 — APPLIED 2026-09-22 (published 2026-09-18T16:22Z)

- **SDK, checked and clear:** a resumed or forked session's `total_cost_usd`,
  `modelUsage` and `get_usage` totals now continue from the earlier turns
  instead of restarting at zero (`maxBudgetUsd` semantics unchanged). beebox
  forwards `total_cost_usd` in the chat result (`messages.ts`), but nothing in
  the frontend or webapp reads it, so there is no per-result sum to start
  double-counting. Also additive: `pasted_content` on `SDKUserMessage`,
  `builtin` on `SlashCommand`, `userSettings` as an `updateSettings()` source.
- **2.1.277, relevant:**
  - *"Fixed `claude -p` and Agent SDK sessions that could hang with no result
    after an internal error; they now report the error and exit with code 1."*
    A hung SDK run with no result is a stuck box agent or chat turn.
  - *"Fixed conversations failing every request with 'text content blocks must
    be non-empty' when an earlier assistant turn held an empty text block beside
    other content, including after `--resume`."* The seventh permanent-wedge fix
    this ledger has tracked, and the second with this exact message (2.1.251 was
    the thinking-only variant).
  - *"Fixed messages typed while Claude is still working sometimes being ignored
    by the model."* The steering behavior the probe gates on; worth watching
    when this reaches the pin.
  - The first turn of SDK and headless sessions no longer waits on the
    per-directory CLAUDE.md lookup.
  - Subagent results now reach the main agent under a header marking them as
    subagent output, so a subagent's text cannot pass as the session's own
    instructions.
- **2.1.277, checked and clear:**
  - **The TaskOutput tool is removed**; Claude reads a background task's output
    file with Read instead. beebox's only related code, `isTaskOutputPathForBox`
    (`transcript-paths.ts`, used by an API route in `webapp/routes/api.ts`),
    checks task-output *file paths* and does not depend on the tool.
  - **AGENTS.md is now read when a project has no CLAUDE.md.** In boxes,
    `AGENTS.md` is always a symlink to the authored sibling `CLAUDE.md`
    (`agent-instruction-files.ts`, `agent-context-mirrors.ts`), so the fallback
    never triggers, and would read the same content if it did.
- **Action:** Settled path; takeable 2026-09-20.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03277), [Claude Code 2.1.277](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21277)

### 0.3.276 / Claude Code 2.1.276 — APPLIED 2026-09-22 with 0.3.275 (published 2026-09-18T01:40Z)

- **Upstream:** a single fix — *"Fixed every request failing with
  `400 … Input tag 'advisor_20260301'` when `ANTHROPIC_BASE_URL` points at a
  proxy or gateway (2.1.275 regression)."*
- **Beebox applicability:** it repairs `0.3.275`, and beebox has the shape it
  broke: with `BBX_LOG_PROMPTS=1`, `src/core/agent/run.ts` (moved to `beebox/src/core/agent/invoke/run.ts`) points
  `ANTHROPIC_BASE_URL` at the local prompt-logger proxy. Pinning `0.3.275`
  alone would fail every request on that path. The third hotfix pair in two
  weeks, published 5h17m after the release it repairs.
- **Action:** Settled path, **paired with `0.3.275`**; both takeable 2026-09-20.
- **Sources:** [Claude Code 2.1.276](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21276)

### 0.3.275 / Claude Code 2.1.275 — APPLIED 2026-09-22 with 0.3.276 (published 2026-09-17T20:23Z; never pinned on its own)

- **SDK:** fixes to `getSessionMessages()` and `forkSession()` (beebox calls
  neither), and a deferred tool's result being emitted with internal keys such
  as `toolUseResult` instead of `tool_use_result` when the tool re-runs at the
  start of a resumed turn.
- **2.1.275, relevant:** `--resume`, resumed background agents and the transcript
  view no longer fail on a session whose saved history holds a malformed
  task-reminder or @-file attachment entry, or a malformed message or content
  block — the resume-robustness family again. `--forward-subagent-text` and SDK
  output no longer drop the messages of subagents spawned by a `context: fork`
  skill. Sandboxed Bash on Linux no longer reports exit 0 for failed commands
  under zsh. Grep, Glob and @-file suggestions no longer hang or run out of
  memory over the 20MB output cap.
- **Harness:** skills and plugins enabled on the claude.ai account now sync to
  terminal sessions signed in with it (opt out with `syncClaudeAiSkills: false` /
  `syncClaudeAiPlugins: false`), and a send-now key interrupts the current turn
  to deliver queued messages.
- **Action:** Settled path, **only together with `0.3.276`** — see above.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03275), [Claude Code 2.1.275](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21275)

### 0.3.274 / Claude Code 2.1.274 — APPLIED 2026-09-19 (published 2026-09-16T22:38Z)

- **Probed, not reproduced — a watch item:** *"Changed queued background-task
  completions to share one model call: each still gets its own `result`, all but
  the last empty with `num_turns: 0`."* beebox treats **every** `result` as a
  turn end: `ChatSession` (`src/core/chat/session/index.ts:257` (moved to `beebox/src/core/chat/session/run/core.ts`)) records a turn
  marker, flips to ready, emits `done` and calls `drainQueue()`, sending any
  queued user message; `ChatThreadSession` (`thread.ts:276`) emits `turn-text`
  and `done` and calls `resolveTurn()`. Neither checks `num_turns`, so an empty
  result arriving before the real one would end the turn early — a queued
  message sent mid-sequence, a thread turn resolved before its reply. Probed
  before filing: a streaming session told to start two background Bash tasks
  (`sleep 5 && echo ONE` / `TWO`) and stay open, with every message logged. On
  `0.3.274` and on the `0.3.272` pin alike, the completions arrived ~0.4s apart
  — the second while the model was busy with the first — and each still got its
  own model call: three results, all `num_turns` ≥ 1, none empty. The batched
  shape needs a trigger this probe does not reach, so nothing is filed. If it
  ever appears, the guard is to skip `num_turns === 0` results as turn
  boundaries in those two handlers.
- **SDK, also relevant:** `startup_failure_reason` on the error result a
  stream-json run writes before exiting on a known startup failure — context
  beebox's run-start failure handling could surface. The first turn no longer
  waits up to 2s for MCP servers from settings files or plugins whose tools tool
  search defers; box agents load user settings, so their first turn can start
  sooner, and `CLAUDE_CODE_MCP_STARTUP_WAIT_MS` bounds the wait. `mcpServer` /
  `mcp_server` / `source` additions for MCP trust do not apply — beebox hosts and
  configures no MCP servers. The `getSessionMessages()` fix does not apply —
  beebox never calls it.
- **2.1.274, relevant:**
  - *"Fixed sessions getting stuck endlessly retrying 'unexpected tool_use_id'
    400 errors: corrupted transcripts now self-heal where possible."* The sixth
    permanent-wedge fix this ledger has tracked; beebox resumes transcripts
    constantly.
  - *"Fixed a plugin or marketplace directory with no git repository of its own
    taking its version from an enclosing git repository."* beebox's local plugin
    (`beebox/plugins/beebox-claude`) sits inside the monorepo with no repository
    of its own — the exact shape — so its version had been following the
    monorepo's commits.
  - *"Fixed hook-driven sessions … ending with 'Prompt is too long' instead of
    compacting when the context overflowed again after a reactive compaction."*
  - A visible warning when memory usage is critical.
- **Action:** Applied 2026-09-19 on the settled path (~68h old). The
  background-completion batching above is now in the pin; the probe that did not
  reproduce it was run against this same version, so it was not re-run.
  `pnpm -C beebox test`: **10,926 pass, 0 fail** (a ~10-minute run, slower than
  usual). `sdk-steering-probe`: all four steering behaviors pass — on a run that
  overlapped the tail of the suite, so under load.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03274), [Claude Code 2.1.274](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21274)

### 0.3.273 / Claude Code 2.1.273 — APPLIED 2026-09-18 (published 2026-09-15T18:09Z)

- **Amends the `0.3.268` entry — a second deny-rule revert.** *"Reverted a
  2.1.268 change that checked Read and Edit deny rules on Bash lines the
  permission checker can't analyze (`eval`, `env -C`); commands like
  `time -p make build` prompt again instead of being denied."* The `0.3.268`
  entry counted that coverage toward `manual-tests`' `Read(private-issues/**)`.
  It is gone again, one release after 2.1.260 reverted the Bash-argument
  coverage for the same reason: the check denied ordinary commands. The pattern
  is now clear — deny-rule coverage of arbitrary Bash is being tried and pulled
  back — and the exposure is the same as before: `manual-tests` allowlists Bash
  to two `bin/schedules` commands, so the deny rule is the second layer, and
  2.1.251's Grep/Glob symlink fix, the one that mattered here, stands.
- **SDK, checked and clear:** a `Stop`, `SubagentStop` or `SessionStart` hook
  callback that exceeds its timeout now counts as no decision instead of a hook
  failure that discards the other hooks' decisions, and the host gets a one-line
  transcript notice. beebox registers only `PostToolUse` (the Write/Edit
  validator) and `PreToolUse` (the `git mv` nudge) callbacks, in
  `src/core/sdk-hooks.ts`, so neither change applies.
- **SDK, relevant to the task strip:** `task_notification` gains
  `reason: "worker_restart"` when a background task was stopped by a worker
  process restart. beebox restarts box children on deploy and dev reload, so this
  labels a stop beebox causes; another input for
  `issues/bugs/2026-08-26-chat-task-strip-edge-pairing-and-ambient.md`.
- **2.1.273, runtime-relevant:**
  - *"Fixed SDK and `--output-format stream-json` output dropping a subagent's
    remaining messages and final report after it is moved to the background
    mid-run."* Chat surfaces subagent activity from exactly that stream.
  - *"Fixed sub-agents and background agents being reported as failed, with
    their result never delivered, when the final streamed reply omitted token
    usage or carried no model id."* Worth remembering beside beebox's
    `BBX_LOG_PROMPTS=1` path, which routes agent traffic through a local proxy.
  - *"Fixed Read on macOS refusing a dragged-in screenshot, or any file the
    system reports under a second path, with 'symlink resolution changed after
    permission was checked'."* A false positive from 2.1.251's symlink TOCTOU fix.
    On macOS, `/tmp` and `/var` are `/private/…` under a second name, so local
    box agents could hit it; the Linux prod host could not.
  - *"Fixed a long-running session recreating a stub `.git/info/exclude` after
    the repository's `.git` directory was removed or moved away."* Worktree
    teardown here moves a worktree into trash (`wt_remove_now_locked`), which is
    that shape if a session is still alive in it.
- **2.1.273, checked and clear:** *"Fixed saved scheduled tasks running in the
  wrong session after `.claude/scheduled_tasks.json` was copied into another
  folder, such as a new worktree."* That file does not exist in this worktree,
  is excluded via `.git/info/exclude` (`**/.claude/scheduled_tasks.json`) so git
  never carries it, and `bin/lib/worktree-create.sh` copies no `.claude/` state.
- **Action:** Applied 2026-09-18 on the settled path (~72h old).
  `pnpm -C beebox test`: **10,651 pass, 0 fail**. `sdk-steering-probe`: all four
  steering behaviors pass.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03273), [Claude Code 2.1.273](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21273)

### 0.3.272 / Claude Code 2.1.272 — APPLIED 2026-09-17 with 0.3.271, nothing to assess (published 2026-09-14T23:34Z)

- **Upstream:** SDK parity-only; 2.1.272 says only "Bug fixes and reliability
  improvements". Checked the tagged `v2.1.272` changelog as well as `main` — the
  lesson from 2.1.247 — and it carries the same single line.
- **Beebox applicability:** Nothing assessable. Worth noting for the next turn
  that it landed **3h47m after `2.1.271`**, the interval that has twice meant a
  hotfix for the release below it (`0.3.265`/`0.3.266`,
  `0.3.269`/`0.3.270`). Take it together with `0.3.271` rather than splitting
  them.
- **Action:** Applied 2026-09-17 on the settled path (~66h old) together with
  `0.3.271`, as the pairing asked. `pnpm -C beebox test`: **10,571 pass, 0
  fail**. `sdk-steering-probe`: all four steering behaviors pass.
- **Sources:** [Claude Code 2.1.272](https://github.com/anthropics/claude-code/blob/v2.1.272/CHANGELOG.md#21272)

### 0.3.271 / Claude Code 2.1.271 — APPLIED 2026-09-17 with 0.3.272 (published 2026-09-14T19:47Z)

- **SDK:** `omitClaudeMd` on `AgentDefinition` in the `agents` option, letting a
  subagent run without user, project and local CLAUDE.md files (managed policy
  files still load); two Windows/`sessionStore` fixes that do not apply here;
  and **`persistent` removed from the `MonitorInput` tool type** — checked, and
  beebox references neither `MonitorInput` nor the `Monitor` tool anywhere, so
  the removal is a no-op.
- **2.1.271, the parts that touch this repo:**
  - **Four more Bash permission-check fixes**, all in the family this ledger has
    tracked since 2.1.251: a file read by `fmt`/`column` after an unrecognized
    option, files a wildcard expands to inside a pattern or option value
    (`grep -v dir/* file`), shell variable declaration flags misrepresenting the
    command, and `cd`+`git` chains or subshells skipping the prompt under
    `blockReadsOutsideWorkingDirectories`. The first three bear on
    `manual-tests`' `Read(private-issues/**)`; the fourth needs a setting this
    repo does not use.
  - *"Fixed Claude starting a second copy of a background command (such as a
    watch task or dev server) that was still running after the conversation was
    compacted."* A duplicated dev server is a real hazard here — one router
    serves every worktree, and starting a second one from a session is
    explicitly out of bounds.
  - *"Fixed settings file changes made outside the session going unnoticed on
    macOS machines whose system file-event service is saturated; the watcher now
    falls back to polling."* This machine runs many concurrent sessions, which is
    how that service gets saturated.
  - *"Fixed `/resume` and `/teleport` keeping the previous conversation's
    file-read tracking, so Claude could edit files the resumed conversation had
    never read."* Resumes are constant here.
  - *"Fixed a stale `.git/config.lock` breaking `git checkout -b`, `git push -u`
    and `git config` for the rest of a session after a sandboxed command failed
    to start (Linux)."* The prod host is Linux and box agents run git, though the
    trigger is a sandboxed command, which beebox does not use.
  - `omitClaudeMd` also lands in agent frontmatter and `--agents` JSON — worth
    knowing for `.claude/agents/`, where a subagent that does not need the
    repo's CLAUDE.md currently loads it anyway.
- **Action:** Settled path; takeable 2026-09-16, paired with `0.3.272`.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03271), [Claude Code 2.1.271](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21271)

### 0.3.270 / Claude Code 2.1.270 — APPLIED 2026-09-15 with 0.3.269 (published 2026-09-12T18:53Z)

- **Upstream:** the SDK entry is parity-only, and 2.1.270 is one line: *"Fixed
  read-only git commands in Bash unexpectedly asking for permission after a
  session had been running for a while (regression in 2.1.269)."*
- **Beebox applicability:** it repairs the release immediately below it, which
  is the whole point of recording it now. Box agents run
  `permissionMode: "bypassPermissions"` and never prompt, so the regression
  itself barely touches them; where it bites is a session that does enforce —
  the boxholder's interactive sessions, and the `dontAsk` `manual-tests`
  schedule, where an unexpected prompt becomes a refusal. The installed CLI is
  already 2.1.270, so the boxholder's side is fixed.
- **Action:** Applied 2026-09-15 on the settled path (~71h old), together with
  `0.3.269`, so the regression never sat in the pin alone — the pairing this
  entry called for held. `pnpm -C beebox test`: **10,548 pass, 0 fail**. `sdk-steering-probe`: all four
  steering behaviors pass.
- **Sources:** [Claude Code 2.1.270](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21270)

### 0.3.269 / Claude Code 2.1.269 — APPLIED 2026-09-15 with 0.3.270 (published 2026-09-11T18:15Z; never pinned on its own)

- **SDK:** `permission_denials` in the result no longer omits Read, Edit and
  Write calls blocked by a **path-scoped deny rule** — which is what
  `manual-tests` uses (`Read(private-issues/**)`), so that schedule's own result
  record had been under-reporting exactly the denials it exists to enforce.
  `task_started` / `task_notification` now carry `tool_use_id` when the CLI
  resumes a background subagent on its own, which is correlation data the chat
  task strip consumes (`messages.ts` reads `tool_use_id` when present) and
  another small argument for the level-signal rework in
  `issues/bugs/2026-08-26-chat-task-strip-edge-pairing-and-ambient.md`. Also:
  `user_message_uuid` / `user_message_uuids` / `resume_reason` are now stamped
  on a turn's first complete assistant message as well as its first stream
  event; and plan mode routes writes through `canUseTool` even when
  `allowDangerouslySkipPermissions` is set — beebox uses `bypassPermissions`
  directly and never plan mode, so that one does not apply.
- **The 2.1.269 item to know about:** *"Fixed sessions getting permanently stuck
  on 'Prompt is too long' when auto-compaction had no complete earlier exchange
  to summarize (mostly **Agent SDK sessions with very large prompts**)."* That
  names beebox's shape — box agents carry a large box context — and "permanently
  stuck" means the session never recovers. Fifth entry in the
  output-volume/wedge family this ledger has tracked since 2.1.247.
- **Also relevant:** the git status Claude is told after a compaction is now the
  current status rather than the session-start one (box agents commit, and the
  commit nudge reasons about tree state); resumed headless sessions no longer
  lose a turn's replies when the model is switched or a request is retried
  mid-turn; terminal escape codes and oversized text from a background task's
  on-disk record no longer reach task notifications on resume; and remote and
  headless sessions no longer report "waiting for your input" while background
  agents are still running.
- **Checked and clear:** the fix for a deny/ask rule starting with `!` leaking
  beyond its settings source — no `!` rules here; the attribution-reminder fix —
  this repo's attribution comes from the harness, not a CLAUDE.md rule.
- **Action:** Settled path; takeable 2026-09-13.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03269), [Claude Code 2.1.269](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21269)

### 0.3.268 / Claude Code 2.1.268 — APPLIED 2026-09-13 (published 2026-09-10T18:43Z)

- **The change that reaches beebox's defaults:** *"Changed the task-tracking
  tools (TaskCreate/Get/Update/List, TodoWrite) to be default tools only on
  Claude 3.x, Opus 4.0–4.7, Sonnet 4.0–4.6 and Haiku 4.5; elsewhere list them in
  `tools`/`allowedTools`."* beebox's `opus`, `sonnet` and `fable` resolve to
  `claude-opus-5`, `claude-sonnet-5` and `claude-fable-5-1`
  (`src/shared/model-ids.ts`), all outside that list, and neither `run.ts` nor
  `claude-chat.ts` passes `tools` or `allowedTools` — so on `0.3.268` Claude box
  agents and chats on the default models lose TodoWrite unless beebox opts it
  back in. beebox only renders and reports it ("Updated task list" in chat
  activity, `known-tools.ts`, the session report, and Codex plan items mapped onto
  a synthetic TodoWrite). Filed as a decision:
  `issues/decisions/2026-09-11-todowrite-leaves-default-tools-on-current-models.md`.
  **Corrected 2026-09-13, before taking the release.** Read the `system/init`
  tool list instead of inferring from the changelog: on `0.3.267` *and*
  `0.3.268`, for `claude-sonnet-5`, `claude-opus-5` and the default, the list is
  identical (69 tools) and already contains no `TodoWrite`, `TaskCreate`,
  `TaskUpdate`, `TaskList` or `TaskGet` — only `Task`, `TaskOutput` and
  `TaskStop`, which are the subagent tools, a different family. The
  task-tracking tools were therefore gone for beebox's models **before** this
  release, and taking it changed nothing. beebox's "Updated task list" rendering
  kept working because `codex-tool-activity.ts` synthesizes `TodoWrite` from
  Codex plan items. The decision issue is corrected and lowered to `backlog`:
  the live question is whether to opt these tools back in via `allowedTools`,
  and no release forces it.
- **Also relevant in 0.3.268:** `resume_reason` on the automatic re-run of a
  turn a host restart interrupted — beebox restarts box children, so this labels
  a situation it produces; `user_message_uuid` on that re-run now names the
  turn's last user prompt. Additive for beebox: `result_index`, `local_command`,
  `hold_on_cache_impact` on `reloadPlugins`, `kind` in context-usage rows,
  `defaultToNo`/`suppressAlwaysAllowRule` hints to `canUseTool` (beebox has no
  `canUseTool`), `setModel()` confirming unknown ids with the API, and
  `pending_permission_requests` always present on `initialize`.
- **Harness, live now** (the installed CLI is already 2.1.268):
  - *"Fixed deny and ask permission rules on symlinked directories … not
    applying when a path was given by its real location, and Bash commands
    ignoring deny rules written on a symlinked path spelling."* That is
    `manual-tests`' `Read(private-issues/**)` exactly — written on the symlinked
    spelling of a symlink-mounted repo. With 2.1.251's Grep/Glob fix, the rule
    now holds on every tool route this ledger has tracked, apart from the
    Bash-argument coverage that 2.1.260 reverted. A sibling fix covers a deny
    rule skipped when an `env -C` or `eval` shared the line. **Reverted in 2.1.273** (see its entry): that coverage was pulled for denying ordinary commands, so it no longer counts toward this guard.
  - WebFetch now fails after 300 seconds instead of hanging on a server that
    never finishes — box agents use WebFetch, and a hung fetch is a hung turn.
  - A busy loop pinning a CPU core in long-running idle sessions, and a running
    session silently switching to the org default model when another process
    refreshed a stale model-access entry — the concurrency family again.
  - `--continue`/`--resume` no longer waits for SessionStart hooks before showing
    the conversation.
- **Checked and clear:** `CLAUDE_CODE_SESSIONEND_HOOKS_TIMEOUT_MS` was not
  extending SessionEnd hooks that lack a per-hook `timeout`; this repo's
  SessionEnd hook sets `"timeout": 300`. PermissionRequest hooks not firing in
  `--print` mode — no such hook here. `excludeDynamicSections` prompt-cache fix —
  beebox does not use it. The fix for third-party `ANTHROPIC_BASE_URL` endpoints
  failing every turn since 2.1.265 (an Artifact-tool schema regex they reject)
  touches beebox's `BBX_LOG_PROMPTS=1` path only if the local prompt-logger
  proxy rejects that schema; it forwards to Anthropic, so it should not —
  unverified, and debug-only.
- **Action:** Applied 2026-09-13 on the settled path (~68h old), once the
  TodoWrite condition was disproven. `pnpm -C beebox test`: **10,293 pass, 0 fail** — which also clears the four
  baseline reds (`validate-box-checks`, `landmark-schema`, `loader-registry`,
  `trpc-presentation`) that the previous turn inherited from `main`; they were
  fixed there, not here. `sdk-steering-probe`: all four steering behaviors
  pass.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03268), [Claude Code 2.1.268](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21268)

### Codex 0.154.0 — APPLIED 2026-09-12 (published 2026-09-09T22:40Z)

The first minor-version Codex release since the pin; `@openai/codex-sdk`
published `0.154.0` in lockstep.

- **The one removal, checked clear:** *"The deprecated `codex mcp-server` entry
  point is no longer available."* Nothing in `bin/`, `beebox/src`,
  `beebox/plugins`, `beebox/deploy`, `schedules/` or `.claude/` invokes it.
- **Beebox's plugin install path survives:** `ensure-codex-plugin.ts` drives
  `codex plugin list / marketplace list / add / remove --json`; 0.154.0 changes
  when an existing session *picks up* plugin tools, skills and hooks after an
  out-of-process upgrade (now it does), not the subcommands. The deploy gate's
  `codex plugin --help` will confirm at bump time.
- **Consistent with the default-model decision:** *"fresh sessions and forks
  respect server model defaults unless explicitly overridden"* — beebox leaves
  the model unset on an unconfigured box and inherits, as decided on 2026-09-05.
  The model behind `codex-default` in the usage rows can now move with the
  server as well as with the pin, which strengthens
  `issues/code-quality/2026-09-05-codex-usage-records-sentinel-not-model.md`.
- **Security, relevant to a box cwd:** startup no longer runs workspace-controlled
  helpers before trust is established. beebox runs Codex with the box as the
  working directory, and box content is partly not authored by the boxholder.
- Also: experimental `--worktree` / `/worktree` (Codex worker sessions here get
  their worktrees from `bin/workstreams create`, not Codex), inline answers to
  questions mid-work, and Windows background-server sharing.
- **Action:** Applied 2026-09-12 on the settled path (~64h old), both pins
  together. Deploy gate on the workspace binary (never a bare `codex` from
  `PATH`): `CODEX_HOME=$(mktemp -d) node_modules/.bin/codex plugin --help` exits
  0 on `codex-cli 0.154.0`, and lists the `add` / `list` / `marketplace` /
  `remove` subcommands `ensure-codex-plugin.ts` drives — the concrete check that
  the removal of `codex mcp-server` left beebox's plugin path intact.
  The same `pnpm -C beebox test` run covers this bump; its
  seven failures are the `main`-side reds described in the `0.3.267` entry.
- **Sources:** [Codex rust-v0.154.0](https://github.com/openai/codex/releases/tag/rust-v0.154.0)

### 0.3.267 / Claude Code 2.1.267 — APPLIED 2026-09-12 (published 2026-09-09T18:28Z)

- **The item that matters, tested rather than read:** *"Changed `systemPrompt`
  recording to default on for custom prompts and appends (a mid-session prompt
  change takes effect at the next compaction); pass `snapshot: false` to keep
  per-request rendering."* "Default on" implies it was off, and beebox has two
  paths that build their append only for a fresh session and send nothing on
  resume — `ChatThreadSession` (`thread.ts:145`) and `runAgent` (`run.ts:264`,
  which carries reactor sessions, procedure review retries and the commit-nudge
  retry). A two-turn probe settled it: an append naming a codename on turn 1,
  a resumed turn 2 asking for the codename.

  | SDK | resume passes | turn-2 answer |
  |---|---|---|
  | `0.3.263` (pinned) | no `systemPrompt` option | `NONE` |
  | `0.3.263` (pinned) | `append: ""` — chat threads' exact shape | `NONE` |
  | `0.3.267` | no `systemPrompt` option | `ZEBRA-7` |

  So **on the current pin, every resumed chat thread runs without
  `CHAT_THREAD_MODE`** — the `<chat-response>` contract, "keep each response
  SHORT", "Do NOT use Markdown", "Do NOT edit the thread file" — and without
  timezone context; only the one-line reminder at `thread.ts:331` survives, and
  its comment blames compaction for a loss that is actually the resume. Resumed
  agents lose their first-invoke prompt the same way. The **main web chat is not
  affected**: `start.ts`'s `buildBackendStartOptions` passes its full prompt on
  every start. Filed as
  `issues/bugs/2026-09-10-resumed-sessions-drop-appended-system-prompt.md`
  (important).

  This is a long-standing beebox bug that `0.3.267` happens to paper over, not a
  regression, and it is why the release is **not act-now**: the fix that works on
  every pin is beebox passing the prompt on resume, as `start.ts` already does.
  Taking `0.3.267` early would also pull in the unsettled `0.3.265` cwd change
  before its own issue is fixed. And `0.3.267` changes the web chat for the
  worse in one respect — its re-passed prompt legitimately varies (timezone,
  landmark note), and under recording those changes wait for a compaction —
  which is why the issue proposes deciding `snapshot` once the pin gets there.

  **Corrected 2026-09-12.** The paragraph above was right about `0.3.263`, the
  pin when it was written, and wrong as a standing claim. Re-probing the same
  two shapes on the newer SDKs: `0.3.266` and `0.3.267` both return the first
  append on resume, whether the resume passes no `systemPrompt` option or an
  explicit `append: ""`. Retention therefore began before `0.3.267`'s documented
  default change — 2.1.265's "record the system prompt … once" is the likely
  landing point — and the loss was live only while the pin sat at `0.3.263`,
  2026-09-06 to 2026-09-11. A separate probe shows a **changed** append on
  resume is ignored on both versions (resuming with a second codename still
  answers with the first), which is the part that still matters for the web
  chat's varying prompt.
- **Harness, same change on the CLI side:** *"subagents and sessions started with
  `--system-prompt` or `--append-system-prompt` now record the system prompt and
  tool definitions once instead of re-rendering them"*, with
  `--system-prompt-snapshot off` to opt out. The schedule runner passes
  `--append-system-prompt-file schedules/<name>/prompt.md`
  (`bin/lib/launch-headless.sh:67`) on every run, and exactly one schedule —
  this one — is `session: persistent`, resumed daily. Once the installed CLI
  reaches 2.1.267 (it is on 2.1.265 at this turn), **an edit to
  `schedules/sdk-update/prompt.md` will not reach this monitor until its session
  compacts**. Low-frequency, but silent; passing
  `--system-prompt-snapshot off` for persistent sessions would restore it.
  Recorded here rather than filed.
- **Other 2.1.267 items in scope:** resuming a transcript over 5 MB no longer
  drops parallel tool calls and their hook output (this monitor's own session is
  far past 5 MB, and beebox resumes long chat threads); `-p --resume` after a
  slash command no longer inserts a spurious "Continue from where you left off."
  turn (the runner's persistent-session shape); `effort:` frontmatter on
  commands, skills and subagents is honored on pinned-effort models; managed
  `allowedHttpHookUrls` and friends now fail closed when unreadable; a
  backslashed marketplace path could bypass containment (the plugin-path fix's
  sibling); and a long run of prompt-cache fixes around tool lists changing
  between a session and its resume.
- **Additive (SDK):** browser-SDK SSE transport helpers
  (`getCcrEvent`, `getSseLastSequenceNum`, catch-up options) — beebox does not
  use the browser SDK.
- **Action:** Applied 2026-09-12 on the settled path (~68h old). The `0.3.265`
  condition attached to this entry fell away when that cwd issue was disproven
  and closed on 2026-09-11. `pnpm -C beebox test`: **10,161 pass, 7 fail**, and none of the seven is this
  bump's. They are four files — `validate-box-checks`, `landmark-schema`,
  `loader-registry`, `trpc-presentation` — that the `full-suite` schedule
  independently reported as "already red at baseline" on `main` at `f15dd6df`,
  a tree without this bump; they reproduce in isolation here. That schedule
  owns bisecting and deliberately files nothing for baseline-inherited reds, so
  this turn did not duplicate it. `sdk-steering-probe`: all four steering
  behaviors pass.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03267), [Claude Code 2.1.267](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21267)

### 0.3.266 / Claude Code 2.1.266 — APPLIED 2026-09-11 with 0.3.265 (published 2026-09-08T23:32Z)

- **Upstream:** A single fix, and it is a repair of the release directly below
  it. `2.1.265` started honoring the undocumented `CLAUDE_CODE_USE_GATEWAY`
  environment variable on its own, where it had previously been ignored unless
  `ANTHROPIC_BASE_URL` **and** `ANTHROPIC_AUTH_TOKEN` were both set. Setups that
  had it alongside an API key, an `apiKeyHelper`, or custom auth headers failed
  **every request** with "Not signed in to the Cloud gateway". `2.1.266` makes
  the variable inert again; no configuration change needed.
- **Beebox applicability:** Not exposed, but worth knowing why rather than
  assuming. `CLAUDE_CODE_USE_GATEWAY` appears nowhere in this repo, and it is not
  in `script-env-allowlist.ts`, so a box agent could not inherit it from the
  boxholder's shell even if it were set there. beebox *does* set
  `ANTHROPIC_BASE_URL` on one path — `BBX_LOG_PROMPTS=1` points agent runs at the
  local prompt-logger proxy (`src/core/agent/prompt-logger.ts` (moved to `beebox/src/core/agent/invoke/prompt-logger.ts`)) — which is the
  same family of configuration the regression hit, so this is the shape to
  remember if gateway env ever enters the picture.
- **Action:** Settled path. **Pair it with `0.3.265`:** they are one change and
  its repair, published four and a half hours apart. `0.3.265` settles first by
  the clock, and taking it alone would pin the broken half.
- **Sources:** [Claude Code 2.1.266](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21266)

### 0.3.265 / Claude Code 2.1.265 — APPLIED 2026-09-11 with 0.3.266 (published 2026-09-08T19:05Z; the cwd concern below was DISPROVEN on 2026-09-11)

- **The item that changes beebox's behavior:** *"Fixed non-interactive sessions
  (`-p` with stream-json input, Agent SDK, cloud sessions) resetting the shell
  working directory at each new user message; a `cd` now persists across turns."*
  Every beebox agent and chat thread is a multi-turn SDK session started with
  `cwd: boxRoot`, so until now the agent's shell returned to the box root at
  every message and from `0.3.265` it does not.
  The landing spot is `ensureAgentCommitted` (`src/core/agent/commit.ts` (moved to `beebox/src/core/agent/invoke/commit.ts`)), whose
  two halves stop agreeing about where they are: it checks the tree with
  `getStatus(boxRoot)` — a child process handed the box root explicitly — but
  **resumes the agent session** to do the committing, through a shell that may be
  parked in a subdirectory from an earlier turn. A pathspec-scoped `git add`
  there stages one subtree, `getStatus(boxRoot)` still sees changes, and the
  fallback commit fires; a shell parked outside the box points `git` at another
  repository entirely. Filed as
  `issues/closed/bugs/2026-09-09-agent-shell-cwd-now-persists-across-turns.md`, to be
  fixed **before** the pin crosses rather than after — the pin is `0.3.263`
  today, so nothing is reachable yet.
  **Corrected 2026-09-11 — the paragraph above is wrong, and the issue is closed
  as `wontfix`** (now `issues/closed/bugs/`). A probe on `0.3.266` showed
  persistence is **per process**: a `cd` into `work/sub` survived to a second
  user message in the same process, but a resumed session in a new process —
  which is how `ensureAgentCommitted` runs its nudge — started back at the
  configured cwd, as it does on `0.3.263`. The "parked outside the box" case is
  not reachable on either version, because Claude Code resets a shell that
  leaves the working directory. What the release changes is warm multi-message
  runs, where a subdirectory `cd` now persists; that is benign here.
  Note what does *not* break: chat links and embeds, because
  `src/core/chat/session/prompts.ts:92` already tells agents they resolve from
  the box root "never from your working directory". The assumption this release
  invalidates was already documented here as not holding.
- **Other runtime-relevant fixes:** resume after the previous process died
  mid-tool no longer rewrites the last prompt and now keeps the interrupted tool
  call marked as interrupted (beebox resumes chat threads after box-child
  restarts, so this is the shape it hits); SDK sessions no longer occasionally
  require re-login when a session is closed while its token refreshes — worth
  naming because a spurious re-login is exactly the symptom that invites
  credential-fiddling; and tool results saved to disk are now capped at 1 GB with
  the truncation stated in the preview, the fifth release in the output-volume
  family.
- **Harness:** *"Fixed Claude Code's own git status and diff probes running clean
  filters configured by a nested repository inside the working tree."* This
  checkout has exactly that shape — `private-issues` is a separate repository
  symlink-mounted inside it. Also a plugin-path containment fix (a backslash in a
  plugin path bypassed the symlink check on macOS and Linux); beebox's local
  plugin path has no backslash.
- **Additive:** `user_message_uuid` / `user_message_uuids` now also appear on
  synthetic turns, on turns Claude Code starts itself such as a resume, and on
  results for turns that sent no API request; the field is now set on the first
  reply after each change of the message being answered rather than once per
  turn. beebox still consumes neither.
- **Action:** Applied 2026-09-11 together with `0.3.266` (~67h and ~63h old),
  on the settled path. `pnpm -C beebox test`: **10,037 pass, 0 fail**.
  `sdk-steering-probe`: all four steering behaviors pass — worth noting here,
  since the probe drives several user messages through one process, which is
  exactly where this release's cwd change applies.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03265), [Claude Code 2.1.265](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21265)

### 0.3.264 / Claude Code 2.1.264 — never published

`0.3.264` has a parity section in the SDK changelog; npm has no such version and
Claude Code has no `2.1.264` section. The fifth such gap in under three weeks
(`0.3.244`, `0.3.249`, `0.3.253`–`0.3.256`, `0.3.262`).

### 0.3.263 / Claude Code 2.1.263 — APPLIED 2026-09-09, nothing to assess (published 2026-09-06T02:09Z)

- **Upstream:** The SDK entry is parity-only, and 2.1.263 says only "Bug fixes
  and reliability improvements". Checked the tagged `v2.1.263` changelog as well
  as `main`'s — the lesson from 2.1.247, when a section was missing from `main`
  and present at the tag — and it carries the same one line. Genuinely opaque,
  not merely unpublished-yet.
- **`0.3.262` / `2.1.262` never shipped:** the SDK changelog has a `0.3.262`
  parity section, but npm has no such version, and Claude Code has neither a
  `2.1.262` section nor a tag. The fourth such gap in two weeks
  (`0.3.244`, `0.3.249`, `0.3.253`–`0.3.256`).
- **Beebox applicability:** Nothing assessable on either channel.
- **Action:** Applied 2026-09-09 on the settled path (~84h old), the newest
  settled version. An opaque release carries no reviewed benefit, but staying
  current is the point of the lane — and the alternative was holding at
  `0.3.260` while two more releases stacked up behind it.
  `pnpm -C beebox test`: **9,672 pass, 2 fail**, both in
  `test/frontend/lib/ui-scan/annotations.doctest.md`, which reproduces in
  isolation and fails identically at the previous `0.3.260` pin — a `main`-side
  red, filed as
  `issues/closed/bugs/2026-09-09-ui-scan-annotations-table-lists-two-absent-ids.md`
  because the latest `full-suite` run classified itself as an environment
  failure and filed nothing. `sdk-steering-probe`: all four steering behaviors
  pass.
- **Sources:** [Claude Code 2.1.263](https://github.com/anthropics/claude-code/blob/v2.1.263/CHANGELOG.md#21263)

### Codex 0.153.1 – 0.153.4 — APPLIED 2026-09-05 by the boxholder; the first Codex releases this ledger reviewed

All four are GPT-6-Astra plumbing, published between 2026-09-03T21:09Z and
2026-09-04T23:31Z, and all four were inside the two-day window at this turn
(~31h, ~29h, ~9h, ~5h). `@openai/codex` and `@openai/codex-sdk` publish in
lockstep and beebox pins both at the same version, so they move together.

- `0.153.1` — configure Astra through the API "without changing the default
  model or showing it in the model picker".
- `0.153.2` — corrects the Astra Fast tier description from "1.5x" to "2x
  speed, increased usage"; display text only.
- `0.153.3` — adds GPT-6-Astra to the Amazon Bedrock catalogs (Mantle and
  Runtime global/US routes), plus a correction to Astra's guidance for
  asynchronous clarification questions.
- **`0.153.4` — "Fixed Astra's visibility in the bundled model picker and made
  it the bundled default when no model is explicitly configured."**

**Beebox applicability — the fourth one moves a default beebox actually rides.**
`codex-sdk-session.ts:149` includes the model only when a caller supplies one
(`...(options.model === undefined ? {} : { model: options.model })`), and
`codex-chat.ts` passes `opts.model` straight through, so a box whose Codex chat
configures no model runs on whatever the pinned binary defaults to. Taking
`0.153.4` therefore moves those chats onto GPT-6-Astra — different model,
different behavior, different price — with no beebox-side change. And it would
be close to invisible afterwards: `codex-chat.ts:185` writes per-turn usage as
`model: opts.model ?? "codex-default"`, so the ledger records the same string
before and after the switch. Filed as
`issues/closed/decisions/2026-09-04-codex-default-model-becomes-astra.md`.

The same default governs `.claude/skills/cross-model/`, which runs the Codex CLI
for adversarial reviews; note that the skill invokes `codex` from `PATH` (a
global install, "verified around 0.146.x" per its own text) rather than the
workspace pin, so its model default is not governed by this pin at all — a
separate inconsistency worth knowing about, not filed.

- **Action:** Resolved the day after this entry was written, and by the person
  the decision belonged to. The boxholder decided that inheriting the binary's
  default is fine, closed the decision issue, and pinned `0.153.4` ahead of the
  settling window on that basis (`6ee370620`), verified with beebox typecheck,
  the Codex doctests, and the deploy gate's `codex plugin --help`. The
  "deliberately rather than incidentally" this entry asked for is exactly what
  happened. One thread outlived the decision and is carried separately:
  `codex-chat.ts:185` still records usage as `model: opts.model ??
  "codex-default"`, which matters *more* under a policy of inheriting, since the
  model behind that sentinel now changes whenever the pin moves —
  `issues/code-quality/2026-09-05-codex-usage-records-sentinel-not-model.md`.
- **Sources:** [Codex releases](https://github.com/openai/codex/releases) —
  `rust-v0.153.1` through `rust-v0.153.4`

### 0.3.261 / Claude Code 2.1.261 — pending (published 2026-09-04T17:56Z, ~11h at this turn)

- **Upstream (SDK):** `pluginDelivery: 'initialize'` sends `plugins` over stdin
  so the launch command line stops growing with the plugin count (it fixes
  Windows start failures); and a fix for `query()` throwing "Object not
  disposable" in runtimes without a native `Symbol.dispose` — Node ≤22 `vm`
  contexts (Jest's `node` environment, vitest `vmThreads`/`vmForks`) and Node
  <18.18.
- **Beebox applicability (runtime):** Neither bites. beebox passes exactly one
  local plugin in `run.ts`, so the command line is nowhere near a length limit,
  and the deployment is macOS and Linux, not Windows. The `Symbol.dispose` fix
  needs an old Node or a `vm`-based test runner; this repo is on Node 24 and
  runs tap, which does not sandbox tests in `vm` contexts. Recorded because the
  second one is the kind of thing that would show up as an inexplicable test-only
  failure if either of those changed.
- **Beebox applicability (harness), from 2.1.261:**
  - *"Fixed SDK and cloud sessions ignoring a Stop or interrupt sent just after
    the first prompt, before the turn had started; the turn now stops instead of
    running to completion."* This is a boxholder-visible chat bug: press stop
    early enough and the turn kept going. beebox's stop path is `interrupt()`
    (`chat/session/index.ts:374`), so it was the caller on the wrong side of
    this. It joins the interrupt-semantics material in
    `issues/decisions/2026-08-25-chat-stop-and-background-subagents.md`.
  - *"Fixed resuming a session losing hook output and other context around
    parallel tool calls, which changed the resumed request."* beebox resumes
    sessions constantly and registers hooks on both routes (the `hooks` option
    and the local plugin), so a resumed turn silently differing from the
    pre-resume one is squarely in scope.
  - *"Fixed sustained high CPU usage when a background agent could not be
    resumed and its wake-up was retried in a tight loop."* A tight retry loop on
    a laptop that also runs the boxholder's own sessions is worth having fixed.
  - *"Added `bashOutputMaxChars` and `taskOutputMaxChars` settings to raise how
    much command and background-task output Claude receives inline before it is
    saved to a file, up to 128K characters."* The fourth release in the
    output-volume family (2.1.247, 2.1.248, 2.1.252). These are the knobs, if a
    box agent ever needs more of a long command's output inline.
  - *"Fixed `claude -p --resume <file>` adopting a malformed session ID recorded
    in the transcript; it now resumes under a fresh session ID."* This
    schedule's own shape — `session: persistent`, a minted id resumed each run.
  - Also: `--append-subagent-system-prompt-file` for oversized subagent prompts,
    `/skill-doctor` for finding unused skills and what they cost in context, and
    a dangerous-`rm` prompt that now catches `rm -rf` on positional parameters
    and inside double-quoted `sh -c` scripts.
- **Action:** Settled path; takeable 2026-09-06.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03261), [Claude Code 2.1.261](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21261)

### 0.3.260 / Claude Code 2.1.260 — APPLIED 2026-09-05 (published 2026-09-03T22:33Z)

**Amends the previous turn's entry: 2.1.259's Bash deny-rule fix was reverted.**

> *"Reverted the 2.1.259 change applying `Read()` deny rules to Bash arguments;
> it denied `npm run build` under a `Read(./**/build/**)` rule in every mode and
> made `cd … && grep` prompt even in auto mode."*

The `0.3.259` entry recorded that fix as closing the Bash route to
`Read(private-issues/**)` in the `manual-tests` schedule. One release later it is
gone: **the Bash route is uncovered again**, and there is now good reason to
think it will stay that way, since the attempted fix broke ordinary commands
badly enough to be pulled within a day. What stands is **2.1.251's Grep/Glob
symlink fix**, which is the one that mattered here — `private-issues` is
symlink-mounted and the triager has both tools. The remaining Bash exposure is
the narrow one the previous entry already described: `manual-tests` allowlists
Bash down to two `bin/schedules` commands, so the deny rule is a second layer
over an allowlist that does the real work. Nothing to do; recorded because a
reader of the `0.3.259` entry alone would believe a guard exists that does not.

Other permission-rule fixes in 2.1.260, checked against the rules this repo
actually passes (`schedules/*/schedule.yaml`):

- *"Fixed `Edit`/`Write`/`Read` permission rules whose path contains parentheses
  being dropped as invalid or ignored by the Bash sandbox, which left
  'read-only' folders writable."* A dropped rule is a silent one, so this is
  worth a real check rather than a glance: no rule here has parentheses **in the
  path** — `Read(private-issues/**)`, `Edit(beebox/src/**)`,
  `Edit(issues/bugs/**)` and the rest use parentheses only as rule syntax.
  Clear.
- *"Fixed one file permission rule with an uncompilable pattern (e.g. an
  unclosed `[`) making every file edit fail."* Every pattern here is a plain
  `**` glob. Clear.
- *"Glob/Grep: Fixed the search path being probed on disk before the permission
  check."* Same tools and same rule as the symlink fix above; the leak is
  existence-of-path rather than contents, and it is now decided in the right
  order.

- **"task output swap refused" has a second trigger, and it is not Mac-specific.**
  *"Fixed intermittent `task output swap refused` errors when many sessions
  share a project directory."* Two turns ago this ledger probed `0.3.251` for
  the macOS variant of this error and found it did not reproduce — but that
  probe ran **one** session, which by construction could not have surfaced this
  trigger. Many sessions sharing a project directory is an ordinary state here:
  the project directory is keyed on cwd, so every chat thread in one box shares
  one, as does every session in a given worktree. And this entry carries no "on
  some Macs" qualifier, so the Linux prod host is not excluded. Searched for
  real occurrences before treating it as urgent — `~/.claude/projects`
  transcripts outside this workstream, `~/src/schedule-runs`, box logs and the
  deploy logs — and found none; the only hits are this monitor's own writing
  about the error. Not act-now on that basis, but this is the item to remember
  if Bash calls start failing intermittently in a busy box: the fix is in
  `2.1.260`, and the current pin (`0.3.258` → CLI 2.1.258) does not have it.
- **Structured output gets diagnosable.** *"Changed
  `error_max_structured_output_retries` results to append the last
  StructuredOutput tool error; validation errors now name the offending key,
  allowed values, and actual length or count."* beebox uses structured output —
  `run.ts` passes `outputFormat: { type: "json_schema", schema }` whenever a
  caller supplies `outputSchema` — and until now a schema the model could not
  satisfy produced a retry-cap error with nothing in it. This is the kind of
  change that only shows its value the day something breaks.
- **Additive, no action:** `user_message_uuid` on `thinking_tokens` system
  messages; four `first_*_ms` latency fields on the success result for remote
  sessions; `rewindFiles()` now failing instead of reporting success when
  checkpoint backups are missing (beebox does not call it). `rate_limit_event`
  now re-emits about every 30 seconds during an exceeded window — beebox drops
  that message type in `adaptSdkMessage`, so the extra frames change nothing
  here.
- **Harness, worth knowing:** a `/diff` panel beside the conversation in
  fullscreen; a likely-cause hint for prompt-cache misses in `/cost`; `/advisor`
  in headless and SDK sessions; and two Fable 5.1 fixes (the `/model` picker not
  offering it, and prompt caching not covering context attached after tool
  results, so it was re-sent uncached every tool-call turn).
- **Action:** Applied 2026-09-05 on the settled path (~54h old), the newest
  settled version. This is the pin that carries the "task output swap refused"
  fix for many sessions sharing a project directory, so the item this ledger
  flagged as the one to watch is now closed by the pin rather than only by luck.
  `pnpm -C beebox test`: **9,176 pass, 0 fail**. `sdk-steering-probe`: all four
  steering behaviors pass.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03260), [Claude Code 2.1.260](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21260)

### 0.3.259 / Claude Code 2.1.259 — APPLIED 2026-09-04 (published 2026-09-02T21:22Z; its Bash deny-rule fix was REVERTED in 2.1.260 — see above)

**This entry corrects two earlier ones.** The 2.1.251 entry concluded that
"nothing here runs with permission enforcement on", having searched
`.claude/settings.json`, `beebox/.claude/settings.json`,
`.claude/settings.local.json` and the user-level settings for `deny` rules and
found none; the 2.1.257 entry repeated it. The search looked in the wrong place.
**Permission rules in this repo are passed on the command line by the schedule
runner, not written in settings files** (`schedules/*/schedule.yaml` →
`bin/schedules-agent-command`), and two live schedules use them:

- **`manual-tests`** runs `permissionMode: dontAsk` with an explicit
  `tools: [Read, Grep, Glob, Edit, Write, Bash]`, an `allowedTools` allowlist,
  and `disallowedTools: ["Read(private-issues/**)", "Edit(private-issues/**)"]`.
- **`tour-check`** runs `bypassPermissions` but still passes
  `disallowedTools: ["Edit(beebox/src/**)", "Write(beebox/src/**)"]` — its own
  config calls this "a guard against the ordinary path, not a sandbox".

So the deny-rule fixes this ledger has been filing under "enforcement we do not
use" have been landing on a real rule all along, and one of them lands hard:

- **2.1.251** — *"Fixed Grep and Glob not applying `Read(...)` deny rules to
  files reached through a symlinked search path."* `private-issues` **is** a
  symlink: the private repo is symlink-mounted into the checkout. The
  `manual-tests` triager has `Grep` and `Glob` in its tool list and
  `Read(private-issues/**)` denied, which is exactly the combination that fix
  describes. Before 2.1.251 that deny did not hold for those two tools through
  the symlink. Nothing left the machine either way — a triager reading private
  issue text pulls it into that session's context, and its only write targets
  are `issues/` and two `bin/schedules` commands — but the guard was not the
  guard it was written to be. The installed CLI is 2.1.259, so it holds now.
- **2.1.257** — Bash `Read()`/`Edit()` deny rules did not apply to `< file`
  redirects or reader commands like `tac` and `egrep`.
- **2.1.259** — *"Fixed Bash `Read()` deny rules not covering files given as
  option values (`--ignore-revs-file=.env`, `-f.env`, `@file`), `git diff`/`git
  grep` file operands, or `cd DIR && cat FILE` compounds."* Same rule, the Bash
  route. Exposure here is narrow because `manual-tests` also allowlists Bash
  down to two `bin/schedules` commands, so an arbitrary `cd private-issues &&
  cat …` would not have been permitted to run in the first place — the deny rule
  is the second layer, and it is the layer that was porous.

The rest of 0.3.259 and 2.1.259:

- **`permissionPrompts: 'none'` / `--permission-prompts none`** (SDK and CLI):
  anything that would prompt is auto-denied, while the active permission mode
  keeps deciding. Aimed exactly at "unattended headless hosts", which is what
  every schedule here is. The runner passes `--permission-mode dontAsk` for
  `manual-tests` today; this flag is the orthogonal belt to that mode's braces,
  and 2.1.259 separately fixes *"remote and scheduled sessions doing nothing
  after a connector-tool permission prompt was approved while the session was
  paused"*, which is evidence that prompts do reach scheduled sessions by paths
  a mode does not cover. A hang here reads as a bailed run with no explanation.
  Filed as `issues/code-quality/2026-09-02-unattended-schedules-permission-prompts-none.md`.
- **`user_message_uuids`** (plural) beside `user_message_uuid` on a turn's first
  reply frame and result — every user message the turn answered, so a reply to
  several *merged* messages can be matched to each. beebox merges queued sends
  (the chat session's queue, and `accepted-messages.ts`'s uuid reconciliation),
  so this is the field that would let a reply be attributed to each merged
  message rather than the first. Nothing broken today; recorded next to the
  0.3.246 `user_message_uuid` note as the same thread of work.
- **Concurrency, and this machine's shape.** *"Fixed concurrent sessions
  silently reverting each other's `~/.claude.json` changes — workspace trust no
  longer resets and MCP/project state is no longer lost when running many
  sessions at once."* Many concurrent Claude Code processes is this machine's
  ordinary state (worktree sessions, box agents, schedule runs), so this is the
  second release in a row fixing a concurrency defect that this repo's usage
  pattern is unusually likely to hit (2.1.248's token-refresh lock was the
  first).
- **Another permanent-wedge fix:** *"Fixed a conversation whose thinking was
  rejected once being rejected again on every later turn"* — fourth in the
  family this ledger has tracked (2.1.251's "text content blocks must be
  non-empty", 2.1.258's user-message variant, 2.1.259's thinking rejection).
  Chat threads are the surface that would show it.
- **Resume and attachments:** *"Fixed `--resume` failing (and `--continue`
  opening an empty conversation) when a saved session contains an attachment
  entry with no payload."* beebox chat sends image blocks and resumes sessions
  constantly, and payload-less attachment entries are a shape this repo has
  reasoned about before (the closed multi-MB payload-stripping work). beebox
  does not rewrite Claude Code's transcripts — `history.ts` writes only beebox's
  own history file inside the box — so it is not the producer of such entries,
  but it is the consumer that a failed resume would strand.
- **Worktree isolation, relaxed again:** hook-created worktrees were being
  refused on machines where `git rev-parse` fails with an unexpected message,
  and worktree-isolated sessions were refusing common Bash loops, xargs
  pipelines and launcher-wrapped commands. Hook-created worktrees are precisely
  how this repo makes them (`WorktreeCreate` → `bin/workstreams create`); third
  release running in this family, all in the relaxing direction.
- **Checked and clear:** *"Fixed frontmatter `model:` on custom commands and
  skills being ignored in interactive sessions"* — no skill or command here sets
  `model:` in frontmatter. `.claude/agents/finish.md` does set `model: sonnet`,
  but agent definitions are a different path and were already honored (2.1.248
  spelled out that precedence). `managedMcpServers` and `allowedMcpServers`
  changes need managed settings and MCP servers; this repo has neither.
- **Action:** Applied 2026-09-04 on the settled path (~55h old), the newest
  settled version. `pnpm -C beebox test`: **8,617 pass, 0 fail** — which also
  clears the previous turn's `test/dev/launch-session.doctest.md` red; it was a
  `main`-side failure and `main` has since fixed it. `sdk-steering-probe`: all
  four steering behaviors pass on the first run this time.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03259), [Claude Code 2.1.259](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21259)

### 0.3.258 / Claude Code 2.1.258 — APPLIED 2026-09-03 (published 2026-09-01T22:24Z)

- **Upstream:** SDK is parity-only. 2.1.258 is two fixes: *"Fixed Claude Code
  failing to launch on macOS 12 (Monterey), a regression introduced in
  2.1.255"*, and *"Fixed remote and scheduled sessions failing with 'user
  messages must have non-empty content' after a re-sent permission approval
  could not be applied."*
- **Beebox applicability:** The Monterey fix does not apply — this machine runs
  a current macOS and the prod server is Linux. It is worth noting for a
  different reason: **2.1.255 was never published to npm** (see the gap entry
  below), yet it was live enough to break launches on an OS version and need a
  repair three releases later. The "non-empty content" fix is the third in a
  family this ledger has now tracked across three releases (2.1.251's *"text
  content blocks must be non-empty"* chat wedge, 2.1.258's user-message
  variant); the scope here is Claude Code's own remote and `/schedule` sessions,
  not this repo's `bin/schedules` runs, which are plain CLI invocations.
- **Action:** Applied 2026-09-03 on the settled path (~53h old), the newest
  settled version. It carries `0.3.257` with it, so the
  `background_tasks_changed` half of
  `issues/bugs/2026-08-26-chat-task-strip-edge-pairing-and-ambient.md` is no
  longer blocked on the pin — that issue's stated requirement was `0.3.257`+.
  **Verification took more than one pass, and both wobbles were the gates, not
  the release.** `sdk-steering-probe` failed its first scenario on the first run
  ("timed out before the steer answer arrived") and printed its
  do-not-ship verdict; three consecutive re-runs on this same pin passed
  cleanly, so the timeout was the probe's own timing sensitivity rather than a
  steering change — filed as
  `issues/code-quality/2026-09-03-steering-probe-timeout-reads-as-behavior-change.md`,
  because a gate that says "do not ship" for an inconclusive run is a gate whose
  verdicts get discounted. `pnpm -C beebox test` came back **8,524 pass, 6
  fail**, of which `test/hub/hub-scan-token.doctest.md` (moved to `beebox/test/hub/server.scan-token.test.ts`) hit a 303-second timeout
  under load and passes in 3s on its own, and
  `test/dev/launch-session.doctest.md` fails **reproducibly** — but it fails
  identically at the previous `0.3.252` pin (checked by setting the bump aside,
  reinstalling, and re-running), so it is a `main`-side red, not this bump's.
  It expects a launched codex session to read as `whileRunning: "active"` and
  gets `"none"`.
- **Sources:** [Claude Code 2.1.258](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21258)

### 0.3.253 – 0.3.256 — never published (four versions, both channels)

The SDK changelog carries sections for `0.3.253`, `0.3.254`, `0.3.255` and
`0.3.256`, each claiming parity with the matching Claude Code version. **None of
the four exists on npm**, and Claude Code's `2.1.253`–`2.1.256` have no
changelog sections and no git tags. This is the second such gap in a week
(`0.3.249` and `0.3.244` before it), but the first to swallow four consecutive
versions on both channels at once.

They were not merely unpublished, either: `2.1.258` fixes "a regression
introduced in 2.1.255", so at least one of the four shipped somewhere before
being withdrawn. Nothing to review; recorded so a future turn does not go
looking, and as evidence for how much this train is currently churning — which
is the argument for the two-day settling window continuing to earn its keep.

### 0.3.257 — superseded, included in the 0.3.258 pin (published 2026-09-01T17:15Z)

- **Upstream:** Eleven itemized changes plus parity with 2.1.257 — the first
  substantively itemized SDK release since `0.3.247`. `thinkingTokens` on
  `ModelUsage` (and a fix for `thinking_tokens` reporting 0);
  `tool_use_result.resourceLinks` and `task_notification.resource_links` for MCP
  tool results; four `mcp_*` control fixes; Agent tool calls now emitting the
  periodic `tool_progress` heartbeat; a browser-bundle fix for engines without
  native `Symbol.dispose`; a `detail: 'summary'` option on
  `Query.getContextUsage()`; and two background-task lifecycle fixes.
- **Beebox applicability (runtime) — the two lifecycle fixes are the ones that
  matter, and they land on an open issue.**
  - *"Fixed a background Bash task that is still running when a stream-json
    session ends right after an interrupt (stdin closed) never receiving its
    final `task_notification`."* That is beebox's chat stop path exactly:
    `interrupt()` (`src/core/chat/session/index.ts:374` (moved to `beebox/src/core/chat/session/run/core.ts`)) and then the run ends.
    A background Bash task started in that turn was losing its `settled`
    bookend **upstream**, and the live task strip has no way to clear a task
    whose bookend never arrives. So this is a live producer of the wedge filed
    in `issues/bugs/2026-08-26-chat-task-strip-edge-pairing-and-ambient.md`,
    not merely an adjacent fix.
  - *"Fixed `-p` giving up on a long-running background subagent without
    actually stopping it, so `background_tasks_changed` kept listing it and
    events for it arrived after its `stopped` notification."* This one is a
    **caveat on that issue's proposed fix**: the level signal the issue
    recommends adopting was itself reporting phantom running tasks before
    `0.3.257`. Adopting it against an older bundled CLI would trade a wedged
    strip for one showing work that is already gone. Both notes were added to
    the issue, with the pin requirement it now carries (`0.3.257`+ for the
    level signal, versus `0.3.247` for `ambient`).
- **Beebox applicability (runtime) — checked and clear.** The Agent-tool
  heartbeat is harmless here: `adaptSdkMessage` drops `tool_progress` outright
  (`src/core/chat/session/messages.ts:254`), so the new frames cannot spam the
  transcript or the strip. The MCP fixes and `resourceLinks` additions do not
  apply — beebox configures no MCP servers and hosts none. The browser-bundle
  fix does not apply: nothing imports `@anthropic-ai/claude-agent-sdk/browser`.
  `thinkingTokens` is additive and beebox reads no usage fields beyond
  duration; `getContextUsage()` is not called.
- **Action:** Never installed on its own — `0.3.258` settled hours later and the
  updater takes the newest settled version, so the pin stepped over it on
  2026-09-03. It arrives all the same, which is what the task-strip issue
  needed.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03257)

### Claude Code 2.1.257 — harness; one change to check for, and it is clear here (its repetition of the "no enforcement" claim is CORRECTED in the 0.3.259 entry)

~110 items, the largest release this ledger has covered. Nearly all of it is
interactive UI, provider plumbing (Bedrock/Vertex/Foundry/gateway), VS Code, and
`claude agents` polish that no session here touches. What is worth recording:

- **The one potentially breaking change, checked clear.** *"Changed
  `defaultMode: "bypassPermissions"` in `.claude/settings.json` or
  `.claude/settings.local.json` to be ignored, like `"auto"`; set it in user or
  managed settings, or pass `--permission-mode`."* A project-settings key that
  silently stops taking effect is the shape that breaks unattended sessions
  days later — an unattended session that quietly reverts to prompting simply
  hangs. **`defaultMode` appears nowhere in this repo** (searched all settings,
  scripts and docs), and neither channel depends on it: box agents pass
  `permissionMode: "bypassPermissions"` as a `query()` option
  (`src/core/agent/run.ts` (moved to `beebox/src/core/agent/invoke/run.ts`)), and worker sessions pass
  `--dangerously-skip-permissions` on the command line. Both routes are
  explicitly still supported. Note for the future: beebox *does* write
  `.claude/settings.json` into boxes (`src/core/install-validation-hooks.ts`),
  so if a validation-hook change ever wants a default permission mode, this is
  the door that closed.
- **Worktree isolation, loosened.** *"Fixed worktree-isolated sessions refusing
  Bash loops, `$VAR` reads, `"$(…)"` and heredocs that never touch git as 'too
  complex to verify that it stays inside the worktree'"*, and *"Fixed sandboxed
  git commands in a linked worktree losing write access to the repository's
  common `.git` directory after `cd` into a subdirectory."* This is the same
  machinery whose 2.1.218 tightening broke `/finish` here for days; both
  entries relax over-refusal rather than tighten, so the direction is safe. They
  apply to natively worktree-isolated sessions, which this repo's managed
  sessions are not.
- **Sleep and long turns.** *"Fixed subagents stopping when a response was cut
  off mid-stream by a computer sleep, dropped connection, or server error; they
  now automatically continue."* The laptop this runs on sleeps, and worker
  sessions spawn subagents; this is the subagent counterpart to 2.1.246's
  main-turn continuation fix.
- **Background-task lifecycle, harness side.** Stopping a background command or
  subagent now tells Claude it happened, stopping a background subagent no
  longer leaves its monitors running, and detached background commands (under
  `timeout` or `setsid`) no longer survive a task stop or a Claude Code exit.
  Same theme as the SDK-side fixes above.
- **Memory:** unbounded growth when non-JSONL data is piped into
  `claude -p --input-format stream-json` (now fails fast), and `claude mcp
  add/remove` exhausting memory on a `.mcp.json` that is a FIFO or device-file
  symlink. Neither path is used here.
- **Security, for the record:** plugins could read outside their own directory
  through a symlinked component path; Bash `Read()`/`Edit()` deny rules did not
  apply to `< file` redirects or reader commands like `tac`; certain `[[ ]]`
  conditionals that zsh parses differently were auto-approved; dismissing the
  Remote Control consent prompt counted as consent. As established in the
  2.1.251 entry, the deny-rule and auto-approval items enforce boundaries no
  session here enables — the Remote Control consent fix is the one that touches
  the boxholder, since worker sessions launch with `--remote-control` by
  default.
- **Action:** Nothing to adjust.
- **Sources:** [Claude Code 2.1.257](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21257)

### 0.3.252 — APPLIED 2026-09-02 (published 2026-08-31T17:08Z; parity with Claude Code 2.1.252)

- **Upstream:** SDK says only "parity with Claude Code v2.1.252". 2.1.252 is
  four fixes, and the first one is the reason this turn did more than read:
  *"Fixed Bash commands failing with `task output swap refused (tasks dir moved
  or linked)` on some Macs."*
- **Why that mattered before the bump:** that error is the fallout of
  `2.1.251`'s *"Changed how Bash command output files are created and read back
  when commands run in the sandbox, so a sandboxed command cannot redirect or
  replace them"* — a hardening item recorded in this ledger one turn ago. So
  `0.3.251`, the version the settled path was about to install, is the version
  that broke Bash for some macOS users, and `0.3.252` is the repair. Box agents
  run Bash constantly, and the local ones run on this Mac, so installing
  `0.3.251` blind risked every Bash call in a local box agent failing. The
  changelog's "some Macs" is not something to resolve by reading.
- **What was actually tested.** A scratch install of `0.3.251` in `/tmp`, driven
  by a small `query()` script with `permissionMode: "bypassPermissions"` (what
  box agents use), asked to run one `echo` through the Bash tool:
  - Plain cwd, inherited `TMPDIR`: tool result `is_error=false`, echo output
    returned, result `subtype=success`.
  - Repeated with the cwd reached through a **symlink** and `TMPDIR` pointed at
    a **symlinked** directory — the "tasks dir moved or linked" shape the error
    names: same clean pass, no `task output swap refused` anywhere in the
    stream.
  Two shapes, no reproduction, so `0.3.251` is safe on this machine and the
  settled path was taken as written. Worth knowing why this machine is probably
  not exposed: nothing here relocates the tasks dir. `beebox/src/core/agent/invoke/run.ts`
  builds its child env through `buildScriptEnv`, which touches `PATH` and
  `ANTHROPIC_BASE_URL` and sets neither `TMPDIR` nor `CLAUDE_CODE_TMPDIR`, so
  box agents inherit the ordinary macOS temp dir.
- **The other three fixes.** *"Fixed background task notifications with very
  large failure output (for example git errors on a full disk) making the
  conversation exceed the API request size limit"* — third release running in
  the same family as 2.1.247's megabytes-of-hook-output overflow and 2.1.248's
  unwritable-output-file memory growth, and the cited trigger is one this
  deployment has actually had (the prod server hit 100% of its volume on
  2026-08-04). Box agents commit through git, so a disk-full git error is the
  exact shape.
  *"Fixed Remote Control sessions hosted by Claude Desktop or VS Code stalling
  for minutes after a tool finished when the connection to claude.ai was
  degraded"* — worker sessions launch with `--remote-control` by default
  (`bin/launch-worktree-session`), so this is a real quality-of-life fix for the
  boxholder, though it is harness-side and arrives with the installed CLI rather
  than with the pin. *"Fixed 'always allow' not saving in a project that has no
  `.claude/settings.local.json` yet"* — not applicable; nothing here runs with
  permission prompts, per the 2.1.251 entry below.
- **Action:** Applied 2026-09-02 on the settled path (~57h old), the newest
  settled version — the take this entry called for two turns earlier.
  `pnpm -C beebox test`: **8,530 pass, 0 fail**. `sdk-steering-probe`: all four
  steering behaviors pass. It is the natural take,
  and taking it also puts the Bash repair in place before any future change to
  how box agents set up their temp dirs could expose the regression.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03252), [Claude Code 2.1.252](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21252)

### 0.3.251 — APPLIED 2026-08-31 (published 2026-08-28T15:36Z; parity with Claude Code 2.1.251)

- **Upstream:** SDK says only "parity with Claude Code v2.1.251". That parity
  line hides ~75 itemized Claude Code entries, assessed immediately below.
- **Action:** Applied 2026-08-31 on the settled path (~81h old), the newest
  settled version — but deliberately, not automatically: `2.1.252` had by then
  revealed that this release broke Bash on some Macs, so it was probed first
  (see the `0.3.252` entry above) and taken only after the failure did not
  reproduce in two shapes on this machine.
  `pnpm -C beebox test`: **8,492 pass, 0 fail**. Note for future turns: that
  green does **not** speak to
  `issues/closed/bugs/2026-08-31-full-suite-red-future-dated-issues-7f47b493.md`, the
  red `test/frontend/trpc-directory-resolution.test.ts` filed on `main` the same
  day — that file does not appear in this suite at all, so the hourly
  `schedules/full-suite/` run covers tests this monitor's gate does not.
  `sdk-steering-probe`: all four steering behaviors pass.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03251)

### Claude Code 2.1.251 — harness + runtime (PARTLY CORRECTED 2026-09-02 — see the 0.3.259 entry: the "no enforcement anywhere" claim below is wrong; two schedules pass deny rules on the command line)

~75 items, including the largest batch of security fixes this ledger has
recorded. The single most useful thing to state about them is the frame:

**Nothing here runs with permission enforcement on.** Box agents run
`permissionMode: "bypassPermissions"` (`src/core/agent/run.ts` (moved to `beebox/src/core/agent/invoke/run.ts`)), and worker
sessions launch with `--dangerously-skip-permissions`
(`bin/launch-worktree-session`). Checked for permission rules that would make
these fixes bite: `.claude/settings.json`, `beebox/.claude/settings.json`
and `.claude/settings.local.json` declare **no `deny` rules at all**, and the
user-level settings declare none either. So the permission-boundary fixes below
are not protections this repo was relying on and lost, nor protections it now
gains — they are enforcement this repo deliberately does not use. The exception
is the boxholder's own interactive sessions, which do run under prompts; that is
the only place these matter here, and the installed CLI is still **2.1.247**, so
they are unfixed on this machine until it auto-updates.

- **The security cluster, for the record:** file tools (Read, Write, Edit)
  followed a symlink swapped inside the working directory *after* the permission
  check, so a read or write could land outside the approved location (a TOCTOU
  race needing an adversarial process on the machine — not this repo's threat
  model); Grep and Glob did not apply `Read(...)` deny rules to files reached
  through a symlinked search path; Bash permission checks auto-approved commands
  assigning an arithmetic expression to an integer shell variable (`OPTIND=1/0`,
  `RANDOM=2+2`); the Workflow tool read — and quoted in errors — a `scriptPath`
  outside what the session may read before the permission check ran; plugin
  commands declared in a marketplace entry could point outside the plugin
  directory; and project settings could enable detailed beta tracing or raw API
  body logging. Several settings-approval tightenings ship alongside
  (`ANTHROPIC_CUSTOM_HEADERS` setting credential/routing headers, sandbox-TLS
  and proxy-injection managed settings, sandbox output-file redirection).
- **Checked and clear — the project-settings `env` restriction.** *"Changed
  project-level `.claude/settings.json` `env` to no longer set
  `CLAUDE_CONFIG_DIR`, `CLAUDE_CODE_TMPDIR`, or `TMPDIR`/`TMP`/`TEMP`."* This is
  the one item in the release that could have silently broken this repo, since a
  project `env` block that stops taking effect fails quietly. It does not:
  `.claude/settings.json` and `beebox/.claude/settings.json` have empty
  `env` blocks, and `.claude/settings.local.json` sets only `PATH`, which is
  unaffected. Nothing in `bin/`, `.claude/` or `schedules/` sets any of the
  three restricted variables.
- **Runtime — the wedge worth knowing about.** *"Fixed conversations getting
  stuck on 'text content blocks must be non-empty' errors after a turn where the
  model produced only thinking."* A stuck conversation is a chat thread that
  fails every turn from then on, which in this product is boxholder-visible
  breakage rather than a transient error. Considered for act-now and **not**
  taken, on the same reasoning as the last turn's token-refresh fix: no
  occurrence has been observed here, and `0.3.251` was nine hours old. It
  arrives 2026-08-30 on the settled path. If a box chat thread starts failing
  every turn before then, this is the first thing to check.
- **Runtime — structurally possible, not reachable.** *"Fixed session
  transcripts being silently overwritten when a directory change relocated a
  session onto an existing same-ID transcript."* Silent transcript loss matters
  here because chat history *is* the transcript. `agent/index.ts:114` passes
  `cwd` per **invoke**, not per agent, so resuming one session under a different
  cwd is structurally allowed — and that is exactly the relocation this bug
  punishes. It is not reachable today: no caller anywhere in `beebox/src`
  passes `cwd` at all, so every invoke falls back to `boxRoot` and the value is
  constant for the life of a session. Worth remembering if a caller ever starts
  varying it.
- **Harness — worktree editing, again.** *"Fixed background sessions and their
  subagents being unable to edit files inside a git worktree they created with
  `git worktree add`."* Same family as v2.1.218's worktree git isolation, which
  broke `/finish` here for days. This repo is not exposed the same way — a
  session creates a worktree through the `WorktreeCreate` hook and
  `bin/workstreams create`, and the *new* session works in it rather than the
  creating one — but the pattern of worktree-scoped capability regressions
  landing without warning is now a three-release trend.
- **Additive for hooks:** new `PreModelSwitch` / `PostModelSwitch` hook events
  (block, confirm or annotate a model switch), and `SessionStart` resume hooks
  now receive session staleness and estimated re-cache cost. This repo's
  `SessionStart` hook (`.claude/hooks/session-start-registry.sh`) reads the
  fields it needs and ignores the rest, so the added input is harmless; the
  staleness signal is there if resume behavior ever needs tuning.
- **Also changed, worth knowing:** `CLAUDE_CODE_SUBAGENT_MODEL` now sets the
  *default* subagent model rather than overriding everything (an agent
  definition's `model:` and an explicit per-spawn model win) — nothing here sets
  it; per-model `/effort` defaults; the native binary is ~7.5 MB smaller; and
  `claude ultrareview` / `/ultrareview` now stop early when the cloud session
  fails to start instead of waiting the full 30 minutes.
- **Action:** Nothing to adjust. Settled path.
- **Sources:** [Claude Code 2.1.251](https://github.com/anthropics/claude-code/blob/v2.1.251/CHANGELOG.md#21251)

### 0.3.250 / Claude Code 2.1.250 — superseded; reviewed 2026-08-28 (the previous turn's obligation, discharged)

The last turn recorded these as **unreviewable** rather than reviewed: at that
point neither had a changelog section, a git tag or a GitHub release. Both have
since landed, and the answer is anticlimactic — **2.1.250 says only "Bug fixes
and reliability improvements"**, and the SDK's `0.3.250` says only "parity with
Claude Code v2.1.250". (`0.3.249` also now has a changelog section, for a
Claude Code 2.1.249 that was likewise never tagged; the SDK version itself was
never published to npm.)

So the release was genuinely opaque rather than merely undocumented-yet, and the
previous turn's byte-identical `sdk.d.ts` comparison against `0.3.248` remains
the only substantive thing known about it: no public type surface changed.
Nothing to assess on either channel. The obligation is discharged; no further
re-read is owed.

### 0.3.248 — superseded (published 2026-08-27T20:37Z)

- **Upstream:** One item: a per-server `timeout` for SDK-hosted MCP servers
  (`createSdkMcpServer({ timeout })`), overriding `MCP_TOOL_TIMEOUT` for that
  server's tool calls.
- **BeeBox applicability (runtime):** None. beebox calls
  `createSdkMcpServer` nowhere — it hosts no in-process MCP server, and
  `src/core/agent/run.ts` (moved to `beebox/src/core/agent/invoke/run.ts`) passes no `mcpServers`. The itemized SDK content is
  therefore empty for us, and everything that matters in this version is the
  Claude Code 2.1.248 it bundles, below.
- **Action:** Never installed on its own — it settled during a quiet upstream
  weekend, and by the time this monitor next bumped, `0.3.251` was the newest
  settled version. Its content (an MCP `timeout` option beebox does not use) is
  included in the current pin.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03248)

### Claude Code 2.1.248 — harness only (bundled by 0.3.248); one item wants the boxholder

~50 items. **Note the channel split before reading the rest**: harness fixes do
not arrive through this ledger's pin. The pin governs the CLI bundled for *box
agents*; the CLI the boxholder and every worker session run is a separately
installed Claude Code that auto-updates on its own schedule. At this turn that
installed CLI is **2.1.247** (`claude --version`), so everything below is fixed
upstream but **not yet present on this machine**.

- **`/ultrareview` was uploading credential-adjacent files, and this repo has
  some.** *"Fixed `/ultrareview` and locally seeded cloud sessions uploading
  uncommitted edits to `prod.env`-style and `*.tfvars` files, or to editor swap,
  temp, and backup copies of credential files (e.g. `key.pem.tmp`, `id_rsa.swo`);
  they now stay on your machine."* This repo carries exactly that shape of file:
  `beebox/.env` (gitignored, present) and `beebox/deploy/target.env`
  (gitignored via `deploy/.gitignore`). The upload went to the boxholder's own
  cloud session rather than anywhere public, so this is not a disclosure to a
  third party — but it is credentials leaving the machine, and the installed
  2.1.247 still has the behavior. The fix arrives when Claude Code
  auto-updates; until then it is worth not launching `/ultrareview` from a tree
  with uncommitted edits to those files. Reported to the boxholder this turn.
- **Token-refresh contention no longer bounces a session to the login screen.**
  *"Fixed being sent to the login screen when another Claude Code process held
  the token refresh lock while the session token had expired; the request now
  fails with a retryable error instead."* This machine routinely runs many
  Claude Code processes at once — worktree sessions, box agents, scheduled runs
  — so lock contention at expiry is ordinary here rather than exotic. The
  symptom is the nastiest kind to diagnose: a mid-run session appearing to have
  lost its credentials, which invites exactly the "fix the credentials" reflex
  that this repo's practice forbids. Considered for act-now and **not** taken:
  no occurrence has been observed here, the failure is transient and clears on
  a rerun, and `0.3.248` was under three hours old at this turn on a train that
  had just skipped `0.3.249`. The settling window is worth more than the fix is
  urgent.
- **The hourly prompt-cache miss.** *"Fixed a prompt-cache miss (and lost
  extended-thinking context) roughly once an hour in long sessions, caused by
  tool definitions being re-rendered after an OAuth token refresh."* Long
  sessions are the norm here (chat sessions, worker sessions, this monitor). The
  lost extended-thinking context is the part that matters more than the cost.
- **Worktree locking — the protection does not reach this repo's teardown.**
  *"Fixed a backgrounded worktree session losing its checkout: the background
  session now holds the worktree's lock while it runs, so cleanup and
  `git worktree remove` leave it alone."* That protection is enforced by
  `git worktree remove` refusing a locked worktree, and this repo never calls
  it: `wt_remove_now_locked` (`bin/lib/worktree-teardown.sh:592-601`) renames the
  directory into a trash dir and prunes the registration, deliberately, because
  the trash form survives being killed mid-delete. A `mv` does not consult the
  lock. What protects a live session here is `wt_other_agent_live`'s argv/cwd
  process inspection, which probably does catch the case upstream fixed — a
  background session's worker has its cwd inside the worktree — so this is
  hardening rather than a demonstrated defect, filed as
  `issues/closed/code-quality/2026-08-27-worktree-sweep-ignores-git-worktree-lock.md`.
- **`claude rm` and merged-but-unpushed branches.** *"Fixed `claude agents` and
  `claude rm` refusing to delete a session ('has commits that are not pushed
  anywhere') when its worktree branch was already merged into your checked-out
  default branch (e.g. local `main`) but not yet pushed."* This is precisely
  this repo's model: `bin/land` fast-forwards local `main` and nothing is ever
  pushed, so every finished worktree branch looked unpushed to that check.
- **Hook diagnostics.** Background sessions no longer wait silently when a
  `PermissionRequest` or `PreToolUse` hook prints an invalid answer (the
  `claude agents` row now names the hook and the schema error), and a stdout
  `{…}` object that isn't valid JSON is now reported as a hook error rather than
  silently treated as plain text. This repo's hooks print plain text or exit
  non-zero, so neither changes their meaning — but the third release running to
  improve hook and background-session failure visibility is a trend worth
  noticing, given how much of this repo's automation is hooks.
- **New capability, not adopted:** `--restricted` / `CLAUDE_CODE_RESTRICTED=1`
  strips command- and code-running tools plus `WebFetch`, confines file tools to
  the working directory, and **refuses `bypassPermissions`**. Box agents run
  `permissionMode: "bypassPermissions"` by design, so this is incompatible with
  the current agent model rather than an upgrade to it; it is the shape to
  remember if untrusted-content execution ever needs a sandboxed tier. Also
  added: `experimental.cacheTtl` in agent frontmatter (a per-agent prompt cache
  TTL), which `.claude/agents/` could use once cache behavior is worth tuning.
- **Free win:** the Workflow tool's description dropped from ~5.7k to ~1k
  tokens, with the authoring reference moved into a bundled skill — every
  session's prompt gets cheaper.
- **Not applicable, checked:** `/usage-credits` and the AWS-Marketplace
  Enterprise billing surface, server-managed settings diagnostics, gateway and
  `apiKeyHelper` sign-in fixes, self-hosted-runner labels, the Windows
  `claude agents` keyboard fixes, and the Claude Desktop/Cowork 30-day
  transcript-retention fix (that one governs desktop-written sessions;
  beebox reads SDK-written transcripts, though it is a reminder that
  transcript retention is upstream-controlled and chat history depends on it).
- **Action:** Nothing to adjust in the repo. One item reported to the boxholder;
  one issue filed.
- **Sources:** [Claude Code 2.1.248](https://github.com/anthropics/claude-code/blob/v2.1.248/CHANGELOG.md#21248)

### 0.3.247 — APPLIED 2026-08-28 (published 2026-08-26T18:05Z)

- **Upstream:** Two items. An optional `ambient` flag on `task_started`,
  `task_notification` and `background_tasks_changed` entries, "so hosts can
  exclude housekeeping tasks from activity indicators". And a fix: the
  `permissionMode` on per-turn `system/init` frames reported the mode at turn
  start rather than the live mode, so a mode switch right after submitting sent
  a stale value.
- **BeeBox applicability (runtime):** The `ambient` flag lands squarely on
  code beebox already wrote, and reading the shipped types rather than the
  changelog line is what made it assessable. Pulled `0.3.247`'s `sdk.d.ts`:
  `ambient` is documented as "true for housekeeping tasks the CLI does not
  surface as user work (**every `skip_transcript` task, plus auto-started
  live-update watchers**)", and `skip_transcript` is still present alongside it.
  So this is a **superset, not a rename** — nothing breaks, but
  `adaptTaskMessage` (`src/core/chat/session/messages.ts:126,148`) filters on
  `skip_transcript` alone, which means the watcher class reaches the chat
  transcript and the live task strip dressed as user work.
  Reading the same types surfaced a second thing the changelog does not mention:
  `background_tasks_changed`'s documentation now spells out that consumers
  needing only "is background work running" should replace their set with each
  payload rather than pairing edges, "so a missed bookend cannot wedge a stale
  running indicator". beebox's strip
  (`src/frontend/src/components/chat/background-tasks.ts`) pairs edges and
  consumes `background_tasks_changed` nowhere, so a dropped `settled` — a parked
  and resumed session, a CLI restart — leaves a task showing as running with no
  event able to clear it. Both are filed as one item:
  `issues/bugs/2026-08-26-chat-task-strip-edge-pairing-and-ambient.md`.
  The `permissionMode` fix does not apply: `src/core/agent/run.ts` (moved to `beebox/src/core/agent/invoke/run.ts`) sets
  `permissionMode: "bypassPermissions"` once and never switches mid-session.
- **BeeBox applicability (harness):** None from the SDK side.
- **Action:** Applied 2026-08-28 on the settled path (~54h old), the newest
  settled version — the deliberate take flagged two turns running, since
  `issues/bugs/2026-08-26-chat-task-strip-edge-pairing-and-ambient.md` needs
  `ambient`. That issue is no longer blocked on the pin.
  `pnpm -C beebox test`: **8,402 pass, 0 fail** (a 13-minute run against
  the usual 3-4, from machine contention rather than anything in the release).
  `sdk-steering-probe`: all four steering behaviors pass.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03247)

### Claude Code 2.1.247 — harness only (no SDK pin of its own; bundled by 0.3.247)

Note for future turns: 2.1.247's section was **not in `main`'s `CHANGELOG.md`**
at review time — `main` still started at 2.1.246. It was read from the tagged
`v2.1.247` copy instead
(`raw.githubusercontent.com/anthropics/claude-code/v2.1.247/CHANGELOG.md`). A
missing section on `main` is not evidence of an unitemized release; check the
tag before recording one as opaque.

~33 items. What touches this repo:

- **Two hook-output failure modes, both fixed.** *"Fixed a hook or background
  agent that printed megabytes of error output being able to overflow the
  conversation and wedge the session on 'Prompt is too long'"* and *"Fixed
  unbounded memory growth when a hook's or background task's output file could
  not be written; the file now notes where output was lost."* Every session here
  runs hooks that can fail loudly — `vibe-check lint --hook` on `Edit|Write`,
  `bbx validate --hook` from the `beebox-claude` plugin that box agents
  load, plus the SessionStart/SessionEnd/Worktree hooks. Checked how much they
  can actually emit: the shell hooks print single-line status messages, and the
  two validators print per-file diagnostics — a wall of ESLint errors is tens of
  KB, not the megabytes the overflow needs. So this is a real hazard class for
  this repo that this repo has not been observed to reach; welcome, not act-now.
- **Subagents no longer die on a first-call model 404.** They now fall back
  through the session's model chain, and the error handed to the parent includes
  error type, status, request id and model. This repo passes explicit model
  overrides when spinning up workers (`launch-worktree-session --model`), and
  beebox passes `model: normalizeModelId(...)` into `query()` — a typo or
  a retired id used to kill the subagent outright with little to go on.
- **Sonnet 5's default auto-compact window moves to its full 1M context**
  (~967K rather than ~934K). Long box agent sessions on Sonnet get slightly more
  room before compaction; the note matters mainly as the explanation if
  compaction timing looks different.
- **Checked and clear — `~/.claude/settings.json`.** *"Fixed the Bash sandbox's
  after-command cleanup deleting a dotfile-managed `~/.claude/settings.json`
  symlink (nix/home-manager, stow) when it is repointed outside the sandbox's
  writable area."* A settings-deleting bug is worth confirming rather than
  assuming: on this machine that path is a regular file (`-rw-------`), not a
  symlink, so the sandbox cleanup had nothing to unlink.
- **Checked and clear — `--agent`.** *"Fixed `/compact` and 'Summarize from
  here' in sessions started with `--agent` summarizing under the default system
  prompt instead of the conversation's own."* This looks like a direct hit and
  is not one: `--agent` in this repo is `bin/launch-worktree-session`'s and
  `bin/workstreams resume`'s **own** flag selecting the CLI (`claude` vs
  `codex`), never Claude Code's `--agent <name>`. No session here is started
  that way, so no worker session has been compacting under the wrong prompt.
- **Background sessions that lost their host.** *"Fixed a background session
  showing 'opening…' forever in `claude agents` after its terminal host process
  died; the row now fails within seconds with the reason, and Enter restarts
  it."* Alongside 2.1.246's 45-second startup fix, this is the second release in
  a row repairing background-session startup visibility — the failure shape that
  reads here as a scheduled run that simply never reported.
- **Not applicable, checked:** the MCP-failure disclosure improvement is scoped
  to Bedrock/Vertex/Foundry sessions and sessions with telemetry disabled —
  neither applies here (no telemetry-disabling env or setting in `bin/`,
  `.claude/`, or `deploy/`). Plugin marketplace hardening is for
  marketplace-installed plugins; beebox's is a local path plugin.
  Terminal-hyperlink hardening, Zed `/terminal-setup`, Cyrillic Ctrl shortcuts,
  mouse-report escapes and the arrow-key/Enter race are all interactive-terminal
  concerns no headless session touches.
- **New surface worth knowing:** the `SendFeedback` tool, which lets Claude
  draft a feedback report for review at `/feedback` (disable via the
  `feedbackDrafts` setting). It is draft-only and human-gated, so a box agent
  cannot send anything, but it is a new tool present in every session.
- **Action:** Nothing to adjust. Arrives with `0.3.247`.
- **Sources:** [Claude Code 2.1.247](https://github.com/anthropics/claude-code/blob/v2.1.247/CHANGELOG.md#21247)

### 0.3.246 — APPLIED 2026-08-27 (published 2026-08-25T19:15Z)

- **Upstream:** Four additions, no fixes. Optional `user_message_uuid` on error
  result messages and on the first assistant message or `stream_event` of each
  turn, linking a reply or failure back to the user message that triggered it.
  `modelUsage[*].costBasis` (`'list' | 'managed' | 'unknown'`) reporting which
  price table `costUSD` came from. `modelPricing` in the `managedSettings`
  option. And `perTaskStopAffordance`: with it set, `interrupt()` aborts only
  the current turn and leaves background agents and workflows running;
  without it — and always for one-shot string prompts — they stop with it.
- **BeeBox applicability (runtime):** `perTaskStopAffordance` is the one
  that matters. beebox calls `interrupt()` on the chat stop path
  (`src/core/chat/session/index.ts:374` (moved to `beebox/src/core/chat/session/run/core.ts`), via
  `webapp/trpc/routers/chat-control-procedures.ts:212`), in
  `services/claude-chat.ts:273`, and in the field-test operator turns — all of
  which today mean "stop the background subagents too". Whether the chat stop
  button should keep that meaning is a real product question, not a flag flip,
  so it is filed as a decision rather than acted on:
  `issues/decisions/2026-08-25-chat-stop-and-background-subagents.md`.
  `user_message_uuid` is worth remembering next to the chat session's own uuid
  reconciliation (`src/core/chat/session/transcript-sync.ts` (moved to `beebox/src/core/chat/session/run/transcript-sync.ts`),
  `accepted-messages.ts`), which correlates by hand today; no work filed yet
  because the field only appears on the live stream and the reconciliation
  reads the on-disk transcript. `costBasis` and `modelPricing` are additive:
  beebox budgets with `maxBudgetUsd` but reads no cost fields, and sets
  no managed settings.
- **BeeBox applicability (harness):** None. `perTaskStopAffordance` is an
  SDK option; worker sessions are unaffected.
- **Action:** Applied 2026-08-27 on the settled path (~52h old), the newest
  settled version. `pnpm -C beebox test`: **8,386 pass, 0 fail**.
  `sdk-steering-probe`: all four steering behaviors pass. This is the pin that
  makes `perTaskStopAffordance` available, so the chat-stop decision issue is no
  longer blocked on the pin.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03246)

### Claude Code 2.1.246 — harness only (no SDK pin; 0.3.246 does not claim parity with it)

The largest itemized Claude Code release this ledger has seen, ~55 entries.
Almost all of it is interactive-UI polish that no worker session or box agent
touches. What is actually relevant here, in order:

- **Background sessions now open on a slept or slow machine.** *"Fixed
  background sessions failing to open after 45 seconds when Claude Code's
  starting directory had been deleted, the machine had slept, or the host is
  slow to start processes."* This is the schedule runner's exact environment —
  a laptop that sleeps, running scheduled sessions, in worktrees that get
  created and removed. A 45-second startup failure here reads as a bailed run
  with no explanation, which is the least diagnosable failure this repo has.
  The same release also fixes background sessions failing with
  `EACCES` when another Claude Code process is re-installing the npm package at
  that moment — plausible on a machine where several worktree sessions and a
  scheduled run overlap — and, on macOS, headless sessions leaving stale
  entries in `~/.claude/sessions` after an unclean exit.
- **Worktree deletion, checked and clear.** *"Fixed the background retention
  sweep removing git worktrees under `.claude/worktrees/` that you created
  yourself when an old background-session record pointed at them."* A
  worktree-destroying bug is worth checking rather than assuming: this repo is
  **not** exposed. `.claude/hooks/worktree-create.sh` deliberately does not
  forward Claude Code's proposed `<repo>/.claude/worktrees/<name>` path — it
  hands creation to `bin/workstreams create`, which places worktrees as
  siblings of the monorepo (`~/src/beebox-worktrees/`, `~/src/box-worktrees/`)
  because beebox's `file:../personal-vibe-check` dep only resolves there.
  No repo worktree has ever lived under the swept directory.
- **Bash permission checks on malformed commands.** *"Fixed Bash permission
  checks to always require approval for malformed commands with a dangling `&&`
  or `||` operator."* A permission-bypass class fix; it tightens, so nothing to
  adjust. Related: the release adds a startup warning for allow rules with a
  wildcard **before** the subcommand (`Bash(git * main)`). Checked the rules
  worker sessions actually run under — this repo's `.claude/settings.json` has
  no `permissions` block at all, and every user-level Bash rule is the ordinary
  `Bash(cmd:*)` trailing-wildcard form (`Bash(git mv:*)`, `Bash(node -e:*)`).
  No rule matches the warned shape, so no new startup noise and no rule that
  was quietly broader than it looked.
- **Non-interactive turns no longer die mid-stream.** *"Improved non-interactive
  sessions (`-p`, SDK, cloud sessions) to automatically continue a response cut
  off mid-stream by a server error, connection loss, or stall instead of ending
  with an error."* Directly relevant to every box agent turn and chat turn, both
  of which run through the SDK. Expect fewer spurious `is_error` turns of the
  kind `src/core/chat/session/messages.ts` logs. It also means a turn can now
  consume more wall-clock and more of its `maxTurns` budget before giving up;
  nothing to change, but it is the explanation to reach for if turn durations
  drift upward after this reaches the pin.
- **Concurrent launches from several worktrees.** *"Fixed `/ultrareview` runs
  and cloud sessions launched at the same time from one repository (e.g. from
  several worktrees) sometimes starting with another launch's uncommitted
  changes."* This repo runs many worktrees at once against one repository, so
  the shape is familiar, but the bug is confined to `/ultrareview` and cloud
  sessions — the cross-model review this repo actually runs is local Codex, and
  `/ultrareview` is boxholder-triggered and rare. Worth knowing that
  simultaneous launches were mixing trees; nothing to fix here.
- **Memory:** *"Fixed memory growing with session length in the fullscreen and
  Ctrl+O transcript views."* Interactive views only — the boxholder's own
  sessions benefit, box agents never render them. Likewise *"Fixed the Write
  tool reporting 'Out of memory' or freezing for a long time after overwriting
  a very large existing file"*, which box agents could in principle hit when
  rewriting a large card, though nothing has reported it.
- **Not applicable, checked:** the third-party-gateway credential leak fix
  (telemetry carrying the `ANTHROPIC_BASE_URL` API key) and the resumed-session
  400 on proxy-written tool blocks both need a third-party endpoint, which this
  repo does not use. The plugin fixes (duplicate SHA cache dirs, doubled
  `<plugin>:` skill names, `skills/*/SKILL.md` skills reporting 0,
  `${CLAUDE_PLUGIN_ROOT}` unresolved in hook errors) look aimed at
  `beebox/plugins/beebox-claude`, which box agents load as a local
  plugin from `run.ts` — but that plugin ships hooks only, no skills, and its
  `hooks.json` uses no `${CLAUDE_PLUGIN_ROOT}`, so none of them bite.
- **Action:** Nothing to adjust. The background-session and non-interactive
  continuation fixes are improvements this repo wants; they arrive with a
  future pin.
- **Sources:** [Claude Code 2.1.246](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21246)

### 0.3.245 — superseded (parity with Claude Code 2.1.245)

- **Upstream:** SDK says only "parity with Claude Code v2.1.245". 2.1.245 is a
  single-line release: *"Fixed a crash on startup on Linux distributions that
  ship glibc 2.44 (for example Arch Linux, CachyOS and Fedora Rawhide)."*
- **BeeBox applicability:** None on either channel. The boxholder's
  machine is macOS and the prod server is Debian-family, well below glibc 2.44.
  Recorded so the parity line is not mistaken for something unread.
- **Action:** Never installed on its own — `0.3.246` settled first and the
  updater takes the newest settled version. Its content (a Linux glibc 2.44
  startup fix, irrelevant here) is included in the current pin.
- **Sources:** [Claude Code 2.1.245](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21245)

### 0.3.244 — never published

The SDK changelog carries a `0.3.244` section ("parity with Claude Code
v2.1.244"), but npm has no such version — `npm view … time` skips straight from
`0.3.243` to `0.3.245`. Claude Code's changelog likewise jumps 2.1.243 → 2.1.245.
Both were pulled before or shortly after publish. Nothing to review, and
`update-agent-sdk` reads the registry rather than the changelog, so it will
never try to install it. Noted only so a future turn does not go looking for a
missing version.

### 0.3.243 — APPLIED 2026-08-26 (published 2026-08-24T23:07Z)

- **Upstream:** Four itemized changes plus parity with 2.1.243. Optional
  `queued_turn_count` on result messages (how many queued user sends were still
  pending when the result was produced). Fixed `mcp_status` reporting a remote
  MCP server as connected after its connection dropped — it now reports pending
  while reconnecting, then connected or failed. Fixed managed `disableAllHooks`
  also disabling hook callbacks registered through the `hooks` option; those now
  keep running, matching `allowManagedHooksOnly`. And a shape change: Read tool
  PDF results now deliver the `document` block (or page `image` blocks for
  `pages` reads) **inside** the `tool_result` content instead of as a separate
  `user` message after it.
- **BeeBox applicability (runtime):** This is the batch's only release
  that touches shapes beebox parses.
  - *PDF result shape.* Boxes hold PDF cards (the `document` → `pdf` card-type
    migration is in `src/core/migrations.ts`), so box agents do read PDFs.
    `src/core/agent/render.ts` (moved to `beebox/src/core/agent/invoke/render.ts`) renders user messages by walking only
    `tool_result` blocks, and `extractToolResultText` keeps only `text` items —
    so before this change a PDF's trailing `document` user-message rendered as
    nothing, and after it the block rides inside a `tool_result` whose text
    parts are empty, rendering as `↳ (no content)`. Cosmetic either way, no
    crash, no type error; recorded because "a tool result that used to print
    nothing now prints `(no content)`" is exactly the kind of diff that gets
    misread as a regression.
  - *`disableAllHooks`.* beebox registers `gitMvNudgeHook` through the
    `hooks` option in `src/core/agent/run.ts` (moved to `beebox/src/core/agent/invoke/run.ts`) and a `PostToolUse` validator
    through its local plugin. The fix only matters where a **managed** settings
    source sets `disableAllHooks`; neither this machine nor the prod box does,
    so nothing was silently off. Worth keeping in mind if managed settings ever
    arrive — the failure mode was silent hook loss.
  - *MCP reconnect.* `run.ts` passes no `mcpServers`, but `settingSources`
    defaults to `["user", "project"]`, so user-level MCP servers do load into
    box agent sessions. A server that dropped previously stayed reported as
    connected forever; now it reconnects or fails visibly. Correctness, arrives
    with the pin, no code change.
  - `queued_turn_count` is additive; the chat session tracks its own queue.
- **BeeBox applicability (harness):** 2.1.243 itself is mostly
  configuration and `/usage` surface — a Loops breakdown in `/usage`, a
  `modelPicker` setting, `promptCacheTtl`/`subagentPromptCacheTtl` (explicitly
  for API-key and cloud-provider users, which this account is not), a
  `modelPricing` managed setting, Console keyless sign-in, `/status` additions,
  and the model each subagent ran on now shown in `/tasks`. The one worth
  noting: *"Fixed remote MCP servers in non-interactive (`-p`) and SDK sessions
  never recovering after a dropped connection"* — the harness-side half of the
  SDK's `mcp_status` fix, and it applies to scheduled runs, which are exactly
  the long-lived non-interactive sessions where a connection has time to drop.
- **Action:** Applied 2026-08-26 on the settled path (~48h old) — the newest
  version past the window, ahead of the equally-settled `0.3.242`.
  `pnpm -C beebox test`: **8,235 pass, 0 fail** — the 27 webapp failures
  recorded against the `0.3.241` bump were pre-existing and have since been
  fixed on `main`. `sdk-steering-probe`: all four steering behaviors pass.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03243), [Claude Code 2.1.243](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21243)

### 0.3.242 — superseded, nothing relevant (parity with Claude Code 2.1.242)

- **Upstream:** SDK says only "parity with Claude Code v2.1.242", and **2.1.242
  has no changelog section at all** — Claude Code's changelog jumps 2.1.243 →
  2.1.241. So this is a published version whose contents are not documented
  anywhere, the third such pin in a short run (2.1.240 and 2.1.241 both said
  only "bug fixes and reliability improvements").
- **BeeBox applicability:** Nothing assessable on either channel.
- **Action:** Never installed on its own — `0.3.243` settled in the same turn
  and the updater takes the newest settled version, so the pin stepped straight
  over it. Its (undocumented) contents are included in the current pin.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03242)

### 0.3.241 — APPLIED 2026-08-25 (parity with Claude Code 2.1.241)

- **Upstream:** SDK entry is only "Updated to parity with Claude Code v2.1.241",
  and 2.1.241 itself says only "Bug fixes and reliability improvements" — nothing
  itemized to assess. This is the second consecutive opaque Claude Code release
  (2.1.240 said the same), so two pins in a row carry changes this ledger cannot
  characterize. Not a concern by itself; noted because a run of unitemized
  releases is exactly when a harness change like v2.1.218's worktree isolation
  could pass through unremarked, and the only defense is noticing behavior
  afterward rather than reading about it first.
- **BeeBox applicability:** Nothing assessable on either channel.
- **Action:** Applied 2026-08-25 on the settled path (~71h old) — it was the
  only version past the two-day window. `pnpm -C beebox test`: 7,866 pass,
  27 fail, all 27 in `test/webapp/login-redirect.doctest.md` (moved to `beebox/test/webapp/base-prefix.login-redirect.test.ts`) and
  `test/webapp/mobile-spa-fallback.doctest.md` (moved to `beebox/test/webapp/server-root.spa-fallback.test.ts`) and **pre-existing** — confirmed
  by re-running both files at the previous `0.3.240` pin, where they fail
  identically. They exercise `src/webapp/base-prefix.ts`, which imports nothing
  from the SDK. `sdk-steering-probe`: all four steering behaviors pass.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03241), [Claude Code 2.1.241](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21241)

### Live bug found while reviewing 2.1.239 — `encodeProjectDir` no longer matches Claude Code (FILED 2026-08-25 as `issues/closed/bugs/2026-08-25-encode-project-dir-underscore-mismatch.md`; re-verified still live at that date)

Claude Code 2.1.239 lists: *"Fixed `claude -c`/resume picking up sessions from a
different directory whose path differed only by characters like `_`, `-`, or
`.`"*. That is exactly the collision beebox's own code documents, so the
on-disk encoding was checked rather than assumed — and **beebox's encoder
is wrong today, independent of any release in this ledger.**

`encodeProjectDir` (`beebox/src/core/chat/session/transcript-paths.ts`)
collapses *every* non-alphanumeric character to `-`:

    return cwd.replace(/[^\dA-Za-z]/g, "-");

with a comment asserting that "paths with `_`, `.`, spaces, etc. all collapse to
the same shape." **Claude Code does not do that — it preserves `_` and `.`.**
Verified against the real store: for the box path
`~/src/box-worktrees/tool_arg_preview/test1`, the directory
Claude Code actually created keeps the underscores, while the name
`encodeProjectDir` computes does not exist on disk at all. 27 of the 5,343
project directories on this machine contain a character beebox would have
collapsed, and the oldest dates to 2026-05-12 — so this is long-standing, not a
regression introduced by 2.1.239 or by any bump this ledger has made.

**Impact:** session discovery silently misses for any box or worktree whose path
contains `_` or `.`. `getSessionLogPath` resolves to a directory that does not
exist, and `history.ts`'s candidate enumeration is built from the same encoder,
so a chat in such a box would find no transcripts rather than fail loudly. Boxes
under plain `~/src/boxes/<name>/content` are unaffected; the exposure is
underscore- or dot-named worktrees (`box-worktrees/tool_arg_preview/test1` is a
real example on this machine) and any `*.moved-to` box directory.

**Not fixed here.** This monitor's commit scope is the ledger, the pin, and the
lockfile; changing `transcript-paths.ts` is application work that wants its own
change and its own test. Recorded as durable evidence, which is what this file
is for. **Status 2026-08-24: still unfixed and unfiled** — `transcript-paths.ts` still
carries the collapsing regex at line 28, last changed 2026-08-20 (before this
was found), and no issue for it exists under `issues/bugs/`. Re-checked each
turn until it moves.

**Prior art worth reading before fixing this.**
`issues/closed/bugs/2026-07-11-pre-v2-session-resume-broken.md` records the same
class of failure from the other direction: *"Pre-v2-migration chat sessions are
unresumable on prod (project-dir hash changed with `content/`); schedule-fire
responses into them vanish silently."* It was closed `wontfix` for the
data-repair half, with the delivery-loss half fixed separately by falling back
to a fresh session. Two things carry over. First, this repo has already been
bitten once by the project-dir name changing underneath it, so the encoder is a
known-fragile joint rather than a novel suspicion. Second, and more useful: the
observed symptom there was **silent** — responses vanishing rather than an
error — which is exactly what the `_`/`.` mismatch would produce today. Whoever
fixes the encoder should check whether the same fresh-session fallback already
masks this one in the schedule-fire path, because if it does, the bug can be
live in production without ever surfacing a failure. The fix is presumably to stop collapsing `_` and `.` — but the exact
upstream rule should be derived from observed directory names rather than
guessed, and 2.1.239 may have just changed the disambiguation behavior on top
of it, so whoever picks this up should re-derive the encoding against a current
CLI before editing.

### 0.3.240 — applied (parity with Claude Code 2.1.240)

- **Upstream:** SDK entry is only "Updated to parity with Claude Code v2.1.240",
  and 2.1.240 itself says only "Bug fixes and reliability improvements" — nothing
  itemized to assess on either channel.
- **Action:** Published 2026-08-22T13:07Z. Applied 2026-08-24 via
  `pnpm update-agent-sdk` at ~51h as the newest settled version, carrying
  `0.3.239` in with it. Verified: typecheck clean, `pnpm -C beebox test`
  7848/7848 pass, and `scripts/sdk-steering-probe.ts` (moved to `beebox/src/scripts/sdk-steering-probe.ts`) holds all four steering
  behaviors.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03240), [Claude Code 2.1.240](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21240)

### 0.3.239 — applied

- **Upstream (SDK):** `total_cost_usd` / `modelUsage.costUSD` now include the
  1.1× US-only-inference (data residency) multiplier when the response reports
  `inference_geo: "us"`. A result held back for background subagents in one-shot
  mode now reports `total_cost_usd`, `duration_api_ms` and `modelUsage` as of its
  release rather than the turn-end snapshot. Fixed
  `SYSTEM_PROMPT_DYNAMIC_BOUNDARY` in an array `systemPrompt` being sent as
  literal text on Bedrock/Vertex/Foundry/gateway providers. A repeated
  `initialize` on a running process is now followed by a
  `background_tasks_changed` snapshot.
- **BeeBox applicability (runtime):**
  - **Both cost changes land on a value beebox records.**
    `scan-vision-claude/core.ts` reads `result.total_cost_usd` per scan batch (and
    `toBatchUsage` reads `result.usage`). The 1.1× data-residency multiplier
    makes that figure larger but *more accurate* where it applies; the
    one-shot/background-subagent change makes it correct as of release rather
    than a turn-end snapshot. Neither breaks anything — but any comparison of
    scan costs recorded across this pin boundary is apples-to-oranges, which is
    worth knowing before reading a cost trend as a regression.
  - `SYSTEM_PROMPT_DYNAMIC_BOUNDARY`: inert. BeeBox passes
    `systemPrompt: { type: "preset", preset: "claude_code", append: … }`
    (`src/core/agent/run.ts` (moved to `beebox/src/core/agent/invoke/run.ts`)), not an array, and talks to the Anthropic API
    directly rather than through Bedrock/Vertex/Foundry/a gateway.
  - The `background_tasks_changed`-after-repeated-`initialize` item continues the
    thread from `0.3.238`: it further confirms the SDK expects hosts that
    re-`initialize` a running process. BeeBox still is not one — its warm
    pool hands the already-initialized `Query` to `buildRunFromQuery` — so both
    items remain inert here for the same reason.
- **BeeBox applicability (harness):**
  - `Fixed WebFetch retaining expired page content in memory for the whole
    session instead of the intended 15 minutes` — a real memory fix in a tool
    box agents can use, and resident box sessions are exactly where per-session
    retention accumulates. Not act-now: beebox fetches most external
    content server-side through its own connectors (`article-fetcher`,
    `feed-fetcher`) rather than the agent's WebFetch tool, so agent WebFetch use
    is incidental, and the fix arrives with the next settled bump anyway.
  - Checked and clear: this repo has no `.worktreeinclude`, so the `**/`
    pattern fix does not apply, and no `.md` under `.claude/` or
    `beebox/plugins/` starts with a UTF-8 BOM, so the silently-ignored
    agents/skills/commands fix has nothing to repair here.
  - `Fixed /resume in all-projects mode telling you to cd into a deleted
    directory (e.g. a removed worktree)` — this repo removes worktrees
    routinely, so the improvement is welcome; nothing to change.
  - Not applicable: the Bedrock/Vertex/proxy fixes, cloud-session plugin sync,
    Alpine/musl add-ons, and the JetBrains and terminal-rendering items.
- **Action:** Published 2026-08-21T17:23Z. Applied 2026-08-24, carried in by the
  settled bump to `0.3.240`. Both cost-accounting changes are therefore live:
  scan-vision `total_cost_usd` figures recorded from this pin forward are not
  comparable with earlier ones.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03239), [Claude Code 2.1.239](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21239)

### Cadence note — the fixed check hour costs a day per release

Three turns running, the newest release has been 2–3 hours short of the 48h
window at check time: `0.3.234` at ~46h on 08-19, `0.3.235` at ~46h on 08-20,
`0.3.236` at ~45h on 08-21. The cause is structural, not upstream flakiness —
this monitor runs at a fixed hour (~16:04Z) and the SDK has been publishing at
roughly 18:00–19:00Z, so a release is always ~2h shy on its second morning and
gets taken on its third. The effect is a consistent one-day lag between "settled"
and "applied", not a correctness problem: nothing act-now has been delayed by it,
since an act-now finding bypasses the window entirely. Recorded so the pattern
reads as a known property of the schedule rather than a series of coincidences.
Moving the run ~3h later, or treating the window as 45h, would close it.

### 0.3.238 — applied

- **Upstream (SDK):** Added `is_backgrounded` and `spawn_depth` to
  `task_started` events for subagent tasks (`is_backgrounded` also on background
  Bash tasks). Added `suppressOriginalPrompt` to `UserPromptExpansion` hook
  output. Added a `command_lifecycle` state `refused` for cross-session peer
  messages a receive-side policy declines. **Fixed SDK hook callbacks silently
  not applying after a host re-sends `initialize` to an already-running CLI**;
  the response now reports `hooks_applied`. Fixed
  `CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION` near-limit behavior. Changed
  `vcs_state_changed` push events to emit one event per pushed branch.
- **BeeBox applicability (runtime):**
  - **The hook-callbacks-after-re-`initialize` fix is the one worth thinking
    about, and it looks inert here — but the reasoning is worth writing down
    because the blast radius would be large if wrong.** BeeBox registers
    hooks on every query: `PreToolUse: [gitMvNudgeHook()]` plus the local
    harness plugin in `src/services/claude-chat/core.ts`, and
    `PreToolUse`/`PostToolUse` (git-mv nudge + card validator) in
    `src/core/agent/run.ts` (moved to `beebox/src/core/agent/invoke/run.ts`). It also runs a warm-subprocess pool — `startup({
    options: queryOptions })` spawns and initializes a CLI ahead of time, and
    `warmCompatible`/`warmSlotKey` decide whether a later `start()` may consume
    that slot. Crucially, the consuming path hands the **already-initialized
    `Query` straight to `buildRunFromQuery`**; beebox never re-sends
    `initialize` with a fresh options object to a running CLI, and
    `warmCompatible` exists precisely so a slot is only reused when its baked
    options already match. So the host-side pattern the fix describes is not one
    beebox performs. **If that inference is wrong** — i.e. if the SDK's own
    warm-start path re-initializes internally — the symptom would be the git-mv
    `PreToolUse` nudge and the card-validator `PostToolUse` hook silently not
    firing on warm-started chats, which is exactly the kind of failure that
    leaves no trace. The new `hooks_applied` field in the initialize response is
    the thing that would make it observable; worth wiring into a chat-backend
    assertion if hook silence is ever suspected.
  - `is_backgrounded` / `spawn_depth` on `task_started` are additive on a shape
    beebox already adapts — `adaptTaskMessage`
    (`src/core/chat/session/messages.ts`) normalizes `task_started` into the
    wire `task` message, switching on `subtype` with an `assertNever`
    terminator, so new *fields* pass through harmlessly. A genuine UI
    opportunity: the chat companion pane could distinguish a backgrounded
    subagent from a foreground one, and show nesting depth.
  - Inert: `suppressOriginalPrompt` (beebox registers no
    `UserPromptExpansion` hook), `command_lifecycle: refused` (no cross-session
    messaging), `vcs_state_changed` per-branch push events (still unconsumed
    anywhere in `src/`), and the prompt-suggestion env var (unused).
- **BeeBox applicability (harness):**
  - **`Fixed unbounded memory growth in long interactive sessions: subagent tool
    results are now released once they leave the recent display window`** — the
    headline memory item, but it is scoped to *interactive* sessions and a
    *display* window, i.e. renderer retention, so it should not touch headless
    box agents. It does apply to the boxholder's own long sessions and to
    worker sessions. Noted rather than dismissed because this repo has prior
    heap-OOM history in prod; if resident memory ever regresses, confirm whether
    the release applies to SDK mode before ruling it in.
  - `Fixed leftover /tmp/claude-*-cwd files when a Bash command is killed, times
    out, or is interrupted` — small, but box agents run many Bash commands that
    get killed or time out, so the leak accumulates steadily on a long-lived
    deployment. Worth knowing when auditing temp-file growth.
  - `Fixed worktree-isolation Bash refusals telling you to remove a redirect
    when the command had none` — message quality only, but it confirms
    worktree-isolation refusals (the v2.1.218 mechanism that broke `/finish`)
    remain live and are still being tuned. Nothing to change.
  - Not applicable: plugin-marketplace `headersHelper` (this monorepo ships
    plugins from local paths, not url marketplaces), all `self-hosted-runner`
    flags, the MCP `server/discover` ordering fix (no MCP servers configured),
    and the Remote Control and cross-session messaging fixes.
- **Action:** Published 2026-08-20T18:02Z. Applied 2026-08-23 via
  `pnpm update-agent-sdk` at ~70h as the newest settled version. Verified:
  typecheck clean, `pnpm -C beebox test` 7529/7529 pass, and
  `scripts/sdk-steering-probe.ts` (moved to `beebox/src/scripts/sdk-steering-probe.ts`) holds all four steering behaviors. The
  hook-callbacks-after-re-`initialize` fix analyzed above is therefore now live
  at the pin — no behavior change was observed, consistent with the conclusion
  that beebox never performs that re-initialize.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03238), [Claude Code 2.1.238](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21238)

### 0.3.237 — applied (parity with Claude Code 2.1.237)

- **Upstream:** The SDK entry is only "Updated to parity with Claude Code
  v2.1.237". Claude Code 2.1.237 is two items: prompt caching fixed for sessions
  using an LLM gateway or custom base URL, and a new built-in "Concise" output
  style that leads with results and skips preamble.
- **BeeBox applicability:** Nothing on either channel. BeeBox talks
  to the Anthropic API directly, with no gateway or custom base URL, so the
  caching fix does not apply; the output style is an interactive `/config`
  preference with no SDK or repo surface. **Published 2026-08-19T23:58Z, only
  ~5h after `0.3.236`** — a fast-follow worth noting mainly because a same-day
  successor is usually a hotfix, but 2.1.237 reads as ordinary work rather than
  a repair of anything in `0.3.236`.
- **Action:** Applied 2026-08-22 via `pnpm update-agent-sdk` at ~64h as the
  newest settled version, carrying `0.3.236` in with it. Verified: typecheck
  clean, `pnpm -C beebox test` 7496/7496 pass, and
  `scripts/sdk-steering-probe.ts` (moved to `beebox/src/scripts/sdk-steering-probe.ts`) holds all four steering behaviors.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03237), [Claude Code 2.1.237](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21237)

### 0.3.236 — applied

- **Upstream (SDK):** One real API item: `PostToolUse` hooks can return
  `hookSpecificOutput.classifierContext`, a short host-asserted note about a tool
  call's result that the auto mode permission classifier reads alongside that
  result. The bundled Claude Code 2.1.236 is large; its relevant items are below.
- **BeeBox applicability (runtime):**
  - **`classifierContext` lands on a shape beebox already builds.**
    `src/core/sdk-hooks.ts` returns `hookSpecificOutput` with
    `hookEventName: "PostToolUse"` today (the card-validator hook, registered in
    `buildQueryOptions` alongside the git-mv nudge). So this is a one-field
    addition to an object beebox already constructs, not new plumbing.
    It is **inert at present** — the field feeds the auto mode permission
    classifier, and every beebox query runs `permissionMode:
    "bypassPermissions"`, where no classification happens. Recorded as a genuine
    opportunity rather than a change: if beebox ever runs box agents under
    auto mode, the card validator could assert *why* a card write was
    invalid/valid straight into the classifier's view.
  - **`SIGTERM in print/SDK mode no longer records an interrupted turn or
    synthetic tool denials before exiting` (2.1.236) — the most beebox-
    shaped item in this batch.** SIGTERM to an SDK session is routine here, not
    exceptional: `src/core/agent/stream.ts:66` (moved to `beebox/src/core/agent/invoke/stream.ts`) documents the SDK transport
    SIGTERMing the CLI with a SIGKILL fallback, `bbx serve` forwards SIGTERM
    (`src/cli/commands/serve.ts:162`), `bbx hub` idle-collects children, and the
    dev router stops worktrees after five minutes. Pre-fix, each of those wrote
    an interrupted turn plus synthetic tool denials into the transcript — and
    beebox *reads* those transcripts (`src/cli/lib/session-entry.ts`
    grafts `tool_result` blocks onto their `tool_use`, and sessions resume from
    them). So this is a real correctness improvement to transcript fidelity.
    **Not marked act-now**: the damage is polluted transcript content, not a
    hang, crash, or leak, and `0.3.236` settles within a day. If a resumed box
    agent is ever seen reacting to tool denials that never happened, this is the
    cause.
  - Two fixes in 2.1.236 repair regressions that are **live at the current
    pin**, both dating to 2.1.229 (bundled in `0.3.229`, applied here 2026-08-15):
    clipboard copy, background housekeeping, background sessions, and local MCP
    logs breaking after a session's working directory is removed; and skills
    hot-reload in SDK sessions erroring on every skills change after the
    session's cwd was deleted. BeeBox deletes box directories out from
    under sessions in exactly one place — worktree teardown removing the cloned
    box (`bin/lib/worktree-teardown.sh`, `bin/worktrees sweep`) — so the
    exposure is dev-environment only; prod box directories are not deleted.
  - Not applicable: the `ANTHROPIC_DEFAULT_MODEL` env var (beebox sets
    `model` explicitly per run via `normalizeModelId`), `notify_when_idle` on
    cross-session `SendMessage` (unused), the macOS sandbox wildcard read-deny
    precedence fix (no sandbox rules configured), and the WSL/`powershell.exe`
    subprocess fix (a 2.1.234 regression, Windows-only).
- **BeeBox applicability (harness):** Mostly TUI. Worth knowing:
  auto mode now sets aside `Monitor` allow rules so Monitor commands are
  reviewed like Bash; the auto mode git-status check can no longer be fooled by
  `status.showUntrackedFiles=no` into reporting a clean tree; a slash-command
  typo now reports instead of running the closest fuzzy match; and session
  recaps are capped at 400 characters. None requires a repo change.
- **Action:** Published 2026-08-19T18:49Z. Applied 2026-08-22, carried in by the
  settled bump to `0.3.237`. The `classifierContext` opportunity and the SIGTERM
  transcript-fidelity fix noted above are therefore now live at the pin.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03236), [Claude Code 2.1.236](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21236)

### 0.3.235 — applied (parity content from Claude Code 2.1.235)

- **Upstream:** The SDK entry is only "Updated to parity with Claude Code
  v2.1.235". That release is mostly terminal-UI and interactive polish; the
  items with any bearing here are an optional `spellcheck` setting, a fix for
  whole-prompt-cache invalidation when a language server disconnects or
  reconnects mid-session, a fix for Shift+Tab in the permission prompt's comment
  field approving the edit and granting session-wide edit permission instead of
  closing the field, a fix for the Agent tool advertising a general-purpose
  default in sessions where that agent is unavailable (an omitted
  `subagent_type` now errors with the available agents listed), permission
  dialogs whose display text and "don't ask again" scope now always match what a
  grant would cover (with "don't ask again" withheld when contents cannot be
  fully displayed), reduced memory and CPU while cloud sessions such as
  `/ultrareview` run in the background, and an embedded-`grep` improvement in
  native macOS/Linux builds where pathological patterns now fail fast instead of
  exhausting memory.
- **BeeBox applicability (runtime):** Nothing act-now. The
  `subagent_type` fix is inert — beebox defines no custom agents for box
  sessions (no `agents/` in `beebox/templates`, and no `subagent_type` or
  `agentType` anywhere in `src/`), so box agents get the default agent set. The
  cache-invalidation fix needs a language server, which headless box agents do
  not run.
  - **The embedded-`grep` memory improvement is the one item to keep in view.**
    Box agents use Grep constantly over box content, prod runs Linux, and the
    fix is specifically "fail fast instead of exhausting memory" on pathological
    patterns — a memory characteristic in a tool on beebox's hot path.
    It is deliberately **not** marked act-now: the trigger is a pathological
    regex the model would have to emit, so reachability is speculative rather
    than demonstrated, which is the same bar applied to 0.3.229's file-watcher
    handle leak and 2.1.229's whitespace-only 400. With `0.3.234`/`0.3.235` both
    settling within a day, waiting costs one turn. If a box agent is ever seen
    dying on memory during a search, start here.
- **BeeBox applicability (harness):** Two permission-dialog fixes are
  worth noting for the boxholder's own interactive sessions, since both prevent
  granting *more* than intended: Shift+Tab in the comment field no longer
  silently grants session-wide edit permission, and "don't ask again" is now
  withheld when the contents behind it cannot be fully displayed. Worker
  sessions are unaffected — they run `--dangerously-skip-permissions`, so no
  prompt appears. The background-cloud-session memory/CPU improvement applies to
  this repo's `/code-review ultra` usage. The `subagent_type` error-listing fix
  lands on the dev repo's custom `.claude/agents/finish.md`, making an
  unavailable-agent spawn fail legibly instead of silently defaulting.
- **Action:** Published 2026-08-18T18:25Z; held an extra turn on 2026-08-20 at
  ~46h. Applied 2026-08-21 via `pnpm update-agent-sdk` at ~70h as the newest
  settled version. Verified: typecheck clean, `pnpm -C beebox test`
  7460/7460 pass, and `scripts/sdk-steering-probe.ts` (moved to `beebox/src/scripts/sdk-steering-probe.ts`) holds all four steering
  behaviors. The embedded-`grep` memory improvement flagged above is therefore
  now live at the pin.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03235), [Claude Code 2.1.235](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21235)

### 0.3.234 — applied

- **Upstream (SDK):** Removed the unused `bypass_permissions_disabled` member
  from the `ExitReason` type — the value was never emitted, and upstream warns
  that **TypeScript consumers with an explicit `case` branch for it get a
  compile error on upgrade** (runtime unaffected). Corrected the `ApiKeySource`
  type to the values `system/init` actually reports (`ANTHROPIC_API_KEY`,
  `apiKeyHelper`, `/login managed key`, `none`). `vcs_state_changed` now reports
  the directory the shell finished in (an inner `cd` is reflected). A peer
  `origin` injected by the host may declare the sending session's permission
  class (`fromMode`). `SDKSystemMessage` (`system`/`init`) gains an optional
  `effort` field, set on Remote Control bridge init frames.
- **BeeBox applicability (runtime):** **The breaking change does not bite
  here** — checked before bumping rather than after: `ExitReason`,
  `bypass_permissions_disabled`, and `ApiKeySource` appear nowhere in
  `beebox/src`, `beebox/scripts`, or `bin/`. The rest is inert too:
  `vcs_state_changed` is unconsumed, `fromMode` rides cross-session messaging
  beebox does not use, and the new `effort` field on `system`/`init` is
  additive — `adaptSdkMessage` (`src/core/chat/session/messages.ts`) forwards
  only `session_id` from an init message. So `0.3.234` should be an ordinary
  settled bump next turn.
- **BeeBox applicability (harness) — one item worth keeping:**
  **`CLAUDE_CODE_PROJECT_DIR_NAME`** (new in 2.1.234) lets a host choose a short
  name for the per-project transcript directory. BeeBox *derives* that
  directory name itself: `encodeProjectDir`
  (`src/core/chat/session/transcript-paths.ts`) reproduces Claude Code's
  "replace every non-alphanumeric with `-`" encoding of the cwd, and
  `history.ts` enumerates the candidate directories from it. If that env var is
  ever set — by beebox, or by a host wrapping it — the directory name
  stops being a function of the cwd and beebox's session discovery would
  look in the wrong place. Nothing sets it today. This is the same fragile
  assumption the 0.3.224 entry flagged from the other direction (the >200-char
  sanitized-prefix collision); the file already has a `BBX_CLAUDE_PROJECTS_DIR`
  override for the root, but no equivalent for the per-project directory name.
- **Other 2.1.234 harness items:** A fix landed for **accepting the "Try the new
  fullscreen renderer?" prompt restarting the session without its permission
  mode** (e.g. `--dangerously-skip-permissions`), tool allow/deny rules, model
  or effort flags. That is the flag every worker session in this repo launches
  with (`bin/AGENTS.md`), so pre-fix a worker that accepted that prompt would
  silently drop to a permission-prompting session it cannot answer — the
  2.1.218 failure shape. Fixed upstream; no repo change needed. Also: session
  titles now read as short names, `/permissions` and `/add-dir` work mid-turn,
  the built-in `claude-api` skill's context cost dropped from ~200k to ~25k
  tokens, teammates now inherit the leader's model (the "Default teammate
  model" setting is gone), and the stale-`CLAUDE_CODE_OAUTH_TOKEN` reminder no
  longer leaks into a resumed turn — the continuing thread on beebox's
  documented server auth path. The NT-namespace (`\??\`) path hardening is
  Windows-only.
- **Action:** Published 2026-08-17T18:20Z; held one extra turn on 2026-08-19 at
  ~46h. Applied 2026-08-20 via `pnpm update-agent-sdk` at ~70h as the newest
  settled version. The `ExitReason` breaking change predicted inert here did in
  fact land clean — typecheck passed with no `case`-branch fallout. Verified:
  `pnpm -C beebox test` 7415/7415 pass, and
  `scripts/sdk-steering-probe.ts` (moved to `beebox/src/scripts/sdk-steering-probe.ts`) holds all four steering behaviors.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03234), [Claude Code 2.1.234](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21234)

### Monitor gap — two turns lost to a working-tree collision

The 2026-08-16 and 2026-08-17 turns both stopped at the precondition check: a
tracked file (`issues/bugs/2026-08-09-transcript-flush-wait-full-timeout-real-sdk.md`)
carried an uncommitted edit both days, so the monitor reported the collision and
made no changes. Recorded because it explains why `0.3.232` and `0.3.233` sat
settled-but-unapplied for three days rather than being taken the morning each
cleared. Nothing was missed on the act-now axis — both were reviewed on
2026-08-15 and neither carried a beebox-relevant security, memory, or
correctness fix — but the lesson is that this monitor's liveness depends on a
clean tree, and a single long-lived uncommitted file stalls it indefinitely.

### 0.3.233 — applied

- **Upstream (SDK):** Notification hooks now fire for pending permission prompts
  on the SDK path, matching the interactive REPL. Todo/task-tracking tools
  (`TaskCreate`/`TaskGet`/`TaskUpdate`/`TaskList`, `TodoWrite`) are no longer in
  the default tool surface on Opus 4.8, Sonnet 5, Fable 5, Mythos 5, and newer
  models; keep them by naming them in `tools`/`allowedTools` or setting
  `CLAUDE_CODE_ENABLE_TODO_TOOLS=1`. Claude Code 2.1.233 adds the same removal
  plus: opt-in Bash memory cgroups on Linux (`CLAUDE_CODE_TOOL_MEMORY_LIMIT`),
  `CLAUDE_CODE_WEBFETCH_CACHE_TTL_MS`, a fix for idle Linux sessions pinning a
  CPU core when sandboxing is on, a fix for bundled skill aliases reporting
  "Unknown command" in `-p` mode when a user/project skill shadows them, an NT
  `\??\` device-prefix path-validation fix (NTLM credential-leak vector), and a
  **revert of 2.1.232's Bash permission changes** for Cygwin-style symlinks and
  input redirections (`< file`).
- **BeeBox applicability (runtime):** The todo-tool removal was checked
  rather than assumed and is **inert here**. BeeBox never asks for those
  tools: `buildQueryOptions` (`src/core/agent/run.ts` (moved to `beebox/src/core/agent/invoke/run.ts`)) and
  `src/services/claude-chat/core.ts` pass no `tools`/`allowedTools` at all, and the
  one place that does set an explicit surface — `OPERATOR_TOOLS` in
  `src/field-test/run.ts:61` (moved to `beebox/src/field-test/run/core.ts`) — is `["Bash", "Read"]`. The many `todo` hits in
  `src/` are beebox's own `{% todo %}` card annotation, an unrelated
  concept. Notification hooks are also inert: beebox registers only
  `PreToolUse`/`PostToolUse` (`run.ts`), and runs `bypassPermissions`, so there
  are no pending permission prompts to notify about.
- **BeeBox applicability (harness):** The todo-tool removal **does** land
  here — worker sessions on Opus/Sonnet 5 lose `TodoWrite` and the `Task*` tools
  from their default surface, changing how agents track multi-step work in this
  repo. `CLAUDE_CODE_ENABLE_TODO_TOOLS=1` restores them if that turns out to
  matter. Also relevant: the skill-shadowing fix touches `-p` mode, which is how
  the `cross-model` skill invokes `claude -p`, and this repo carries a large
  local skill set that could shadow bundled aliases. The Linux CPU-pinning fix
  and Bash memory cgroups are prod-side opportunities (`bbx hub` runs Linux),
  though sandboxing is not enabled for box agents.
- **Action:** Published 2026-08-14T18:52Z. Applied 2026-08-18 via
  `pnpm update-agent-sdk` at ~93h as the newest settled version — later than the
  usual two days because the monitor was blocked for two turns (see the gap note
  above). Verified: typecheck clean, `pnpm -C beebox test` 7201/7201 pass,
  and `scripts/sdk-steering-probe.ts` (moved to `beebox/src/scripts/sdk-steering-probe.ts`) holds all four steering behaviors.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03233), [Claude Code 2.1.233](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21233)

### 0.3.232 — applied (parity content from Claude Code 2.1.232)

- **Upstream (SDK):** Subagent MCP `tool_result` frames whose result carries
  `_meta` now emit `tool_use_result` as `{ content, _meta }` instead of a bare
  value. `/context` result messages carry a structured `context_usage` payload
  (new `SDKContextUsage` type). `vcs_state_changed` events now populate `branch`
  for push operations. The bundled Claude Code 2.1.232 is a large release; its
  beebox-relevant items are below.
- **BeeBox applicability (runtime):** All three SDK changes are inert —
  `tool_use_result`, `context_usage`, `SDKContextUsage`, and `vcs_state_changed`
  appear nowhere in `beebox/src`. Note the `tool_use_result` shape change
  is *not* the same thing as the Anthropic `tool_result` **content block** that
  beebox does consume (`src/core/agent/render.ts` (moved to `beebox/src/core/agent/invoke/render.ts`),
  `src/cli/lib/session-content.ts`, the frontend `SessionLog`); those are
  unaffected. BeeBox also configures no MCP servers, so subagent MCP
  results do not arise.
- **BeeBox applicability (harness) — two items worth keeping:**
  - **Subagent forking is now on by default**: a `subagent_type: "fork"`
    subagent inherits the full conversation and prompt cache, and non-teammate
    agent spawns in interactive sessions now run in the background by default.
    This repo leans on subagents heavily (root CLAUDE.md makes them discretionary
    and encouraged) and ships a custom `.claude/agents/finish.md`. A default
    flip to background spawning changes the shape of any flow that expects a
    spawned agent's result inline. Nothing observed broken; flagged because it
    is a default change to the mechanism `/finish` and fan-out work ride on.
  - **Nested git repositories no longer inherit trust from a parent
    directory** — each now requires its own trust confirmation. This is the
    2.1.218-shaped risk (a permission/isolation tightening that an unattended
    session cannot answer), so the surfaces were enumerated: the nested repos in
    this checkout are `.deploy-checkout/.git` and the symlink-mounted
    `private-issues/`. Neither is used as a *session project root* today —
    `.deploy-checkout` is driven by `deploy.sh` over shell git, and
    private-issues is committed from inside it via shell git — so no trust
    prompt is currently reachable. Boxes are standalone repos
    (`~/src/boxes/test1/.git`) with the agent cwd at `<box>/content` inside
    them, not nested in a parent repo. Revisit if a worker session is ever
    started with cwd inside a nested repo.
  - Security fixes in this release do not apply: the PowerShell
    `$PSDefaultParameterValues` bypass and the Git Bash Cygwin-symlink bypass
    are Windows-only, and `sandbox.ripgrep` tier-restriction plus the Linux
    sandbox protected-path hardening land on sandbox config this repo does not
    set (`.claude/settings.json` carries only `statusLine` and hooks).
  - The `< file` Bash permission-check change from this release **was reverted in
    2.1.233**, so the friction noted at the time never needs acting on.
  - Also here: a fix for a startup race that could silently unregister a plugin
    marketplace via concurrent `known_marketplaces.json` writes — the third
    plugin-integrity fix in four releases, and this monorepo ships plugins.
- **Action:** Published 2026-08-13T21:31Z. Applied 2026-08-18, carried in by the
  settled bump to `0.3.233`. The subagent-forking default and the nested-repo
  trust change noted above have therefore been live in the bundled CLI since
  this bump.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03232), [Claude Code 2.1.232](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21232)

### Validation note — the 0.3.228 test failure did not reproduce

On 2026-08-14 a bump to `0.3.228` was reverted: `test/core/box/file-watcher.test.ts`
hit tap's 300s timeout twice under it (3 reported failures = that file plus its
cascade), while the suite was clean at `0.3.227`. That looked like a possible
regression and was reported as suggestive-but-unproven.

**It did not reproduce.** This turn's bump to `0.3.231` — which contains
everything `0.3.228` introduced — ran a clean 6980/6980. Combined with the file
passing standalone in ~16s at the time and the test ledger showing it failing 5
times across 92 historical runs, the 2026-08-14 failure is best read as
load/timing flake in that doctest, not an SDK regression. Recorded so the
earlier caution is not left standing as an unresolved suspicion against
`0.3.228`. The underlying flake in `file-watcher.doctest.md` is a real test-suite
issue, but it belongs to the repo, not to this ledger.

### Monitor reliability — the SDK pin has split in two (FILED 2026-09-01 as `issues/closed/code-quality/2026-09-01-agent-sdk-split-pin-root-copy.md`)

Not an upstream release; recorded here because it degrades this monitor. The
prediction below held: `pnpm update-agent-sdk --check` on 2026-09-01 reported
"behind: installed 0.3.226, newest mature 0.3.251" with the managed pin already
at `0.3.251`. The filed issue adds what this note did not reach — the root copy
is not only read for reporting, it is *executed*: `bin/agent-quotas-requests.ts`
imports the SDK from `bin/`, which resolves the root install, so that tool
drives the Claude Code binary bundled with `0.3.226`.

Commit `db2ed936` ("Use SDK-backed Claude quota cache") added a **second**
`@anthropic-ai/claude-agent-sdk` pin at the monorepo root (`package.json`),
currently `0.3.226`. `bin/update-agent-sdk.ts` rewrites only
`beebox/package.json` (its `MANIFEST` constant), so after this turn's bump
the two pins diverge: beebox `0.3.227`, root `0.3.226`.

The concrete breakage is in the updater's own reporting and gate:
`installedVersion()` and `bundledCliVersion()` both read
`<root>/node_modules/@anthropic-ai/claude-agent-sdk`, which resolves the **root**
pin. That is why this turn's run ended with "Now at 0.3.226 (bundled CLI:
2.1.226)" even though the bump succeeded — `pnpm -C beebox list` and
beebox's own resolution both confirm `0.3.227`. Left alone, the next run's
`compareVersions(target, current)` check compares the target against the root
pin, so the script will read as perpetually behind.

Severity is limited: the root import is **type-only**
(`bin/agent-quotas.ts` imports `SDKControlGetUsageResponse` as a type; the other
root consumers are `bin/doctor.ts` and the updater itself), so no box agent runs
the root copy and prod is unaffected — it installs beebox's pin from the
lockfile. **This turn deliberately did not touch the root pin**: the monitor's
commit scope is `docs/agent-sdk-notes.md`, `beebox/package.json`, and
`pnpm-lock.yaml`, and unrelated files are out of bounds. Wanted from the
boxholder: either teach `update-agent-sdk.ts` to rewrite both manifests (and read
the version it actually manages), or drop the root pin in favor of the workspace
one.

### 0.3.231 — applied (parity with Claude Code 2.1.231)

- **Upstream:** SDK entry is only "Updated to parity with Claude Code v2.1.231".
  The itemized content is Claude Code 2.1.231's single fix: MCP OAuth sign-in
  failing with a redirect URI mismatch for servers that use a pre-registered
  OAuth client, such as Slack.
- **BeeBox applicability:** Nothing on the runtime channel — beebox
  configures no `mcpServers` (still true as of this turn). On the harness
  channel it only affects a boxholder session signing in to a pre-registered
  MCP OAuth server; no repo surface, nothing to adjust.
- **Action:** Published 2026-08-13T08:31Z. Applied 2026-08-15 via
  `pnpm update-agent-sdk` at ~56h as the newest settled version, carrying
  `0.3.228` and `0.3.229` in with it. Verified: typecheck clean,
  `pnpm -C beebox test` 6980/6980 pass, and
  `scripts/sdk-steering-probe.ts` (moved to `beebox/src/scripts/sdk-steering-probe.ts`) holds all four steering behaviors.
- **Sources:** [Agent SDK release](https://github.com/anthropics/claude-agent-sdk-typescript/releases/tag/v0.3.231), [Claude Code 2.1.231](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21231)

### 0.3.230 — never published to npm (evidence for the settling window)

The SDK changelog carries a `0.3.230` entry ("Updated to parity with Claude Code
v2.1.230"), but **npm has no `0.3.230`** — the registry goes `0.3.229` →
`0.3.231` — and the Claude Code changelog has no `2.1.230` either. So a release
was cut and then withdrawn upstream this week. Nothing to apply; recorded because
it is direct, current evidence that the two-day settling window earns its keep,
and a caution against reading the changelog as the list of installable versions.

### 0.3.229 — applied

- **Upstream (SDK):** Added `terminal_slash_commands` to the system init message
  so Remote Control clients can hide terminal-oriented commands. Changed
  conversations whose messages alone exceed the API's 32 MB limit to end the turn
  with `terminal_reason` `"api_error"` instead of `"image_error"`, with
  `StopFailure` `error_details` of `"request_body_over_limit: …"`. It also
  carries Claude Code 2.1.229, a large release whose relevant items are below.
- **BeeBox applicability (runtime):**
  - `terminal_slash_commands` on system/init is additive and inert here —
    `adaptSdkMessage` (`src/core/chat/session/messages.ts`) forwards only
    `session_id` from a `system`/`init` message.
  - The 32 MB `terminal_reason` change is also inert: `terminal_reason`,
    `StopFailure`, `error_details`, and `image_error` appear nowhere in
    `beebox/src`. Worth knowing if chat ever surfaces *why* a turn died,
    since image-heavy box threads are the ones that hit a 32 MB body.
  - **`Fixed SDK and --input-format stream-json sessions getting a 400 API error
    when a whitespace-only message was submitted` (2.1.229).** Names
    beebox's exact session type, so it was checked: **not reachable.**
    The `/chat/send` body schema refines on `v.trim().length > 0`
    (`src/webapp/routes/chat-helpers.ts:97` (moved to `beebox/src/webapp/routes/chat/helpers.ts`)), so a whitespace-only body is
    rejected at the HTTP boundary before it can reach the SDK. Transcription
    routes return text to the client, which then posts it through that same
    guarded route. Not act-now for that reason alone.
  - **`Fixed a file-watcher handle leak after atomic file replacements`
    (2.1.229) — the item to watch.** BeeBox replaces files atomically
    everywhere (`writeFileAtomic`, `src/lib/atomic-write.ts`, described in
    CLAUDE.md as the write every small state store uses), and prod runs resident
    `bbx hub` + per-box `bbx serve` with long-lived agent sessions — the shape
    where a per-replacement handle leak accumulates. Not marked act-now because
    the reachability is inferred rather than demonstrated (it is unconfirmed
    whether a headless SDK session watches box files at all), and this repo has
    prior heap-OOM history that was diagnosed, not guessed at. Given `0.3.229`
    settles tomorrow anyway, the cost of waiting is one day. If resident-process
    handle or memory growth shows up, start here.
  - `Fixed a crash to the error screen (including on --resume) when a tool call
    had a non-string glob, file_path, or command value` — beebox resumes
    sessions constantly, so a resume-path crash is in-shape; the trigger is a
    malformed tool call, which is model behavior rather than anything the repo
    controls. Good to have, not act-now.
  - `Fixed dynamic workflows inside CPU-limited containers using the host
    machine's core count` — relevant to the documented Docker/VPS install
    (`beebox/docs/install/docker.md`), where a container CPU limit is
    normal.
  - Vertex/Bedrock SSE keepalives and the `ANTHROPIC_BASE_URL` gateway fixes do
    not apply — beebox talks to the Anthropic API directly.
- **BeeBox applicability (harness):**
  - **`Changed /commit-push-pr so git/gh commands with dangerous flags
    (--force, --amend, --no-verify, etc.) are no longer auto-approved`.** This is
    the 2.1.218-class item in the release, so it was checked directly: **no
    exposure.** Nothing in `.claude/` or `bin/` references `/commit-push-pr`, and
    `.claude/agents/finish.md`, `bin/land`, and
    `bin/lib/worktree-teardown.sh` contain no `--force`, `--amend`, or
    `--no-verify`. The `/finish` flow merges `--ff-only`, which is not on the
    dangerous list. Nothing to adjust — but this is the pattern to keep watching:
    a permission tightening that turns an unattended worker's git step into a
    prompt it cannot answer.
  - `Fixed one-shot claude plugin commands leaving a stray liveness file that
    could prevent cleanup of outdated plugin versions` — pairs with the
    symlinked-dev-checkout plugin-cache fix in the 2.1.228 entry; this monorepo
    ships plugins from local checkouts.
  - `Improved workflow fan-outs to stagger same-prefix sibling agents so
    subsequent agents read the cached prompt prefix` — a straight cost win for
    this repo's fan-out worker sessions. No action.
  - `Updated /login to repeat the CLAUDE_CODE_OAUTH_TOKEN override warning after
    a successful login` — touches the token path this ledger flagged in the
    2.1.224–2.1.226 backfill as beebox's documented server auth.
  - Not applicable: self-hosted-runner items, sandbox IPv6 bracketing (no
    sandbox rules configured), Windows path fixes, IDE-diagnostics stalls, and
    the VSCode/Remote Control UI items.
- **Action:** Published 2026-08-12T19:30Z. Applied 2026-08-15, carried in by the
  settled bump to `0.3.231`. The file-watcher handle-leak fix flagged above is
  therefore now present at the pin; if resident-process handle or memory growth
  was ever going to improve from it, this is the release that did it.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03229), [Claude Code 2.1.229](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21229)

### Claude Code 2.1.228 — harness channel (no pin)

The boxholder's harness is already on 2.1.228 (verified `claude --version` this
turn); it auto-updates independently of our SDK pin, so there is nothing to
apply. Recorded because several items land squarely on this repo's workflow.

- **Session cleanup deleting contents inside a project's memory folder
  (fixed).** The most consequential item here: this session's persistent memory
  lives in a project memory folder, so the pre-fix behavior was silent data
  loss of durable notes. **Checked this machine — intact:** `MEMORY.md` indexes
  54 memories and 54 files exist, with no indexed-but-missing and no
  unindexed-orphan files. So this repo appears never to have been bitten, or
  was already past it. Keep as the explanation if memories ever go missing on a
  checkout still running an older CLI.
- **Write tool now lets newer models overwrite an existing file they haven't
  read this session** (matching Edit's rules; older models still require the
  read). A real loosening of a safety property in both channels: worker
  sessions in this repo and box agents editing cards can now blind-overwrite.
  Nothing to change today, but if a card or doc is ever clobbered wholesale
  rather than edited, this is the mechanism.
- **Background plugin-cache cleanup deleting a plugin's cache when its only
  version is a symlinked development checkout (fixed).** Directly relevant:
  this monorepo ships Claude plugins from local checkouts (the dapple
  plugin, `beebox/plugins/`), which is exactly the symlinked-dev-checkout
  shape that was being collected.
- **Skills synced from claude.ai hardened** — they no longer shadow local
  commands or MCP prompts, descriptions are sanitized and labeled, and their
  bodies no longer run `!` commands or expand `@` files. This repo's skills are
  all local (`.claude/skills/`) and unaffected; the hardening removes a path by
  which a synced skill could have shadowed one of them.
- **Not applicable:** the `self-hosted-runner` fixes (unused), Windows Git Bash
  discovery, `/tui` model reversion, marketplace settings-merge headers,
  cross-session inbox-on-first-start (no cross-session messaging here), and the
  interactive redraw/terminal-glyph/compaction-progress polish. Remote Control
  `/resume` history leaking into a connected session is a boxholder-session
  privacy fix with no repo surface.
- **Sources:** [Claude Code 2.1.228](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21228)

### 0.3.228 — applied

- **Upstream:** One change, and it is a real API item rather than a parity
  line: agent tool results (`AgentOutput`) now carry through
  `usage.output_tokens_details`.
- **BeeBox applicability (runtime):** Additive, nothing act-now, but it
  lands on a surface already flagged in this ledger. BeeBox's token
  accounting reads `result.usage` in `toBatchUsage`
  (`src/services/scan-vision-claude/core.ts`) and aggregates JSONL assistant-message
  usage in `src/core/usage.ts`; neither consumes agent-tool (`AgentOutput`)
  usage today, so subagent output tokens are simply absent from both. Combined
  with the `usage` vs `modelUsage` note in the 0.3.223 entry, this is the second
  piece of the same picture: cost accounting here undercounts anything outside
  the main loop. No behavior changes by upgrading.
- **BeeBox applicability (harness):** Nothing — no CLI behavior claimed.
- **Action:** Published 2026-08-11T17:49Z. A direct bump to it on 2026-08-14 was
  reverted on a test failure that did not reproduce (see the validation note
  above); applied 2026-08-15, carried in by the settled bump to `0.3.231`.
- **Sources:** [Agent SDK release](https://github.com/anthropics/claude-agent-sdk-typescript/releases/tag/v0.3.228), [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03228)

### 0.3.227 — applied (parity with Claude Code 2.1.227)

- **Upstream:** The SDK entry says only "Updated to parity with Claude Code
  v2.1.227". The itemized content is Claude Code 2.1.227: fixed feature flags
  being evaluated without the user's subscription tier when a session started
  with an expired login token, which could wrongly prompt Max plan users to
  enable usage credits for Fable; fixed every Bash command failing under
  `claude-code-action` with `allowed_non_write_users` on GitHub-hosted runners;
  fixed `/tui` bringing back a conversation rewound to before its first message;
  improved the slash-command menu's selection highlighting and glyph handling;
  improved performance with fewer event-loop stalls on file-not-found
  suggestions and at-mention size checks.
- **BeeBox applicability (runtime):** Nothing. No API surface changed, and
  none of the fixes touch the query, message-adaptation, or hook paths
  beebox uses.
- **BeeBox applicability (harness):** Effectively nothing to act on.
  - The `claude-code-action` fix does not apply: this repo's only GitHub
    workflow is `.github/workflows/pages.yml`, and nothing references
    `claude-code-action` or `allowed_non_write_users`.
  - `/tui` rewind and the slash-command menu are interactive-only surfaces that
    no hook, agent, or `bin/` tool depends on.
  - The expired-login-token feature-flag fix is a boxholder-session nuisance
    (a spurious Fable usage-credits prompt on Max), not a repo behavior change;
    it needs no adjustment to `.claude/` or `bin/`.
- **Action:** Published 2026-08-10T21:06Z; held one extra turn on 2026-08-12 at
  ~43h. Applied 2026-08-13 via `pnpm update-agent-sdk` at ~67h as the newest
  settled version. Verified: typecheck clean, `pnpm -C beebox test`
  6830/6830 pass, and `scripts/sdk-steering-probe.ts` (moved to `beebox/src/scripts/sdk-steering-probe.ts`) holds all four steering
  behaviors.
- **Sources:** [Agent SDK release](https://github.com/anthropics/claude-agent-sdk-typescript/releases/tag/v0.3.227), [Claude Code 2.1.227](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21227)

### Claude Code 2.1.224–2.1.226 — harness/deployment backfill (no pin)

Recorded 2026-08-11. These CLI versions were reviewed when their SDK
counterparts landed, but only through the runtime lens; this entry backfills the
harness and deployment channel. All three are already present in the bundled CLI
at the current pin (`0.3.226` bundles Claude Code 2.1.226), so nothing here is
outstanding work — it is durable evidence.

- **2.1.225 — long-lived `CLAUDE_CODE_OAUTH_TOKEN` clobbered by a transient
  401.** Upstream: a transient 401 replaced a long-lived
  `CLAUDE_CODE_OAUTH_TOKEN` with a stored login's short-lived token, breaking
  headless sessions until restart. **This is the most deployment-relevant item
  in the range.** `CLAUDE_CODE_OAUTH_TOKEN` is beebox's documented server
  auth path (`beebox/docs/install/docker.md`,
  `docs/plans/installation-story.md`), and box agents on a Docker/VPS install
  are exactly the long-running headless sessions described. Keep this as the
  explanation for any past "box agent stopped working until the service was
  restarted" report on a token-authenticated install. Fixed as of the current
  pin.
- **2.1.225 — cross-session messages parked without notice or expiry in headless
  sessions and during startup.** Pairs with the `crossSessionInbound` note in
  the 0.3.224 entry below. BeeBox sends no cross-session messages today,
  so this is latent, not active.
- **2.1.224 — removed the 200-subagent-per-session spawn cap.** Concurrency and
  depth limits still apply. Relevant to this repo's heavy fan-out worker
  sessions: a long-lived session no longer refuses new agents after 200. No
  action, but it removes a ceiling worth knowing about.
- **2.1.224 — sandbox filesystem deny entries with a trailing slash silently
  bypassable.** Not applicable: `.claude/settings.json` configures only
  `statusLine` and hooks — no sandbox permission rules — and worker sessions run
  unsandboxed by design (`bin/AGENTS.md`).
- **2.1.224 — plugin install records corrupted when the same plugin is installed
  in multiple projects.** Worth noting because this monorepo ships plugins
  (`beebox/plugins/`, the dapple Claude plugin). No corruption has
  been observed here; recorded so a future "plugin vanished from one checkout"
  symptom has a known cause.
- **2.1.226 — "bug fixes and reliability improvements"** with nothing itemized;
  no harness surface to assess.
- **Sources:** [Claude Code 2.1.224](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21224), [2.1.225](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21225), [2.1.226](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21226)

### 0.3.226 — applied

- **Upstream:** "Updated to parity with Claude Code v2.1.226." The matching
  Claude Code 2.1.226 entry says only "Bug fixes and reliability improvements" —
  no itemized changes to evaluate.
- **BeeBox applicability:** Nothing specific to assess. The parity target
  names no behavior beebox depends on, and the release adds no API
  surface. Nothing relevant, nothing act-now.
- **Action:** Published 2026-08-08T01:48Z. Deliberately not taken in the
  `0.3.225` act-now bump: the act-now fix beebox needed landed in
  `0.3.225`, and `0.3.226` adds nothing that justifies skipping its settling
  window. Re-reviewed 2026-08-09 at ~38h old (upstream text unchanged, still
  short of the window) and again 2026-08-08+62h on 2026-08-10, when it cleared.
  Applied 2026-08-10 via `pnpm update-agent-sdk` as the newest settled version.
  Verified: typecheck clean, `pnpm -C beebox test` 6680/6680 pass, and
  `scripts/sdk-steering-probe.ts` (moved to `beebox/src/scripts/sdk-steering-probe.ts`) holds all four steering behaviors. The bundled
  Claude Code binary is now 2.1.226, matching the parity claim.
- **Sources:** [Agent SDK release](https://github.com/anthropics/claude-agent-sdk-typescript/releases/tag/v0.3.226), [Claude Code 2.1.226](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21226)

### 0.3.225 — applied (act-now)

- **Upstream:** Single fix — background subagents in headless/SDK sessions never
  resumed when a background shell command or Monitor they had left running
  completed, so the subagent never saw the result. No Claude Code parity claim.
- **BeeBox applicability:** **Act-now correctness fix, directly in
  beebox's execution shape.** Every beebox query is a headless SDK
  session (`src/core/agent/run.ts` (moved to `beebox/src/core/agent/invoke/run.ts`), `src/services/claude-chat/core.ts`), and none of
  them restrict the toolset — `buildQueryOptions` sets `permissionMode`,
  `maxTurns`, hooks, and system-prompt options but passes no `allowedTools`/
  `disallowedTools`, so box agents have Task and background Bash available and
  can hit this. BeeBox also actively surfaces background-task lifecycle
  events in the chat UI: `adaptTaskMessage`
  (`src/core/chat/session/messages.ts`) normalizes `task_started`,
  `task_progress`, `task_updated`, and `task_notification` into `task`
  messages. The upstream symptom — a subagent that never resumes — would
  present here as a background task that starts, ticks, and then never settles,
  wedging the turn. Unlike 0.3.224's >200-char path bug, there is no
  precondition that beebox fails to meet; it only needs a subagent to
  background a command, which is ordinary agent behavior.
- **Action:** Applied this turn as an act-now bump from `0.3.222`, skipping the
  settling window. Pinned to `0.3.225` specifically: it is the newest version
  *required* by the act-now fix, and taking `0.3.226` instead would pull an
  unsettled release that adds nothing needed. Verified with
  `pnpm -C beebox typecheck` (clean), `pnpm -C beebox test`
  (6444/6444 pass), and `scripts/sdk-steering-probe.ts` (moved to `beebox/src/scripts/sdk-steering-probe.ts`) (all four steering
  behaviors hold: mid-tool injection, boundary race, priority-now soft
  interrupt, priority-later queueing).
- **Sources:** [Agent SDK release](https://github.com/anthropics/claude-agent-sdk-typescript/releases/tag/v0.3.225), [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03225)

### 0.3.224 — applied

- **Upstream:** Added `crossSessionInbound` and `dialogExpiry` settings —
  cross-session messages sent to a session running with bypassed permissions
  are held for approval, while messages to other sessions auto-deliver; added
  `subkind: 'peer-send-message'` to the `task-notification` member of
  `SDKMessageOrigin`; added a `source: 'archive'` plugin config variant to
  `Settings` (`url` + optional `sha256`, install from a zip over HTTPS); added
  sandbox credential-masking fields to `Settings` (`decode: 'jwt'` with
  `maskClaims`, `extract`/`onExtractNoMatch` on `envVars`, `awsPairs`/`sigv4`
  for AWS SigV4 re-signing); fixed long (>200 char) project paths resolving to
  another project's session directory under a shared sanitized prefix, so
  session list/get/rename/tag/fork/delete and `/resume` no longer cross
  projects. No Claude Code parity claim.
- **BeeBox applicability:** One genuinely adjacent fix, but not reachable;
  the rest is unused surface.
  - Cross-project session directories: this is the closest thing to a
    correctness fix for beebox, because beebox owns the same
    encoding — `src/core/chat/session/transcript-paths.ts` maps an SDK cwd to
    `~/.claude/projects/<encoded-cwd>/`, and
    `src/core/chat/session/history.ts:145` enumerates every such directory a
    box's sessions can live in. **The >200-char precondition does not hold on
    real paths**: the longest encoded project directory on this machine is 137
    chars and the longest box cwd is 77 (`~/src/box-worktrees/<name>/test1/content`);
    prod boxes at `/home/beebox/boxes/<slug>/content` are shorter still. So
    this is not act-now — but it is worth keeping as evidence if a box is ever
    placed under a deeply nested path, where the symptom would be a session
    resolving into a *different* box's transcripts.
  - `crossSessionInbound`/`dialogExpiry`: beebox has no cross-session
    `SendMessage` usage at all, so nothing is inbound to hold. Note for later:
    beebox runs `permissionMode: "bypassPermissions"` in all three of its
    query call sites (`src/core/agent/run.ts:72` (moved to `beebox/src/core/agent/invoke/run.ts`),
    `src/services/claude-chat.ts:96` (moved to `beebox/src/services/claude-chat/core.ts`), `scripts/sdk-steering-probe.ts:78` (moved to `beebox/src/scripts/sdk-steering-probe.ts`)), which
    is exactly the mode whose inbound messages are held for approval. If
    beebox ever adopts cross-session messaging, unattended box agents would
    stall on that default and would need `crossSessionInbound` set explicitly.
  - `subkind: 'peer-send-message'`: additive optional field. `adaptTaskMessage`
    (`src/core/chat/session/messages.ts`) switches on `subtype` and terminates
    with `assertNever`, so a new *field* on `task_notification` does not affect
    it. (A new task *subtype* would be a compile error by design — that guard
    is working as intended and did not fire here.)
  - Archive plugin source and sandbox credential masking: beebox ships its
    plugins from a local path (`plugins/`) and configures no SDK sandbox
    credential masking. Nothing relevant.
- **Action:** Published 2026-08-07T01:39Z. Never bumped to on its own merits —
  it was still inside the settling window, with no act-now fix beebox
  could reach. Carried in by the `0.3.225` act-now bump on 2026-08-08, so the
  cross-project session-directory fix is now present at the pin.
- **Sources:** [Agent SDK release](https://github.com/anthropics/claude-agent-sdk-typescript/releases/tag/v0.3.224), [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03224)

### 0.3.223 — applied

- **Upstream:** Added the `resumeDropsTurn` option (paired with
  `resumeSessionAt`) so a truncating resume must declare the turn it drops;
  result messages for repeated 529 overload failures now carry
  `api_error_status: 529`; bare headless runs (`-p` / `query()` without
  `canUseTool`) now emit `system/permission_denied` stream events when a tool
  call is auto-denied; documented that on stream-json results `usage` is
  main-loop-only and per-turn while `modelUsage` is cumulative across the whole
  query pipeline and is the field intended for cost accounting. No Claude Code
  parity claim in this release.
- **BeeBox applicability:** Nothing breaking and nothing act-now.
  - `resumeSessionAt`/`resumeDropsTurn`: unused. BeeBox resumes by
    session id (`resumeSessionId` in `src/core/chat/session/start-run.ts` (moved to `beebox/src/core/chat/session/run/start-run.ts`)) and
    never truncates a resume, so the new option does not apply.
  - `system/permission_denied`: beebox passes no `canUseTool`, so it is a
    bare headless consumer and will start seeing these events.
    `adaptSdkMessage` (`src/core/chat/session/messages.ts:165`) returns `null`
    for unrecognized `system` subtypes, so the new event is silently dropped
    rather than mishandled. Agent runs use
    `permissionMode: "bypassPermissions"` (`src/core/agent/run.ts:72` (moved to `beebox/src/core/agent/invoke/run.ts`)), so
    auto-denials should be rare there. This is a future opportunity if we ever
    want to surface denied tool calls in the chat UI.
  - `api_error_status: 529`: `isTransientClaudeFailure`
    (`src/services/scan-vision-claude/core.ts:239`) currently decides retry-worthiness
    by regex-matching `/rate.?limit|overloaded|529|429/` against the result
    subtype/error text. The new structural field is the intended replacement for
    exactly that text match — worth switching to once pinned, keeping the regex
    as a fallback for 429/rate-limit cases the field does not cover.
  - `usage` vs `modelUsage`: `toBatchUsage`
    (`src/services/scan-vision-claude/core.ts:228`) computes scan token accounting
    from `result.usage`, which upstream now documents as main-loop-only and
    per-turn. Scan batches are single-turn, but any subagent or
    query-pipeline calls would be excluded, so the reported batch token counts
    can undercount. `modelUsage` is the documented field for cost accounting.
    Note `src/core/usage.ts` is unaffected — it aggregates token usage from
    session JSONL assistant messages, not from SDK result messages.
- **Action:** Published 2026-08-05T22:50Z; cleared the settling window on
  2026-08-07 but was overtaken before a settled bump ran. Carried in by the
  `0.3.225` act-now bump on 2026-08-08. The two scan-vision follow-ups above are
  now live opportunities at the current pin — `api_error_status: 529` and
  `modelUsage` are both available to use.
- **Sources:** [Agent SDK release](https://github.com/anthropics/claude-agent-sdk-typescript/releases/tag/v0.3.223), [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03223)

### 0.3.222 — applied

- **Upstream:** Fixed `query({ sessionStore, resume })` dropping user settings
  in the resumed subprocess. The bundled Claude Code 2.1.222 also included
  security, connection-handling, hook-policy, and reliability fixes.
- **BeeBox applicability:** BeeBox does not use `sessionStore`, so
  the SDK-specific fix does not touch its resume path. No beebox API or
  message adaptation changed.
- **Action:** Applied in the `0.3.220` to `0.3.222` bump.
- **Sources:** [Agent SDK release](https://github.com/anthropics/claude-agent-sdk-typescript/releases/tag/v0.3.222), [Claude Code 2.1.222](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21222)

### 0.3.221 — applied

- **Upstream:** Tightened `skills` option validation and fixed external
  `mcpServers` missing the first turn. The bundled Claude Code 2.1.221 included
  the matching headless MCP connection fix plus broader security and reliability
  changes.
- **BeeBox applicability:** BeeBox passes neither the `skills`
  option nor external `mcpServers`, so the SDK-specific changes do not affect
  its current query setup. Keep this entry as a pointer if beebox later
  starts configuring either surface.
- **Action:** Applied as part of the `0.3.220` to `0.3.222` bump.
- **Sources:** [Agent SDK release](https://github.com/anthropics/claude-agent-sdk-typescript/releases/tag/v0.3.221), [Claude Code changelog](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21221)

### 0.3.220 — applied

- **Upstream:** Updated the SDK to parity with Claude Code 2.1.220. That bundled
  CLI already included the 2.1.208 fix for unbounded memory growth from large
  tool-result payloads in long-running headless and SDK sessions.
- **BeeBox applicability:** The headless memory fix directly matches
  beebox's resident chat execution shape. Binary verification confirms
  SDK 0.3.220 bundled Claude Code 2.1.220, so the fix was already present at the
  old pin; the later 0.3.222 bump did not introduce it. Keep this correction in
  the ledger when diagnosing the box OOM incident.
- **Action:** Applied before the monitor ledger was introduced.
- **Sources:** [Agent SDK changelog](https://github.com/anthropics/claude-agent-sdk-typescript/blob/main/CHANGELOG.md#03220), [Claude Code 2.1.208](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md#21208)
