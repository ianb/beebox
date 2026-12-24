# Agent SDK release applicability

This file is a cumulative, newest-first, beebox-specific view of Agent SDK
releases. The `sdk-update` schedule maintains it: the `run` script beside this
file parses the **Latest reviewed upstream version** line below to decide
whether there is anything to start a session for, so keep that line's shape,
and the persistent monitor session (`prompt.md`, also beside this file) reads
upstream release notes in light of the SDK surfaces beebox actually uses.
`bin/schedules list` shows its last runs. Paths below are repo-relative unless
they start with `src/` or `test/`, which are under `beebox/`. The file keeps
about a month of entries, plus any older one still pending; dropped entries are
in git history. The monitor automatically bumps settled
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
