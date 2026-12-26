# Which model a box thinks with

A box has one **model policy** and any number of chats that may disagree with
it. This describes where each lives, who reads it, and when a change takes
effect.

## Three settings, one file

`_config/box.json` holds all of it, beside `agentEngine`:

| Field | What it decides |
|---|---|
| `agentModel` | The box default model — what chat and background jobs use when nothing more specific applies. |
| `smallModel` | The model for the cheap structured passes (chat review, retro observation, triage, routine mail). Missing means the `efficient` tier for whichever engine runs the pass, or the box default when that is an OpenRouter model. There is no admin control; set it in the file or ask the box agent. |
| `engines` | Which harnesses a new chat may be started on. Missing means only `agentEngine`; the default engine can never be disabled. |

A pi box has no tier table. It runs only added OpenRouter models and must
pin one as its default; see [the pi engine](pi-engine.md).

## Two levels

**The box default** is `agentModel` in `_config/box.json`, beside `agentEngine`.
It holds a concrete model id (`claude-sonnet-5-6`, `gpt-5.6-terra`, …). Missing
means, for a chat, the **`strong` tier for the box's engine** — Opus on Claude, Sol on Codex
— not "whatever the harness picks". A box always has a default it can name, so
the chat UI can say what a follower will run and the model dial has something to
compare against; deferring to the harness left both blank on every unpinned box
(boxholder, 2026-09-14). It is owner-only to change, and the change is committed
to the box's git history like any other config edit.

**A chat's own model** is `.beebox/chat-models/<sessionId>.json`, written
only when that chat picks one. **Absence is a state, not a gap**: a chat with no
file *follows* the box default, and keeps following it — so pinning a new
default changes what every unopinionated chat starts on.

## What reads the policy

| Reader | Which setting | When it resolves |
|---|---|---|
| A chat | `agentModel` | When its subprocess starts (cold start or restart). |
| A reactor batch | `agentModel`, else the job's tier (below) | Once per batch. |
| A procedure step with no `model:`, triage compile, triage research, migration repair | `agentModel`, else the job's tier (below) | Per agent run. |
| A procedure step with a tier, the procedure review judge | the tier table, or both slots on an OpenRouter box (below) | Per agent run. |
| Chat review, retro observation, triage, routine mail when `routineMail` is `"small"` | `smallModel` | Per run. |

A caller that names a concrete model still gets that model. The policy is read
at the call sites above, not inside `createAgent`. (Why:
`docs/implemented-plans/model-engine-policy.md`.)

The small passes used to name `"haiku"`, a Claude nickname the Codex harness
forwarded to the Codex SDK verbatim. Nothing names a model as a bare string any
more: every value passes through the resolver, which cannot produce a name the
running engine does not know.

## Background jobs with no model

When a box pins no default and a job names no tier, `loadJobModel` in
`src/core/model-policy.ts` answers with a tier for that kind of job, so no
background run is left to the harness's own default. The table there,
`UNPINNED_JOB_TIERS`, is the current list; each row says what it rests on.
Procedure steps and reactor batches run on `balanced` on Claude, and on `strong` on
Codex, which has not been measured on background work. Triage compile, triage
research and migration repair run on `strong`. A pinned default or a tier named
in a procedure always wins. A pi box has no tiers, so with no default its runs
refuse, as before.

`pnpm replay-bench run --job background` measures procedure steps and
reactor batches on each model.

## Resolution

`src/core/model-policy.ts` is the only ladder. In order:

1. The chat's own model, if it has one this engine can run.
2. The box default — exactly, if this engine offers it; otherwise the model at
   the same tier (`efficient`/`balanced`/`strong`/`strongest`, from
   `src/shared/agent-models.ts`), so a box that switches harness keeps a policy
   rather than silently losing one. A box that pinned nothing takes the `strong`
   tier here (`boxDefaultModel`).
3. Nothing — reached only when a pin exists but names no model any engine
   offers. A box saying something unreadable is not a box saying nothing, so
   that case is not quietly given the default.

Retired model ids are carried forward (`normalizeModelId`) before any of this,
and a value no engine offers is rejected at `loadBoxModel` with one warning per
config load.

## Changing it does not interrupt anything

Pinning a default restarts no session. A chat that is already running keeps the
model its subprocess started with and picks the new default up the next time it
starts cold; `chat.status` reports the model actually in force plus a
`pendingModel` naming what a restart would change it to.

Choosing a model *for one chat* is the other case and does restart it — an
explicit choice is an instruction to that conversation, deferred past a turn in
flight so no response is lost.

## A chat's engine is fixed at birth

A chat's model can change whenever. Its **engine** cannot: transcripts live in
different stores per engine (a Codex chat's history is Codex's own thread; a
Claude chat's is husk JSONL on disk) and models are engine-scoped, so switching
mid-chat would silently change two things at once and strand the transcript.

So the engine is chosen **before the first message**, in the same picker as the
model: each enabled engine gets a section, and picking a model under one is how
you choose it. `resolveStartEngine` enforces the rule where it is read — a
recorded engine always wins over a requested one.

Two carriers, because only Claude accepts an id the browser chose:

- **Claude** — the chat coins its own id, and the choice rides the reservation.
- **Anything else** — no id to reserve, so the choice rides the `"new"` send.

Switching engines therefore restarts a chat that has not spoken yet: the coined
id is abandoned (its reservation expires on its own) and the chat comes back
through `?session=new` carrying the choice. Nothing is lost, because this is
only reachable before the first message.

## How much context a run gets

What a run is sent is paid for on its first call, at the cache's write price, and
on each later call at a small fraction of that. Three things set the size on
Claude; the code is `src/core/agent/box-session-settings.ts`.

- **Box context** (`loadBoxContext`): the box's `AGENTS.md`, agent guide, rules
  and skills. On for the reactor, procedure runs and chat. The structured passes
  (chat review, retro observation, triage, triage compile, the procedure judge)
  and scan reading set it false, because a title or a verdict cannot use it.
- **Tools** (`tools`): a chat or run gets a fixed list. A pass whose input is all
  in its prompt passes `[]`, and then gets its own instructions as the whole
  system prompt.
- **Order**: the box's instructions go in the system prompt, the same bytes for
  every chat of the box and the same for every job
  (`src/core/agent/box-instructions.ts`). What belongs to one job goes in its
  message (`src/core/agent/invoke/run-text.ts`). A second chat or job within the
  hour then reads the prompt for a twentieth of the input price on Opus. A date,
  path or count added to the system prompt undoes that for every job after it.

Codex and pi take `loadBoxContext` and pi takes `tools`; their system prompts are
composed elsewhere and keep the job's instructions.

## Where the controls are

- **Chat** — the session chip's Model panel. Each enabled engine has a section
  using its own model names, the chat's engine first and the box's default
  marked. A row selects for this chat; a row under another engine's heading
  starts the chat there (before its first message only, after which that heading
  says so). The pin beside a row (owner only, and only in the box's default
  engine's section) sets the box default. The first row shows what following the
  default currently gets you. The chip marks a chat running above or below the
  default, by tier.
- **Settings** — "Agent engine and model" sets the default engine, which engines
  are available at all, and the default model.

## History

`.beebox/chat-model.json` was the box-wide pointer a chat inherited when
it had no id yet — which every chat on a Codex box did, since coined ids are
Claude-only. The `chat-model-to-box-config` migration folds it into `agentModel`
and removes it.

## OpenRouter models

The claude engine can also run models OpenRouter carries (DeepSeek, Kimi,
Qwen, and others) through OpenRouter's Anthropic-compatible endpoint. They are
billed per use, so a box never runs one because a key exists. The owner adds
each model in **Admin → OpenRouter models**, which writes `openrouterModels:
[{ id, label }]` to `_config/box.json`. The add is checked against OpenRouter's
public catalog: the id must exist and support tool calling.

- **Where an added model can run:** a chat's model dial, `agentModel` (the
  box default), and `smallModel`.
- **Background work on an OpenRouter default** (boxholder, 2026-10-15): an
  added model has no tier, so the two slots stand in for the tier table.
  `efficient` and `balanced` steps and the cheap passes run on `smallModel`;
  `strong` and `strongest` run on the default. An unset `smallModel` means the
  default. The box then needs no Claude login for background work. What still
  uses Claude: a chat set to a Claude model, a `smallModel` set to a Claude
  model, and scan import's photo reading. The
  admin's Default model shows this when the default is an OpenRouter model.
  Before 2026-10-15, tiered steps and the cheap passes stayed on first-party
  Claude (`docs/implemented-plans/openrouter-chat-models.md`).
- **The gate at every spawn** (`core/provider-env.ts`): the model must be in
  the added list, and the box must hold a granted `openrouter` key. Either
  missing fails the run with the fix. Nothing falls back to first-party.
- **Removal:** refused while the model is the box default or `smallModel`. A chat that picked
  a model explicitly keeps the pick after removal, and its next turn refuses,
  including a turn on an already-running subprocess. It does not follow the
  box default. A scheduled message for that chat is dropped rather than
  retried in a fresh chat.
- **Spend:** the admin section shows each model's price per million tokens and
  the key's own usage figure. That figure covers every use of the key, and
  OpenRouter updates it a minute or more late. The SDK's `total_cost_usd`
  prices these runs as Claude and overstated them roughly 5–20×, so chat
  results on third-party models (OpenRouter) carry no cost figure.
  The same figure drives each background run's `maxBudgetUsd` cap, so a cap
  trips early on these models. Chat title and review passes on
  `deepseek/deepseek-v3.2` stayed under their $0.25 cap at the 40,000-character
  transcript ceiling (2026-10-15); longer tool-using runs were not measured.
- **Data:** Claude Code sends the requests, so the per-request host pin that
  the optional OpenRouter services use cannot apply. Host choice and data
  retention follow the OpenRouter account's privacy settings. Every
  third-party run sets `DISABLE_TELEMETRY`,
  `DISABLE_ERROR_REPORTING`, and `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`
  to turn off Claude Code's own telemetry and other nonessential traffic to
  Anthropic (`src/core/provider-env/core.ts`). WebFetch's domain check is not
  covered and still sends each fetched hostname to Anthropic. Runs on Claude
  models send Claude Code's telemetry unless the box's `claudeCodeTelemetry`
  is `"off"` (Admin → Agent engine and model).

Tested through a full agent turn (tools, structured output, resume), 2026-09-19:
`moonshotai/kimi-k2-0905:exacto`, `deepseek/deepseek-v3.2`, `qwen/qwen3-coder`.
Other models may fail turns that need tools.
