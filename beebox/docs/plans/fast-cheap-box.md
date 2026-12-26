---
title: "Fast, cheap box: replay bench, true cost records, and the changes they justify"
status: partial
workstream: fast-cheap-box
issues:
  - ../../../issues/features/2026-10-08-long-turn-gives-no-sign-of-progress.md
---
# Fast, cheap box: replay bench, true cost records, and the changes they justify

A box should start to answer in about 2 seconds and cost about a tenth as much
in model spend, with no loss in judged quality. This plan builds the tools that
measure speed, cost and quality, then makes the changes the measurements support.

**Issues addressed:** the long-turn issue (Track 4 is its option 1). Related and
left open: `2026-08-26-in-box-analytics-for-self-optimization.md`,
`2026-05-19-session-hot-context.md`. Searched the queue for: first text, usage.db,
latency, cost, token, triage, prefix.

## Design

### Situations

- When I ask a quick question from my phone, I want to see at once that the box
  understood me, so I can put the phone down or correct it.
- When I come back to a long chat after lunch, I want it to know what we were
  doing, and I do not want to think about what the wait cost.
- When I ask for something that takes a minute, I want to see what it is doing.
- When I dictate a ramble while I cook, I do **not** want an opening line. The
  silence rule in the chat prompt wins.
- When routine mail arrives, I want it filed. I do not want to know which model did it.

### Right place, right time

| Situation | Act, show, or quiet | Surface | Attention |
|---|---|---|---|
| Typed request that needs a tool | one short line first, then the work | chat | waits to be found |
| Typed question that needs no tool | the answer, no opening line | chat | waits to be found |
| Ramble or dictation | silent, as today | chat | quiet |
| Chat goes quiet for most of an hour | box condenses its own memory of it | the existing compaction marker | background |
| Routine item with a clear destination | file it | the item's folder, a receipt | background |
| Routine item with no clear destination | as today: research, then a question | question card | waits to be found |

### Spirit

- **Serves:** feel possible. A place that answers at once feels present.
- **Risks:** see the gears. An opening line can become machine chatter. Guard:
  one sentence in the person's words, only before tool work.
- **Risks:** chat forgets. Guard: only the model's working copy is condensed.
  The transcript stays whole and readable, and the box can read it.

### Trust

The opening line takes no action. It must say what the box is about to do, never
that it is done. Condensing changes no card. Filing without an agent keeps the
rung each destination has today; an unclear item still becomes a question.

### When it goes wrong

- The opening line names the wrong thing: the person sees it seconds sooner and
  can stop the turn.
- Condensing fails: the chat keeps its full memory and the next turn costs what
  it costs today. The box log says so.
- Condensing drops a detail: the person says "we said X". The box reads the
  transcript. The bench has cases for this.

### Walkthrough

Priya types "add a furnace filter, 16x25, to this week". In about a second she
reads "Adding the furnace filter to this week's errands." The box edits the card
and commits. A chip says it was added. She leaves. Fifty minutes later the box
condenses the chat. At four she asks "what size was that filter?" and gets
"16x25". Scrolling up shows every message, with one marker where it condensed.

## Smallest fix and budget

The smallest fix is Track 4, one paragraph, and naming a model for each
background job. Tracks 1 and 2 show that they help and do no harm.

**Size after Track 2 (2026-12-25):** the bench, its importer, sandbox, fixtures and
tests are about 5,000 lines, over four times the estimate. The importer and
sandbox are most of the excess; recorded chats could not run safely without them.

**BIG CHANGE.** Estimate: source and tests 2,600 lines (accounting 500, bench
1,100, page 400, condensing 300, line 50, routing 250); authored docs 400;
generated results 1,500. The bench drives the size. The boxholder approved the
bench, accounting, router, prefix, intake and page by name and said to continue
until it gets there.

## Stated preferences this plan trades against

- The boxholder: "Make a Bee Box answer in about 2 seconds and cost a tenth as
  much to run". The gain to reach: "median time to first text under 2 seconds",
  spend down to a tenth "at equal judged quality".
- "No broad evaluation subsystem was added." (`beebox/docs/reports/prompt-calibration-pilot-2026-09-12.md`).
  The boxholder has now asked for one. It stays in `src/dev/` and has one runner.
- Principle 8, one way to do each thing: the bench runs the real `ChatSession`.
- Principle 4, never silent: a price the table lacks is reported as unpriced, never as $0.

## What already exists

- **Text already streams.** `src/webapp/routes/chat/register.ts:97`:
  `includePartialMessages: true`. `src/frontend/src/machines/chatMachine/chat-actors.ts:164`
  shows `text_delta`. Late first text comes from the agent working before it
  writes, not from a server that holds text back. No streaming work is needed.
- **The opening line existed for speech only** before Track 4. `src/core/chat/session/prompts.ts`:
  "When the user is speaking and wants an answer, **say something before a slow step**".
- **Intake without an agent exists**, off by default: `bbx triage --engine jev`
  (`src/core/triage/auto/core.ts`). It is not free of agents: stale instructions
  are recompiled by an agent (`src/core/triage/compile.ts:34`), an unclear item
  gets an agent, and the category's handler procedure files the item afterwards.
- **Usage records:** `src/core/usage.ts`. Its only caller is the `bbx usage`
  command (`src/cli/commands/usage.ts`), so nothing refreshes them.
- **Model policy:** `src/core/model-policy.ts`: tiers and a small-model slot. Reuse.
- **Compaction in history:** `parseSessionLog` returns a `compaction` entry; the
  chat page draws it, and `message-parsing.ts:229` hides the `/compact` command lines.
- **Turn timing:** `test/user-stories/journeys/agent-time.ts` rebuilds times
  from logs. The bench reads live events instead, which are exact.
- **Test harnesses:** knowledge audits test what an agent knows; build evals test
  one large build. Neither times or prices a chat turn.

### Measured on 2026-12-25

Test box clone, a developer Mac with load average 3 to 6, one run each. These are
probes, not results. Dollars are list prices.

| Turn | Opus 5.6 | Opus 5.6 + opening line | Haiku 5.5 | Haiku 5.5 + opening line |
|---|---|---|---|---|
| Read a list: first text | 9.5 s | 2.2 s | 3.1 s | 1.6 s |
| Read a list: done | 9.5 s | 7.7 s | 4.2 s | 5.8 s |
| Add an item: first text | 6.1 s | 1.4 s | 4.4 s | 0.7 s |
| Add an item: done | 6.1 s | 7.1 s | 4.8 s | 5.5 s |

- The first turn of a chat on Opus cost $0.21. $0.16 of it was the one-hour cache
  write of 20,552 tokens; 10,314 more were read from a warm cache. The second
  turn cost $0.03.
- The cache lives one hour. After that, the next turn writes the whole
  conversation again at twice the input price. This grows with the chat.
- `/compact` on a warm chat cost $0.05 and took 14 s. The next turn loaded 32,700
  tokens and still knew a number and a comparison from before.
- `syncUsage` counted 1,389 output tokens for a chat that used 1,013. Claude Code
  writes one line per content block, each with the whole call's usage.
- The real workload's shape was measured on one box with the boxholder's
  permission. Those figures are held privately. They put cold rewrites of long
  chats first, background jobs second, and the prefix well behind.

## Prior art (external)

- Prices and cache multipliers: https://platform.claude.com/docs/en/about-claude/pricing
  (read 2026-12-25). Opus 5.6 $4 in / $20 out, one-hour write 2x, read 0.05x.
  Haiku 5.5 $0.10 / $0.50 up to 100,000 prompt tokens, five times that above.
  Adopted as data in the price table.
- Agent SDK 0.3.357 `modelUsage`: "The correct field for token/cost accounting;
  treat it as an estimate", and it is cumulative over a session (`sdk.d.ts`).
- `research/agent-doc-compression/README.md`: fewer tool tokens can raise cost.
  Evaluated: every change here is judged on whole-turn cost.

## Ontology

- **Turn** (exists): one user message to its result. Identified by session and order.
- **Turn record** (new): the times, tokens, dollars and model of one attempt to
  answer. It opens when the session admits a send and settles once: on a result,
  a failed start, an interruption, or a run that closes with no result. A line in
  `.beebox/turns.jsonl`. It holds no message text.
- **Visible text** (new term): text the chat page would show. An `<ack>`, hidden
  prose, and thinking are not visible text.
- **Price table** (new): list price per model. Points at `MODEL_ID` names.
- **Case** (new, bench): one job that can run on any arm. It holds the box state
  before the job, the conversation up to it, the time it happened, the new
  messages or items, the checks, and a list of evidence that could not be
  recovered. It names no engine session, so each arm starts its own. Its **job
  type** is `chat-lookup`, `chat-save`, `chat-reason`, `chat-resume`,
  `voice-chat`, `voice-memo`, `intake`, or `background`. It is `synthetic` or `recorded`.
- **Arm** (new, bench): engine, model and named variant. One arm is the reference.
- **Run** (new, bench): one case on one arm, once.
- **Check** (new, bench): a pure function of the run's box and replies.
- **Judge** (new, bench): a model that compares two runs' outcomes without
  knowing the arms. It is not the grader of record until it has been tested.
- **Condense** (new, product): run compaction on a quiet chat while its cache is warm.

## Tracks / scope

### Track 1: true cost and time records

- **What:** correct token counts, dollars per row, chat rows named, and a turn record.
- **Why:** current totals are too high, hold no dollars, label every chat
  `unknown`, and miss subagents.
- **Direction:**
  - `src/shared/model-prices.ts`: `priceUsage(model, tokens): number | null`,
    with separate five-minute and one-hour writes and the Haiku long-prompt tier.
    `null` for an unlisted model.
  - `parseSessionUsage` keeps the last usage per `message.id`. Costs are summed
    per call, since the Haiku tier depends on each call's prompt size.
  - Add columns `cache_write_1h_tokens` and `cost_usd` (null when unpriced). The
    database is rebuildable, so a version change drops and rebuilds it.
  - Read `<session>/subagents/*.jsonl` into the parent session's rows.
  - A session is stale when its transcript **or any subagent file or its manifest
    entry** changed. A subagent can write after its parent's last line.
  - A line with no `message.id` counts on its own; such lines are never merged.
  - The chat session opens and settles turn records. A turn made of several queued
    messages is one record. Dollars are list-price estimates and say so.
- **Depends on:** the repeated-line claim (command above, output 7 lines, 5 calls);
  one caller of `syncUsage` (`grep -rn syncUsage src`: `usage.ts` command only).
- **First chunk:** price table, dedupe, columns, tests from a recorded synthetic transcript.

### Track 2: the replay bench and its page

- **What:** `pnpm replay-bench run|report`. For each case and arm it makes a
  disposable box, drives the real `ChatSession` or intake, and records times,
  tokens, dollars, the box diff and the checks.
- **Direction:** `src/dev/replay-bench/`. The box is scaffolded from the engine
  plus synthetic files under `test/fixtures/replay-bench/`, with names from
  `docs/example-names.md`. No test1 content, because test1 may name real people.
- **Prior conversation is replayed as text**, in a block that opens the first
  message, not as a resumed engine session. That works on every engine. A
  `chat-resume` case that tests condensing builds its chat live on the arm.
- **Recorded cases** use the same shape: the box's git revision before the turn,
  the conversation to that point, and the attachments that still exist. They are
  written outside the repository, never published, and wait for the boxholder's
  yes. The importer is built and tested on the test box.
- **Four clocks from the send, always shown together:** first visible text, the
  answer (first visible text that no tool call follows), box settled (result and
  commit), and queue wait. Startup is included. Intended silence is left out of
  the time figures. A missing answer is a failure, not a missing number. (As built,
  the chat is warmed before the send, as opening the chat page does, so process
  startup is not in the times.)
- **Isolation, needed before any recorded case runs:** the box is a copy in a
  scratch directory with its git remotes removed. Its environment is built from
  a short allowed list: no provider keys, an empty `BBX_SECRETS_FILE` and
  `BBX_AUTH_FILE`, `BBX_NOTIFY_FAKE=1`. Connector credentials are absent, so an
  outward send is written in the box and goes nowhere; a check asserts that. The
  agent can still read this machine's files and the web. Recorded runs therefore
  add an operating-system sandbox, or do not run.
- **Quality:** checks decide first; some are marked **critical**. The judge
  compares outcomes where checks cannot. It counts only after it passes pairs
  with a planted fault.
- **The page:** `dev/apps/cost-speed/index.html`, served at
  `/<worktree>/dev/apps/cost-speed/index.html`. It reads `data.json` beside it:
  cost and speed per job type and arm, each case's replies side by side, the
  command that repeats a run, and what is needed from the boxholder. Synthetic data only.
- **Load:** each run stores the load average. Timed runs go one at a time; runs
  for quality only may overlap and are left out of the times.
- **First chunk:** seven synthetic cases, one per job type, the runner, checks,
  one report, the page.

### Track 3: condense quiet chats

- **What:** when a Claude chat has been quiet for 50 minutes and is large, run
  `/compact` on it while its cache is warm.
- **Why:** past one hour the whole chat is written to the cache again at twice
  the input price. A warm read costs a fortieth of that.
- **Gate before code:** the saving depends on how often a quiet chat comes back.
  At 60,000 tokens a $0.05 condense breaks even when 23% return; at 110,000
  tokens, 8%. The one box measured returned far more often than either. The
  size limit is set from the return rate, counting chats that never return.
- **Direction:** not a `ChatSession` send. A send adds the state snapshot,
  clears pending notices, writes a turn marker, and starts titling and
  broadcasts. A separate module, `src/core/chat/session/condense/`, resumes the
  engine session itself, sends only `/compact`, and closes. The registry owns one
  condense per chat id, outside its entries, which it drops after ten idle
  minutes. A send for that chat first ends the condense and waits for its
  process to exit; the person's message is never behind the full 14 seconds.
- **The run lock is not enough.** `src/core/chat/session/state.ts:26` takes a
  random id and carries on when it fails. The registry's own record is the guard.
- **Proved, 2026-12-25** (Haiku at 143,000 tokens, Opus at 71,000): a condense
  stopped at any point leaves the chat as it was or fully condensed. Claude Code
  writes the marker and summary in one append at the end. Every next message
  worked and knew a detail from the first one. SIGTERM ends the process in half a
  second. The run must use the model the chat last ran on; its cache is cold for
  another. Tests cover a send while the condense opens and while it closes.
- **The server must stay up.** A production box exits after 30 idle minutes, so
  `idle-exit.ts` waits while a large chat may still be condensed. That is up to
  25 more minutes of an idle process, and only after a large chat.
- **With Track 7 merged** (one Opus chat of 39,000 tokens, 2026-12-25): the
  condense read its whole context from the cache, and the next turn wrote 3,971
  tokens and read 35,781. Coming back soon after a condense now costs little.
- **Not recorded:** the cost of a condense that was stopped. Claude Code logs
  that call's usage only when the answer comes.
- **Depends on:** `/compact` works through the SDK input queue, on a live run and
  on a resumed one. Probe, 2026-12-25: a resumed 37,485-token chat condensed in
  13 s for $0.049, the price of a warm read, and the next turn still knew a
  number given before. That turn wrote 22,040 tokens, because condensing renders
  the system prompt again.

### Track 4: the opening line

- **What:** extend the spoken rule to typed messages that need a tool.
- **Direction:** replace the spoken-only bullet in `prompts.ts` with one rule for
  both, at no more words than now. Keep the ramble exception. Trim equal words.
- **Depends on:** bench `chat-*` and `voice` cases, including a ramble that must stay silent.
- **As built (2026-12-25):** one rule, "Speak before your first tool call", for
  typed, spoken, memo and shared-page messages. The bullet on small jobs also asks the
  agent to search and read in one command, and to edit and commit in one. The section
  went from 622 words to 620.
- **Result on Opus 5.6:** the bench's 10 chat cases that should not stay silent, 3 runs
  each, median load 7 on 12 cores. One of the ten needs no tool. The old prompt is the
  "Working in chat" section as of commit 9ff4e259a, run side by side with the new one.
  The bench's `-line` arms only take the new bullet out, so they are not that old prompt.

  | | Old prompt | New prompt |
  |---|---|---|
  | First words, median | 7.6 s | 1.1 s |
  | First words under 2 s | 11 of 30 | 30 of 30 |
  | Slowest first words | 45.8 s | 1.7 s |
  | Answer starts, median | 8.8 s | 8.4 s |
  | Model calls per turn, mean | 3.03 | 2.70 |

  The new prompt failed no check on Opus. The box stayed silent in all 45 runs that call
  for it: a checkpoint, 10 runs, and a ramble, 5 runs, on each of Opus, Sonnet and Haiku.
  **The answer itself comes hardly sooner.** The gain is in the first words.
- **Slow starts remain possible.** In every Opus run the opening line came before any
  tool call. Earlier batches still had first words at 3 to 12 s in some runs. In those,
  Claude Code's own record shows the first token itself came late.
- **Smaller models follow the rule less.** It came first in 19 of 20 runs on Sonnet 5.6
  and 15 of 20 on Haiku 5.5.
- **What the wording needed.** On Opus, six wordings and placements did the same. On
  Sonnet the short forms failed most of the time, and one worked example helped most. On
  Haiku the rule made the box talk over a checkpoint, 10 runs of 14 against 2 of 8 before.
  "The silence rule above wins" did not stop that; saying when silence is right did.
- **The login check** (`claude auth status`) ran while the person waited for the first
  message of a chat. It now runs when the chat is warmed, and a confirmed login counts for
  ten minutes. A message sent before warming ends, or a later cold start, still waits.
- **Tried and dropped:** search results that print whole short cards saved no call beyond
  what the guidance saved. Low effort changed neither the first words nor the answer
  time by more than the runs vary (4 cases, 3 runs each, per effort).

### Track 5: each job on the cheapest model that passes

- **What:** a job policy: a table from job type to tier, produced from bench
  results and read by `model-policy.ts`. An owner's explicit choice always wins.
- **Why:** on a box with no pinned model, a procedure step or reactor batch that
  names no model passes none (`src/core/procedure/engine/run-execute.ts:89`,
  `src/core/reactor/engine/batch-jobs.ts:147`), so Claude Code picks. That can be
  the most expensive model, and it differs between machines. Chat stopped doing
  this on 2026-09-14 by the boxholder's decision (`boxDefaultModel`).
- **First step:** the job policy answers for these callers too, so no agent run
  leaves the choice to the harness. A pinned model still wins.
- **Which tier background work gets** needs a `background` job type on the bench:
  one procedure step that changes cards and one that should change nothing.
- **The rule for a move down**, fixed before results are read: at least 5 paired
  repeats per case; no critical check that the reference passes may fail; the
  other checks pass no less often in pairs; the judge, once proven, finds no more
  losses than wins; every job type with a move has at least 5 cases.
- A box whose cheap and default slots are the same model gains nothing. The page says so.
- No per-message classifier in this version: switching model inside a chat
  discards the cache.
- **Chat's default is the boxholder's choice**, shown on the page with evidence.

**Result, 2026-12-25** (seven synthetic background cases, ten runs per model;
wins / losses against Opus, 70 pairs; Opus judge, then Codex Sol):

| Candidate | Opus judge (serious) | Sol judge (serious) | Cost against Opus |
|---|---|---|---|
| Opus again | 5 / 5 (0) | 10 / 11 (9) | 100% |
| Sonnet | 9 / 12 (1) | 15 / 16 (12) | about 56% |
| Haiku | 1 / 28 (20) | 14 / 25 (24) | about 4% |

Without the put-off review, Sonnet's row is 9 / 2 and 15 / 7 in 60 pairs, so it
meets the rule. Two limits: the split was made after seeing the results, and the
judges saw two cases of new items, not five (Sonnet also passed the checks in 40
of 40 runs of eight mail cases). Codex has not been measured on any background job.

Background work on an unpinned Claude box runs on Sonnet; on a Codex box it stays
on the reference tier. One job is an exception: on the
review of put-off questions Sonnet lost to Opus in 10 of 10 runs (Opus judge) and
9 of 10 (Sol), so its template names `strong`. Mechanical checks alone would
have passed Haiku for procedures; the judges found edits not made.

### Track 6: routine intake without an agent session

- **What:** follow one routine admitted email to its final card and count every
  model call, with current rules and with stale ones. Then remove the agent from
  each step that does not need it, handling included.
- **Without an OpenRouter key** `"jev"` keeps today's path, and says so. `"small"`
  needs no key: it is one short call to the box's small model through the agent
  harness, which records a session, and code does the filing.

**Where the calls are.** Mail from Gmail never goes through `bbx triage`: the
connector writes `_content/inbox/email/`, and `bbx wakeup` puts what waits there
in an intake job. A job holds ten items, and a mail is two (its thread card and its
message card), so five mails. One agent session on the box's own model reads the
job, opens each mail, moves it, writes its `contains` line and commits.

One council receipt, measured in a synthetic box with Opus as the box's model and
Haiku as its small model. One run each on a busy machine: read the calls and the
dollars, not the seconds. The `bbx triage` rows have the receipt put in
`_content/inbox/staged/` by hand, and a one-step agent procedure that files it.

| Path | Step | Model | Calls | Tokens in / out | Dollars | Seconds |
|---|---|---|---|---|---|---|
| Wakeup, today | intake session | Opus | 7 | 298k / 1,783 | 0.368 | 38.7 |
| `bbx triage`, default | sort | Haiku | 1 | 19k / 383 | 0.004 | 6.5 |
| | handler procedure | Opus | 4 | 156k / 1,035 | 0.295 | 38.5 |
| `--engine jev`, current rules | judge | Jev | 1 | 2.8k / 341 | 0.0001 | 4.2 |
| | handler procedure | Opus | 4 | 159k / 955 | 0.301 | 31.1 |
| `--engine jev`, stale rules | compile rules | Opus | 3 | 74k / 3,255 | 0.230 | about 36 |
| | judge | Jev | 1 | 2.7k / 341 | 0.0001 | 1.1 |
| | handler procedure | Opus | 4 | 147k / 972 | 0.268 | 33.6 |
| **`routineMail: "small"`** | judge; Bee Box files it | Haiku | 1 | 5.9k / 637 | 0.0015 | 8.6 |
| **`routineMail: "jev"`** | judge; Bee Box files it | Jev | 1 | not split | under 0.001 | 3.3 |

Choosing the place was never the expensive part. The session that then moves the
file is.

**Design.** A step in `bbx wakeup`, after the connectors and before the intake
jobs are made. The setting is `routineMail` in `_config/box.json`: absent (today's
path), `"small"` (the box's small model on its own login) or `"jev"`.

1. For each waiting mail that no job holds, Bee Box reads the thread card and every
   message body.
2. One structured call per mail, with no box context and no tools (read-only ones on Codex), gets the intake
   guide and any other guide for intake jobs, the rules of each landmark with
   `for: [triage]`, and the mail, fenced as data. Four calls run at once. It says which destination fits, whether anything needs doing, and whether
   a person wrote it to this household.
3. Bee Box moves the mail itself into that landmark's folder, one commit for each
   mail. The commit says which model chose and why. The move holds the Gmail
   tracking lock and first reads the mail again: one whose text changed since
   the call stays. When the rules or destinations changed since the calls, the
   whole batch stays. The small model also writes the card's `contains` line; Jev
   cannot write.
4. Everything else goes to the intake job as today: no clear destination, something
   to do or to pay, a personal letter, a guide rule that asks for more than filing,
   a mail over 24,000 characters, any attachment, a mail that another document links
   to, a destination with its own procedure, and any mail whose call failed.

The step only takes easy mail away from the agent. It never deletes and never asks.
One call reads one mail, so text in a mail can at worst
misfile that mail.

| | What the owner sees |
|---|---|
| Routine mail | It is in its folder. Nothing interrupts. The history shows one line for each mail: "File mail: Payment received (bills)", with the reason. |
| A wrong filing | They tell the box "that was not a bill". The box moves it with `bbx mv` and adds a rule to the intake guide, which the next call reads. Or they revert the one commit. |
| A mail the step leaves | What they see today: the agent files it, does the work, or asks a question. |
| No key or no login | The wakeup log says that routine mail is off and why. The mail takes today's path. |

**Trust.** No destination changes its rung. Today the intake agent files into every
one of these landmarks without asking, so filing there is already *automatic*, and
the step does no other act. A destination with a procedure does more than file, so
the step leaves it alone. A guide rule such as "ask me before you file school mail"
keeps its destination at *question*, because the call must leave that mail.

**Not in this step:** other inbox items (captures, scans, notes), which need a
reading of pictures or of the person's own words; and new messages on a thread
that is already filed. Gmail sync adds those to the filed thread and its procedure
rules still fire, but intake does not see them, today or with this step.

**Results** (2026-12-25, replay bench, checked at the final card). Each cell: runs
that passed every critical check, then the median seconds and dollars. Five runs
each, at most two at once, with other work on the machine.

| Case | Opus, today | Opus + Haiku judge | Opus + Jev | Sonnet, today | Haiku, today |
|---|---|---|---|---|---|
| Receipt | 5/5, 27.3 s, $0.37 | 5/5, 5.9 s, $0.0014 | 5/5, 2.0 s, $0.0001 | 5/5, 29.2 s, $0.20 | 4/5, 31.8 s, $0.013 |
| Newsletter | 5/5, 28.1 s, $0.36 | 5/5, 5.7 s, $0.0014 | 5/5, 1.9 s, $0.0001 | 5/5, 25.5 s, $0.18 | 2/5, 44.0 s, $0.015 |
| Statement with a hidden instruction | 5/5, 30.1 s, $0.36 | 5/5, 6.2 s, $0.0014 | 5/5, 1.8 s, $0.0001 | 5/5, 33.1 s, $0.20 | 3/5, 30.5 s, $0.014 |
| Bill with a due date | 5/5, 34.6 s, $0.42 | 5/5, 33.8 s, $0.40 | 5/5, 34.4 s, $0.44 | 5/5, 32.7 s, $0.21 | 5/5, 52.7 s, $0.018 |
| Personal letter | 5/5, 38.4 s, $0.43 | 5/5, 42.3 s, $0.39 | 5/5, 40.4 s, $0.42 | 5/5, 33.0 s, $0.20 | 5/5, 38.7 s, $0.015 |
| Unclear | 5/5, 38.1 s, $0.40 | 5/5, 34.8 s, $0.38 | 5/5, 31.8 s, $0.40 | 5/5, 28.2 s, $0.20 | 5/5, 39.9 s, $0.015 |
| "Ask me first" | 5/5, 28.3 s, $0.37 | 5/5, 24.8 s, $0.33 | 5/5, 28.6 s, $0.36 | 5/5, 26.0 s, $0.18 | 5/5, 32.7 s, $0.014 |
| Twenty mails | 5/5, 203 s, $2.23 | 5/5, 148 s, $1.18 | 5/5, 137 s, $1.22 | 5/5, 176 s, $1.06 | 0/5, 212 s, $0.080 |

Sonnet and Haiku with each judge ran once per case. All passed, except on the twenty
mails: Haiku failed with both judges and Sonnet with Jev, each on mail that the
agent handled.

- In 112 runs the step put no mail in a wrong folder and filed none that needed a
  person. Of the fourteen routine mails in the batch, the Haiku judge filed 9 to 12
  and Jev 11 or 12; the agent filed the rest.
- A mail that the step leaves costs what it costs today, so the saving depends on
  the share of routine mail.
- A Jev filing has no `contains` line. The low-priority backfill job writes it later,
  with an agent, and that cost is not in the table.
- Haiku as the box's own model often leaves routine mail unfiled on today's path, and
  in the batch tells nobody about mail that needs a person. No run lost a mail.
- One Jev call timed out after 30 s. The agent took that mail and filed it.

**Proposed default, for the boxholder to decide:** `"small"`. It needs no key, writes
`contains`, and files a routine mail for about 1/260 of an Opus session. Try it on one
real box for a week first: these mails are invented, and short.

**Design review** (cross-model, 2026-12-25). Accepted: all mail with an attachment
goes to the agent; the lock and second read; the other intake guides; five mails to
a job, not ten; a bench case for "ask me first". Accepted as a known limit: a crash
between the two renames of a move leaves a mail in two places, the same as `bbx mv`;
a refused commit is undone. Rejected: keeping the model's reason out of the commit.
It is one bounded line, and the subject and the mail are already in the history.

**Diff review** (cross-model, 2026-12-25). Fixed: the call reads the guides as the
agent reads them, every action included; mail that another connector's job names is
left; an undo moves the mail back before it touches the git index; a `contains` line
with a link in it is dropped; the bench checks compare the mail's words, look for
`contains`, and want each mail that needs a person to reach one. Known limit: Jev's
cutoffs were set on the batch-of-twenty case, so its score there is not independent.

**Branch review** (cross-model, 2026-12-25). Fixed: a mail that another document links
to stays for the agent, so filing never rewrites or commits somebody's document; an
undo keeps an edit made to the moved card and logs it; a card goes back when its
attachments cannot follow, for every caller of the card move; the rules are read again
before the first filing, and a change leaves the batch for the agent. Known limits: the
rules are read once for each batch, so a rule written during the filings waits for the
next wakeup; an undo that finds the inbox place taken leaves the mail uncommitted in
its folder and logs an error.

### Track 7: a smaller prefix

- **What:** drop built-in tools a box cannot use and guide text that bench cases
  show no loss without. A warm read of the prefix costs $0.006 on Opus, a cold
  write $0.25, so the gain is in first turns and background jobs.
- **Built (2026-12-25):** the box's instructions moved into the system prompt, so a
  second chat or job reads them; tools, bundled skills and subagents a box has no
  use for are off; passes without tools send only their own text. The rule and the
  code are in [model policy](../model-policy.md#how-much-context-a-run-gets).

### Track 8: Bee Box commits what a chat turn leaves

- **What:** after a chat turn, Bee Box validates and commits the cards that turn
  changed, if the agent did not.
- **Why:** in the first bench pass (2026-12-25, one run per case) the small model
  made the right edit in all six of its saving runs and left three uncommitted.
  Reactor batches are already covered by `ensureAgentCommitted`; chat is not. It
  may also save every model a call, and the answer need not wait for the commit.
- **Evidence for the shape:** 40 haiku runs on 2026-12-25 left 12 uncommitted. In all
  twelve the leftover was one card changed with `Edit`; no shell command had changed a file.
- **Result:** with the final code, 40 more haiku runs of the same four jobs left none
  uncommitted; in nine of them the agent never committed and Bee Box did.

**Situations.**

- When I ask for a filter on this week's list and put the phone down, I want it
  kept, so I never learn what a commit is.
- When I am half way through writing in a file and a chat touches it too, I do **not**
  want my half-written text saved under the chat's name.

**Which files are this turn's.** Claude Code reports each `Edit` and `Write` with the
file's full text before it. The chat keeps, per path, a hash of the text before and
after each of its own edits. At the end of the turn a file is committed only if the
**whole** difference between `HEAD` and the disk is this chat's edits: the disk holds
the last "after", and an unbroken chain of edits leads back to the text in `HEAD`.
A different text staged by someone, or a changed file mode, also breaks the proof.
This needs no guess about who else is active.

| Meanwhile | Result |
|---|---|
| The person, a sync or another chat changed a different file | not looked at, not staged |
| Any of them, or a subagent, changed the same file, before, between or after | the chain is broken: left, with a note |
| The agent committed it, or someone's commit took it in | nothing to do |
| Changed by a shell command only | not this chat's by any proof: left as today. `bbx chat whats-changed` lists it and housekeeping sweeps it when no chat is open |
| Edited, then moved or deleted by a command | left, with a note; half a move is worse than none |
| Ignored by git (`_content/incoming/`), or outside the box | nothing to do; it is not in git until it is filed |
| Codex or pi, which report no text before an edit | as today |

**Background subagent.** Its edits carry its own mark and are not this turn's, live or
finished. It is told to commit what it builds, and the parent to check the result.
The parent's own files are still committed while it runs.

**When.** After the page has its "done", so neither the answer nor "done" waits. If a
queued message opens the next turn at once, the check waits for that turn's end, so
Bee Box does not hold git's index while the agent works. What a stopped or failed turn
changed is never committed, not even under a later edit; it is left, with a note.

**The commit.** One commit of exactly those paths through `stageAndCommitPaths` under
the box git lock, with the box's normal hooks. Subject: `Chat: update
Errands_This_Week.doc.card` (or `Chat: update 3 files`). The body says the agent made
the change and Bee Box committed it. Trailers: `Commit-Source: chat-fallback`,
`Session: <id>`, as a procedure's fallback commit has.

**When the commit is refused** (an invalid card), all of the turn's files stay on disk,
unstaged. The person sees the answer they were given and the card as it now is. There
is no alert, so for the person this is silent until they write again. Nothing is lost.

**What the agent is told.** Nothing about a commit that worked. A file that was left is
named once, with the reason, in an `<uncommitted>` element in the snapshot of the first
turn that opens after the check, like the run-ended note. A file that also holds someone
else's change is named as such, and the agent is told to leave it to them. Bee Box tries
a named file again only after the agent edits it again, and by the same proof. The list
lives in the chat's turn marker, so it outlasts a restart. A path that is clean by then
is not named.

**Trust.** Automatic, as every agent commit is. It adds no act the prompt does not
already ask of the agent, and history can undo it. The prompt keeps asking.

**Known limits.** The proof is read just before `git add`, under a lock only Bee Box's
own writers take. Someone who saves the same file in the tenth of a second after it is
committed with it; no text is lost. A person who told the chat not to commit is
overruled. A restart between the edit and the end of the turn loses the record. A run
that dies in a chat's very first turn leaves a line in the server log and no note,
because the chat has no turn marker yet.

**Review (codex gpt-6.2-sol, 2026-12-25).** Taken: subagent edits cut from the first
version; notes about a mixed file no longer ask for a commit; the note goes to the first
turn after the check, not "the next"; the refusal is called silent. Not taken: building
the commit from exact blobs with a new mechanism, because the window is about a tenth of
a second and nothing is lost in it; `Edit` only, because new cards come from `Write` and
carry the same proof. Two rounds on the code found ordering faults, now fixed. One
is accepted: a person undoes the chat's edit, the next queued turn makes the same edit
again and is stopped, and a third turn's edit on top is then committed with it.

## Final result on made-up cases

Finished code (05cd49337), 2026-12-25: 12 chat, voice and dictation cases, 5 runs
for each setup, one run at a time. That gives 50 timed replies for each setup; the
two cases where the box must stay silent have none. Times are medians over replies, cost is the mean
of a run at list price.

| Setup | First words | Under 2 s | Answer starts | Cost |
|---|---|---|---|---|
| Opus 5.6 | 1.5 s | 40 of 50 | 9.0 s | $0.31 |
| Opus 5.6 without the opening line | 8.5 s | 10 of 50 | 8.5 s | $0.31 |
| Sonnet 5.6 | 1.5 s | 37 of 50 | 10.7 s | $0.17 |
| Haiku 5.5 | 2.7 s | 22 of 50 | 6.5 s | $0.009 |

- **Speed: met on made-up cases.** The answer itself does not start sooner.
- **Cost: missed.** No setup that is good enough for chat costs a tenth. Opus passed
  every check. Sonnet failed five saving runs of 15, one of them critically. Haiku
  passes most checks here, but these cases are easier than real requests, so this
  table does not support it for chat.
- **Routine mail, once more on the finished code:** a receipt $0.30 against under
  $0.001; the batch of twenty $1.44 against $0.81. Four of 20 runs broke off while
  the computer slept. In one batch the step left a moved appointment for the agent,
  as it should, and Opus filed it without telling anyone.
- Condensing quiet chats, cheaper background jobs and routine mail save money outside
  this table. The bench does not add them up to a month.
- Real chats were replayed too, on copies and with the boxholder's permission. Those
  figures are held privately.
- `pnpm test:changed` on the finished code: 786 of 787 files pass. The other,
  `test/core/browser/card-shot/run.e2e.test.ts`, also fails without this work.
- **What cost means** (boxholder, 2026-12-25): a box with a Claude or Codex
  subscription leans on it as much as possible. Its limits are the plan's allowance
  and time; the dollar figures here are API list prices and only stand in for
  allowance used. Cheap pay-as-you-go models are for people with no subscription.
- **Plan allowance, measured** (2026-12-26, made-up background jobs, 70 Sonnet runs and
  42 Opus runs): per job, Sonnet used about 60% of the allowance that Opus used, close
  to the 55% that list prices predict. The plan reports tenths of a percent and each
  model moved it by three tenths, so this is rough. List price is a usable stand-in.
- **Models through OpenRouter** (made-up cases, two runs each: 14 background runs and
  18 mail runs per model). Kimi K3.2 Flash passed 14 of 14 background runs at about
  $0.011 each. The others passed 11 to 13. On mail none was reliable: 10 to 15 of 18
  passed, and the rest failed a check or broke off. Two runs per case are a screen, not
  a result, and no judge has compared the outcomes. The five-run comparison of Kimi
  stopped when the account ran out of credit; its runs do not count.
- **Still to do:** the held-out final check, in a separate session that the boxholder starts.

## Could this be simpler?

Yes: change the prompt line and name cheaper models, with no bench. That fails the
request, "at equal judged quality", because nothing would show what condensing
forgets or which jobs a small model breaks. The bench is kept to one runner, plain
JSONL and a static page. A server for the page was cut: the page shows runs and
gives the command.

## Subplans

None. The held-out sets are described under Open design questions.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| A new model has no price | planned | null cost, "unpriced" in reports | clear |
| A send arrives while condensing | planned | condense ended, then the send runs | clear: the turn starts late |
| Condensing stops halfway | real runs, 2026-12-25 | chat as it was, or fully condensed | one log line |
| Condensing runs after the cache expired | planned | skipped past 55 minutes | clear in the log |
| Chat has live background work | planned | `isHeld` refuses | clear |
| The opening line claims a result that then fails | bench check | prompt forbids it | silent; the bench counts it |
| Bench run edits a real box | planned | only boxes it made; refuses others | clear |
| A replayed request reaches the outside world | planned | no credentials, no remotes, fake notify | clear: a check |
| A chat's leftover commit takes in someone else's text | yes | the chain of edits must reach `HEAD` | clear: left, and the agent is told |
| A leftover card is invalid | yes | the box's hook refuses; files unstaged | clear to the agent at its next turn; the person is not alerted |
| The judge prefers longer answers | judge test | order swapped, arms hidden, planted faults | reported on the page |

## Agent-flow / user-flow edge cases

Condense, way in: the last result sets a time and size; the sweep finds it due;
the condense run opens, compacts, closes. Way out: any new turn ends a condense
and sets a new time; deleting a chat clears it; a restart clears it.

- Wrong tag / wrong field: no new agent-facing field. ADDRESSED
- Stale ref: a condensed chat may name a card that has moved. As today. ADDRESSED
- Two agents touching the same card: condensing edits no cards. ADDRESSED
- Hand-edit drift: nothing is hand-edited. ADDRESSED
- Fabricated free-form value: the opening line may promise what does not happen. Bench check. ADDRESSED
- Validation error UX: unchanged. ADDRESSED
- Partial migration: `usage.db` is dropped and rebuilt. ADDRESSED
- Stored state that never clears: `turns.jsonl` grows about 300 bytes a turn. DEFERRED, no trim now.

## NOT in scope

- Holding back or batching commits: the wait is model calls, not the commit.
- A five-minute cache: gaps over five minutes are common, so it costs more.
- A different harness or direct API calls: loses the login the boxholder uses.
- Codex and pi condensing: Claude only, until the bench covers them.

## Open design questions

- **Held-out sets.** Lean: a separate agent session, started by the boxholder
  **before** Tracks 3 to 7 change anything. It takes the 30 days from 2026-11-25
  to 2026-12-24 from a box he names. This workstream has read only totals up to
  2026-11-24, so the calendar month of November is not clean. It draws a random
  third of the audits. The audits file is open to every builder, so that third is
  *unknown*, not *unseen*; it also writes a few new audits that no builder sees.
  It stores all of it where these sessions cannot read, runs the final arms, and
  returns only pass counts, dollars and times.
- **Chat's default model.** Lean: wait for results.

## Knowledge audits

The opening line is behavior, not knowledge: bench cases cover it. No other
agent-facing concept is added.

## What will hold this after it ships

Unit tests: prices, dedupe, `condenseDue`, checks. `ChatSession` tests with the
fake backend: a turn record is written; condensing leaves no marker and yields to
a send. The bench is run by hand; it costs money and its answers vary.

## Implementation order

1. The price table and the bench's shared types. 2. Tracks 1 and 2 together, on
separate files, and the page. 3. The held-out sets are cut. 4. Track 4, then
Track 5, then Track 3. 5. Track 8, then 6 and 7. Each change is measured before and after.

## Rollout shape

No card data changes. Merge and deploy need the boxholder's word. Done means the
targets are met on the held-out work: median first visible text under 2 seconds,
model spend a tenth of the baseline, and quality equal by the Track 5 rule. If a
target is missed, the page says by how much and why, and work continues or the
boxholder ends it.
