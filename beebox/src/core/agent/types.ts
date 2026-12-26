/**
 * Public types for the agent invocation surface (`src/core/agent.ts`).
 *
 * Kept in a leaf module so the main agent file stays under the line cap.
 * `agent.ts` re-exports these, so consumers can keep importing them from
 * either location.
 */

import type { z } from "zod";
import type { EngineUnavailability } from "./engine-unavailability.js";

/**
 * Options passed to Agent.invoke() by the calling code.
 * The agent doesn't know these ahead of time — they're provided
 * by the command that uses the agent.
 */
export interface AgentInvokeOptions {
  /** Cancellation of this invocation, including its harness subprocess. */
  signal?: AbortSignal | undefined;
  boxRoot: string;
  /** Per-invocation subprocess additions, without changing the parent environment. */
  env?: Record<string, string> | undefined;
  /**
   * The run's standing instructions. Codex and pi get them as system prompt on
   * every run, resumes included; a later invoke that omits them reuses the
   * agent's last explicit ones. Claude gets them in the first message when the
   * run loads box context (`invoke/run-text.ts`).
   */
  systemPrompt?: string;
  /** User prompt for this invocation. */
  prompt: string;
  /** Model override (e.g., "claude-haiku-5-5"). */
  model?: string;
  /**
   * Whether this run loads the box's own agent context — AGENTS.md, the
   * generated agent guide, `.claude/rules/`. Defaults to true, which is right
   * for anything doing the box's work.
   *
   * Set false for a small structured pass whose inputs are all in its prompt:
   * on a real box that context is ~9,700 words on EVERY invocation
   * (measured on the test box, 2026-08-26), and a judge emitting a verdict
   * cannot use it. On Codex, false skips both Bee Box's `AGENTS.md` expansion
   * and Codex's own project-doc load.
   */
  loadBoxContext?: boolean;
  /**
   * The built-in tools this run may use. Omitted means the harness default; on
   * Claude, the sets in `box-session-settings.ts`. `[]` gives a pass that works only from its prompt.
   * On Claude it has no tools, so it cannot read or change the box. On Codex,
   * which cannot list tools, `[]` runs the `read-only` sandbox with web search
   * off: the pass cannot change the box or reach the network, but it CAN still
   * read files through its shell (accepted 2026-10-19). Any other list leaves a
   * Codex run unrestricted.
   */
  tools?: string[];
  /** Maximum agent turns (default: 20). */
  maxTurns?: number;
  /**
   * Hard cost ceiling in USD. The SDK stops with `error_max_budget_usd`
   * if exceeded — surfaced here as `success: false` with a budget error.
   * On pi the ceiling is approximate: pi sums its cost estimate from listed
   * prices, and a model with an unlisted price refuses a budgeted run.
   */
  maxBudgetUsd?: number;
  /** Whether to run in dry-run mode (no side effects). */
  dryRun?: boolean;
  /**
   * Override the SDK's working directory. Defaults to `boxRoot`. Set to a
   * subdirectory to reproduce a landmark-style session — the AGENTS.md
   * walk-up at that path is auto-loaded into the agent's context. Pair
   * with `additionalDirectories: [boxRoot]` to keep the rest of the box
   * accessible.
   */
  cwd?: string;
  /**
   * Extra directories the agent can read/write beyond `cwd`. Forwarded to
   * the SDK's `additionalDirectories` option.
   */
  additionalDirectories?: string[];
}

/**
 * Transport fields present on every agent result, success or failure. These
 * describe the run itself (its output, exit code, and session) independent of
 * whether it succeeded, so they're common to both arms of {@link AgentResult}
 * rather than split across them.
 */
export interface AgentResultBase {
  output: string;
  exitCode: number;
  sessionId: string;
  /** Populated when the underlying run was started with `outputSchema`. */
  structuredOutput?: unknown;
  /**
   * The SDK's final-turn assistant text (the `result` field of the
   * `SDKResultSuccess`). Cleaner than `output`, which carries our rendered
   * tool-call summaries and ANSI codes.
   */
  resultText?: string;
}

/**
 * The outcome of an agent run. A discriminated union on `success`: the
 * transport fields are shared, and only the failure arm carries `error` —
 * making "a failure always has an error message, a success never claims one" a
 * type-level guarantee rather than the doc-comment convention it used to be.
 */
export type AgentResult =
  | (AgentResultBase & { success: true })
  | (AgentResultBase & {
      success: false;
      error: string;
      /**
       * Present when the native harness failed without a usable assistant
       * response (for example auth/model rejection or an SDK transport
       * failure). This is different from a started turn ending at its
       * turn/budget limit: callers
       * may preserve partial-work behavior for the latter, but must surface and
       * gate an invocation failure.
       */
      invocationFailure?: true;
      /**
       * Present when the failure is deferred-recoverable: the engine is
       * unavailable (e.g. quota-exhausted) and will work again at `retryAt`.
       * Callers branch on this to defer instead of retrying or counting the
       * failure against the task. Absent = ordinary failure.
       */
      unavailability?: EngineUnavailability;
    });

/**
 * Result of `Agent.invokeStructured`. The transport fields plus the parsed
 * `data`, split so `success ⇔ data present`: on success `data` is the validated
 * `T`; on failure `data` is `null` and `error` carries the cause (no result,
 * schema mismatch, or agent error). The old `data: T | null` doc contract is
 * now the type.
 */
export type StructuredAgentResult<T> =
  | (AgentResultBase & { success: true; data: T })
  | (AgentResultBase & {
      success: false;
      error: string;
      data: null;
      invocationFailure?: true;
    });

/**
 * A named agent with session lifecycle.
 *
 * First invoke() starts a new session; the SDK assigns a session id which
 * becomes available via `sessionId` once the first system message arrives.
 * Subsequent invoke() calls resume the same session.
 *
 * `sessionId` is `null` before the first invoke completes — the SDK assigns
 * it server-side, we don't generate it ourselves. All known consumers read
 * it only after `await agent.invoke(...)`, at which point it's set.
 */
export interface Agent {
  readonly name: string;
  readonly sessionId: string | null;
  invoke(options: AgentInvokeOptions): Promise<AgentResult>;
  /**
   * Structured-output variant: the agent returns JSON matching `schema`
   * instead of free-form text. The SDK passes the schema to the model,
   * waits for the structured turn, and surfaces the result via
   * `result.structured_output`. We validate it against the same Zod
   * schema and return both the parsed `data` and the regular result
   * fields.
   *
   * Use when the agent's job is "produce a decision/object", not
   * "do work and commit".
   */
  invokeStructured<T>(
    schema: z.ZodType<T>,
    options: AgentInvokeOptions,
  ): Promise<StructuredAgentResult<T>>;
}
