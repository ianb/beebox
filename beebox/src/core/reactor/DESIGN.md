# Reactor Design

The reactor is the main orchestration loop that turns pending job cards into completed work. It coordinates syncing external sources, discovering jobs, dispatching them to agents or the procedure engine, and flushing results outbound.

## Flow

```
  ┌─────────────────────────────────────────────────┐
  │                  runReactor()                    │
  │                                                  │
  │  1. Acquire PID lock                             │
  │  2. Loop (up to maxCycles):                      │
  │     ┌──────────────────────────────────────────┐ │
  │     │           runOneCycle()                   │ │
  │     │                                          │ │
  │     │  a. bbx wakeup (sync external sources)    │ │
  │     │  b. generateDocs (refresh agent docs)    │ │
  │     │  c. findJobCards (scan _bookkeeping/jobs/)         │ │
  │     │  d. Agent processing (batch)             │ │
  │     │  e. Count processed among those sent     │ │
  │     └──────────────────────────────────────────┘ │
  │  3. bbx engine finalize (flush outbound)                 │
  │  4. Release lock                                 │
  │  5. Optionally poll (sleep → recurse)            │
  └─────────────────────────────────────────────────┘
```

## Processing

### Batch jobs (default)

The pending jobs that fit the prompt budget are described in a single prompt and processed by one agent session. The agent works through them sequentially, calling `bbx finish` after each. This is efficient for small, independent jobs — one session startup cost amortized across many jobs.

The prompt is bounded (a 300-item intake job once made a 3 MB prompt the model refused):

- **Per job:** refs are pasted in order up to `JOB_INLINE_BUDGET_BYTES` (40 KB); the ref that would cross it and every ref after it are listed under "Not pasted in (open these with your tools)" with their sizes.
- **Per batch:** `selectBatch` measures each choice on the assembled prompt, framing and separators included, against `BATCH_PROMPT_BUDGET_BYTES` (160 KB). The oldest job (discovery order: normal before low, oldest first) is always sent: in full, else with every ref listed, else given by path (its card named, with an instruction to open it). Later jobs go first-fit; one that does not fit is logged `deferred to a later cycle` and waits; so is a second intake job, since a batch carries at most one. A prompt still over the budget (one type's instructions alone exceeding it) throws `BatchPromptTooLargeError` before any session.
- **Within a run:** a cycle counts processed jobs among those it sent, and later cycles skip jobs an earlier cycle sent, so each cycle takes the next jobs. The run stops when nothing unsent remains or a session fails.

Low-priority jobs come after every normal one, so while normal work fills every batch they wait: a stated limit, with no fairness rule.

**File:** `batch-jobs.ts`

## Job Lifecycle

1. **Creation:** Jobs appear in `_bookkeeping/jobs/` via connectors (sync phase), intake, or manual placement. They're YAML-frontmatter cards with the `.job.card` suffix (e.g. `2026-07-04T12-00-00-gmail.intake.job.card`). A job made by a connector-scoped run carries a `connector:` field naming that connector (e.g. `gmail`, `calendar`); other jobs (full-wakeup and scan intake, question follow-ups, contains backfill) have none:

   ```
   ---
   connector: gmail
   priority: normal
   description: 3 new emails to triage
   items:
     - ref: _content/inbox/2026-07-04T12-00-00-Invoice.email.card
     - ref: _content/inbox/2026-07-04T12-01-00-Newsletter.email.card
   ---
   ```
2. **Discovery:** `findJobCards()` scans the directory, extracts priority and connector, and sorts normal-priority first.
3. **Processing:** The agent does the work, commits changes, and calls `bbx finish <path>` to delete the job file.
4. **Finalize:** After all cycles, `bbx engine finalize` flushes any outbound cards created during processing.

## Connector Filter

`runReactor` accepts a `connectorFilter` option. When set, jobs whose `connector:` frontmatter field does not match are skipped — left in `_bookkeeping/jobs/` for a later run that does match them. This is how `bbx engine wakeup --connector X` keeps a partial sync from draining unrelated work: the gmail tick processes only `connector: gmail` jobs, even if calendar or other jobs are also pending.

Jobs with no `connector` (question follow-ups, contains backfill, full-wakeup and scan intake) match no filter, so they only run when the reactor is invoked with no filter (a full `bbx engine wakeup`, or `bbx engine reactor` directly). Every scheduled wakeup is scoped, so the scheduler pass's job check starts the full wakeup: when an unscoped normal-priority job is committed and due and no wakeup is running, it starts one with `--max-cycles 3` (`src/core/schedule/job-check/core.ts`; [scheduler](../../../docs/scheduler.md#the-job-check)). Low-priority unscoped jobs ride along with any full wakeup.

## Prompt Construction

The reactor builds two prompts for the agent:

- **System prompt** tells the agent what context it already has (job card content, the referenced files that were pasted, schema instructions, rules files) so it doesn't waste turns re-reading things, and that it must open a listed ref or a job given by path itself. This is important because Claude Code auto-loads AGENTS.md and rules files — the agent needs to know it already has this information.

- **User prompt** lists the actual jobs to process with their card content (frontmatter + body), inlined referenced files (threads, items), and schema-specific processing instructions.

Job descriptions inline referenced files (from the job card's `thread.ref` field and each `items[].ref` entry) within the per-job budget, list the rest by path, and look up schema-defined processing instructions for the job's card type.

**File:** `prompts.ts`

## Locking

The reactor uses a PID-based lock file (`.bbx-reactor.lock`) to prevent concurrent runs. Stale locks from dead processes are automatically detected and cleaned up via `process.kill(pid, 0)`.

This is simple and sufficient — the reactor is the only process that needs exclusive access to job processing. More sophisticated locking (e.g., flock) isn't needed because the lock is advisory and short-lived.

## Polling Mode

With `--poll N`, the reactor sleeps N seconds after completing a cycle, then recurses. This enables continuous operation for development or long-running boxes. The lock is released during the sleep interval so other tools can interact with the box.

## `ensureAgentCommitted`

After each agent invocation, `ensureAgentCommitted()` checks whether the agent left uncommitted changes. If so, it first asks the agent to commit (giving it a chance to write a meaningful message), then falls back to a generic commit if that doesn't work. Files that were already uncommitted before the run, and that the run did not change, are left alone: they belong to a person or a chat. This prevents half-finished work from being lost if the agent runs out of turns or hits an error.

## Subprocess Calls (bbx wakeup, bbx engine finalize)

Sync and finalize are delegated to `bbx engine wakeup` and `bbx engine finalize` as subprocesses rather than calling the functions directly. This ensures they run with the same CLI setup (config loading, connector registration) that manual invocation gets. Their stdout/stderr is streamed to the reactor's log callback.

On boxes with no connectors configured (like test boxes), both commands gracefully no-op.

**File:** `subprocess.ts`

## Caveats and Future Work

- **generateDocs runs every cycle** even if nothing changed. It's fast due to mtime caching, but it's still unnecessary work in most cycles. A future optimization could skip it if no files were modified since the last run.

- **Finalize runs unconditionally** after all cycles, even if no outbound items were created. This is cheap (just scans `box/output/`) but could be skipped if no agent work happened.

- **Job priority** is limited to "normal" and "low". The `--skip-low-priority` flag lets scheduled runs skip low-priority jobs (e.g., digest summaries) while still processing urgent items — `bbx engine wakeup` always sets it, so an idle box doesn't spend an agent turn every tick on optional filler. Skipping is bounded: a low-priority job pending longer than 24h earns a cycle of its own (oldest first, at most five per cycle), because "may wait" must not mean "may wait forever". Age comes from the job filename's timestamp prefix; see `discoverStage` in `cycle.ts`.

- **Error handling** is optimistic — a failed agent invocation doesn't prevent subsequent jobs from being processed in the next cycle.
