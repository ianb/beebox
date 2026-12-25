---
title: "Fast, cheap box: replay bench, true cost records, and the changes they justify"
status: active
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

The smallest fix is Tracks 3 and 4: one timer and one paragraph. They need
Tracks 1 and 2 to show that they help and do no harm.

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
- **The opening line exists for speech only.** `src/core/chat/session/prompts.ts`:
  "When the user is speaking and wants an answer, **say something before a slow step**".
- **Intake without an agent exists**, off by default: `bbx triage --engine jev`
  (`src/core/triage/auto/core.ts`). It calls an agent only when the
  classifier's outcome is not a destination.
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

- The first turn of a chat on Opus cost $0.21; $0.16 of it was the cache write of
  a 31,000-token prefix. The second turn cost $0.03.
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
- **Turn record** (new): the times, tokens, dollars and model of one turn. A line
  in `.beebox/turns.jsonl`. It holds no message text.
- **Price table** (new): list price per model. Points at `MODEL_ID` names.
- **Case** (new, bench): a starting box, one or more messages, and checks. Its
  **job type** is `chat-lookup`, `chat-save`, `chat-reason`, `chat-resume`,
  `voice`, or `intake`.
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
  - The chat pump writes a turn record at each result.
- **Depends on:** the repeated-line claim (command above, output 7 lines, 5 calls);
  one caller of `syncUsage` (`grep -rn syncUsage src`: `usage.ts` command only).
- **First chunk:** price table, dedupe, columns, tests from a recorded synthetic transcript.

### Track 2: the replay bench and its page

- **What:** `pnpm replay-bench run|report`. It copies a synthetic box per run,
  drives the real `ChatSession` or triage, and records times, tokens, dollars,
  the box diff and the checks.
- **Direction:** `src/dev/replay-bench/`: `cases/`, `arms.ts`, `run.ts`,
  `checks.ts`, `judge.ts`, `report.ts`. The box is scaffolded from the engine
  plus synthetic files under `test/fixtures/replay-bench/`, with names from
  `docs/example-names.md`. No test1 content, because test1 may name real people.
- **Two time measures, always shown together:** first text, and the answer (the
  first text no tool call follows). An opening line can improve only the first.
- **Quality:** checks decide first. The judge compares outcomes where checks
  cannot. The judge is tested on pairs with a planted fault before its verdict counts.
- **The page:** `dev/apps/cost-speed/index.html`, served at
  `/<worktree>/dev/apps/cost-speed/index.html`. It reads `data.json` beside it:
  cost and speed per job type and arm, each case's replies side by side, the
  command that repeats a run, and what is needed from the boxholder. Synthetic data only.
- **Load:** each run stores the load average. Runs that are timed go one at a time;
  runs for quality only may overlap and are excluded from times.
- **First chunk:** six cases, the runner, checks, one report.

### Track 3: condense quiet chats

- **What:** when a Claude chat has been quiet for 50 minutes and holds more than
  60,000 tokens, resume it, run `/compact`, and close it.
- **Why:** past one hour the whole chat is written to the cache again at twice
  the input price. While warm, reading it costs a fortieth of that.
- **Direction:** a `CondenseSchedule` in `src/core/chat/session/registry/`, held
  in memory and checked by the existing 60-second sweep. A pure function decides:
  `condenseDue({ quietMs, contextTokens, engine, held, condensedSinceTurn })`.
  It takes the same run lock as a send. A send that arrives meanwhile queues.
- **Must not:** record a turn marker, start a title pass, count as the person's
  activity, or publish a "done" to the page.
- **Not kept over a restart.** The cost of a miss is today's cost.
- **Depends on:** `/compact` works through the SDK input queue, on a live run and
  on a resumed one. Probe, 2026-12-25: a resumed 37,485-token chat condensed in
  13 s for $0.049, which is the price of a warm read, and the next turn still
  knew a number given before. That next turn wrote 22,040 tokens, because
  condensing renders the system prompt again.

### Track 4: the opening line

- **What:** extend the spoken rule to typed messages that need a tool.
- **Direction:** replace the spoken-only bullet in `prompts.ts` with one rule for
  both, at no more words than now. Keep the ramble exception. Trim equal words.
- **Depends on:** bench `chat-*` and `voice` cases, including a ramble that must stay silent.

### Track 5: each job on the cheapest model that passes

- **What:** background jobs name a tier from bench results; chat gets a
  recommended default. Uses the existing tiers in `model-policy.ts`.
- **Why:** background agent work with no named model runs on the box default or stronger.
- **Direction:** decided by results. A tier moves down only when every check
  passes at least as often as the reference over 5 repeats. No per-message
  classifier: a wrong guess is felt by the person, and switching model inside a
  chat discards the cache.
- **Chat's default is the boxholder's choice**, shown on the page with evidence.

### Track 6: intake without an agent

- **What:** measure `--engine jev` against the agent path on bench intake cases;
  if it passes, propose it as the default.
- **Depends on:** an OpenRouter key granted to the box that uses it.

### Track 7: a smaller prefix

- **What:** measure what leaving out unused built-in tools and guide sections
  does to whole-turn cost. Lowest priority: a warm read of the prefix costs $0.006 on Opus.

## Could this be simpler?

Yes: change the prompt line and add the timer, with no bench. That fails the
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
| A send arrives while condensing | planned | queues behind the run lock | clear: the turn starts late |
| Condensing fails or times out | planned | run closed, logged, chat unchanged | clear in the log |
| Condensing runs after the cache expired | planned | skipped past 55 minutes | clear in the log |
| Chat has live background work | planned | `isHeld` refuses | clear |
| The opening line claims a result that then fails | bench check | prompt forbids it | silent; the bench counts it |
| Bench run edits a real box | planned | only boxes it made; refuses others | clear |
| The judge prefers longer answers | judge test | order swapped, arms hidden, planted faults | reported on the page |

## Agent-flow / user-flow edge cases

Condense, way in: the last result sets a time and size; the sweep finds it due;
the chat resumes; `/compact` runs; the run closes. Way out: any new turn clears
the entry and sets a new one; deleting a chat clears it; a restart clears it.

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

- **Held-out sets.** Lean: a separate agent session, started by the boxholder,
  takes the newest full month by date from a box he names, and picks a third of
  the audits with a random seed it keeps. It stores both where this workstream's
  sessions cannot read, runs the final arms itself, and returns only pass counts,
  dollars and times. This workstream has read nothing dated 2026-11-25 or later.
- **Chat's default model.** Lean: wait for results.

## Knowledge audits

The opening line is behavior, not knowledge: bench cases cover it. No other
agent-facing concept is added.

## What will hold this after it ships

Unit tests: prices, dedupe, `condenseDue`, checks. `ChatSession` tests with the
fake backend: a turn record is written; condensing leaves no marker and yields to
a send. The bench is run by hand; it costs money and its answers vary.

## Implementation order

1. Track 1 first chunk. 2. Track 2 first chunk and the page. 3. Tracks 3 and 4,
each measured before and after. 4. Tracks 5, 6, 7 by result.
Tracks 1 and 2 touch separate files and may run together once `priceUsage` exists.

## Rollout shape

No card data changes. Merge and deploy need the boxholder's word. Done when the
page shows each job type before and after, and the held-out run has reported.
