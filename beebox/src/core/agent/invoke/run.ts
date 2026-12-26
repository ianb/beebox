/**
 * SDK runner internals for the agent.
 *
 * `runAgent` drives a single agent turn (or session-resume turn) through
 * `@anthropic-ai/claude-agent-sdk`: it sets up the optional prompt-logger
 * proxy and env, builds the SDK query options, consumes the message stream,
 * and translates the outcome into the public `AgentResult` shape.
 */

import { composeRunText, type RunText } from "./run-text.js";
import { buildScriptEnv } from "../../script-env/core.js";
import { gitMvNudgeHook } from "../../sdk-hooks.js";
import { resolveClaudeCodeBinary } from "../../sdk-binary-path.js";
import { startPromptLogger, stopPromptLogger, type PromptLogger } from "./prompt-logger.js";
import { providerEnvAdditions } from "../../provider-env/core.js";
import { isThirdPartyModel } from "../../../shared/agent-models.js";
import { ProviderSetupError } from "../../provider-setup-error.js";
import { consumeAgentStream, type RunStreamOutcome } from "./stream.js";
import { checkClaudeAuth, ClaudeAuthError } from "../auth-preflight.js";
import { dropUndefined } from "../../../lib/drop-undefined.js";
import { normalizeModelId } from "../../../shared/model-ids.js";
import { resolveHarnessPluginPath } from "../plugin-paths.js";
import { BOX_SESSION_ENV, boxSessionSettings, FRESH_INSTRUCTIONS } from "../box-session-settings.js";
import type { AgentResult, AgentResultBase } from "../types.js";
import type { Options } from "@anthropic-ai/claude-agent-sdk";
import { applyEngineUnavailability } from "../engine-unavailability-apply.js";

export interface RunAgentOptions {
  signal?: AbortSignal | undefined;
  boxRoot: string;
  /** Per-invocation subprocess additions, without changing the parent environment. */
  env?: Record<string, string> | undefined;
  systemPrompt: string;
  /** Keep `systemPrompt` in the system prompt of a run with box context (`run-text.ts`). For an audit that stands in for a chat. */
  keepSystemPrompt?: boolean | undefined;
  /** The resumed session already has this exact `systemPrompt` in an earlier message. */
  systemPromptSent?: boolean | undefined;
  prompt: string;
  onOutput?: ((text: string) => void) | undefined;
  dryRun?: boolean | undefined;
  maxTurns?: number | undefined;
  maxBudgetUsd?: number | undefined;
  model?: string | undefined;
  /** See {@link AgentInvokeOptions.loadBoxContext}. Defaults to true. */
  loadBoxContext?: boolean | undefined;
  /** See {@link AgentInvokeOptions.tools}. */
  tools?: string[] | undefined;
  /** Resume an existing session by id. */
  resumeSessionId?: string | undefined;
  /**
   * Create the session with this specific id (the SDK's create-with-id
   * `sessionId` option; must be a valid UUID). Lets callers pre-mint an id
   * (e.g. the chat reactor's per-thread session store) that stays valid for
   * later `resumeSessionId` runs. Ignored when resuming.
   */
  sessionId?: string | undefined;
  /** Called once with the SDK-assigned session id (from the first system message). */
  onSessionId?: ((id: string) => void) | undefined;
  /**
   * If set, the SDK is told to produce structured JSON matching this schema
   * and `result.structuredOutput` carries the parsed value. The caller is
   * responsible for validating against its own schema.
   */
  outputSchema?: Record<string, unknown> | undefined;
  /** SDK working directory. Defaults to `boxRoot` when omitted. */
  cwd?: string | undefined;
  /** Forwarded to the SDK's `additionalDirectories` option. */
  additionalDirectories?: string[] | undefined;
}

interface RunContext {
  env: Record<string, string>;
  maxTurns: number;
  binaryPath: string | null;
  text: Pick<RunText, "system" | "instructions">;
}

/**
 * The system prompt is worth an hour in the cache, because the box's next job
 * reads it. The rest of a run is read only by the run itself, and five minutes
 * costs less to write. The settings file has one lifetime for both.
 */
const MESSAGE_CACHE_ENV = { CLAUDE_CODE_MESSAGES_PROMPT_CACHE_TTL: "5m" };

/** A pass with no tools does not need Claude Code's own prompt, which is about using them. */
function systemPromptOption({ system, instructions }: RunContext["text"], tools: string[] | undefined): NonNullable<Options["systemPrompt"]> {
  if (tools?.length === 0) return system;
  return { type: "preset", preset: "claude_code", append: system, ...(instructions !== null && FRESH_INSTRUCTIONS) };
}

/**
 * Build the `options` object handed to the SDK's `query()` for a run.
 */
export function buildQueryOptions(
  options: RunAgentOptions,
  context: RunContext,
): Options {
  const { env, maxTurns, binaryPath, text } = context;
  const loadBoxContext = options.loadBoxContext !== false;
  return {
    cwd: options.cwd ?? options.boxRoot,
    env: { ...env, ...BOX_SESSION_ENV, ...(loadBoxContext && MESSAGE_CACHE_ENV) },
    permissionMode: "bypassPermissions",
    // A run's one prompt is composed by beebox and often embeds card content
    // from outside (inbox items, chat threads), so the CLI must not expand
    // `@path` mentions in it or treat a leading `/` as a command.
    verbatimPrompts: true,
    maxTurns,
    ...(binaryPath !== null && { pathToClaudeCodeExecutable: binaryPath }),
    ...(options.maxBudgetUsd !== undefined && { maxBudgetUsd: options.maxBudgetUsd }),
    ...(options.model !== undefined && { model: normalizeModelId(options.model) }),
    ...(options.resumeSessionId !== undefined && { resume: options.resumeSessionId }),
    // Create-with-id: only valid on a fresh session (the SDK rejects
    // `sessionId` combined with `resume` unless forking).
    ...(options.resumeSessionId === undefined &&
      options.sessionId !== undefined && { sessionId: options.sessionId }),
    ...(options.outputSchema !== undefined && {
      outputFormat: { type: "json_schema" as const, schema: options.outputSchema },
    }),
    ...(options.additionalDirectories && options.additionalDirectories.length > 0 && {
      additionalDirectories: options.additionalDirectories,
    }),
    hooks: { PreToolUse: [gitMvNudgeHook()] },
    plugins: [{
      type: "local" as const,
      path: resolveHarnessPluginPath("claude"),
      skipMcpDiscovery: true,
    }],
    // Box project settings only, never the host user's, and no claude.ai
    // connectors. `loadBoxContext: false` drops the box's settings too; safe
    // only because those passes emit structured output and touch no files, so
    // the box hooks that ride `.claude/settings.json` have nothing to guard.
    ...boxSessionSettings({ boxRoot: options.boxRoot, loadBoxContext, instructions: text.instructions, tools: options.tools }),
    ...(text.system !== "" && { systemPrompt: systemPromptOption(text, options.tools) }),
  };
}

/**
 * Translate the raw stream outcome into the public `AgentResult` shape,
 * including error/success classification and structured-output passthrough.
 */
function buildAgentResult(outcome: RunStreamOutcome, resumeSessionId: string | undefined): AgentResult {
  const { outputBuf, resultMessage, assignedSessionId, errorText, hadAssistantActivity } = outcome;
  const sessionId = assignedSessionId ?? resumeSessionId ?? "";

  if (errorText !== null) {
    return {
      success: false,
      output: outputBuf,
      error: errorText,
      exitCode: -1,
      sessionId,
      ...(resultMessage === null && !hadAssistantActivity && { invocationFailure: true }),
    };
  }
  if (resultMessage === null) {
    return {
      success: false,
      output: outputBuf,
      error: "Agent ended without a result message",
      exitCode: -1,
      sessionId,
      ...(!hadAssistantActivity && { invocationFailure: true }),
    };
  }

  const isError = resultMessage.is_error || resultMessage.subtype !== "success";
  const base: AgentResultBase = {
    output: outputBuf,
    exitCode: isError ? 1 : 0,
    sessionId,
  };
  if (resultMessage.subtype === "success") {
    if ("structured_output" in resultMessage) {
      base.structuredOutput = resultMessage.structured_output;
    }
    base.resultText = resultMessage.result;
  }
  if (!isError) {
    return { ...base, success: true };
  }
  let error: string;
  if (resultMessage.subtype !== "success") {
    const errs = "errors" in resultMessage ? resultMessage.errors : [];
    error = errs.length > 0 ? errs.join("\n") : resultMessage.subtype;
  } else {
    error = "result.is_error was true";
  }
  return { ...base, success: false, error };
}

/**
 * Emit the pre-run banner (command line, system prompt, user prompt) via
 * `onOutput`.
 */
function emitRunBanner(
  options: RunAgentOptions,
  context: { isResume: boolean; maxTurns: number; text: RunText },
): void {
  const { onOutput } = options;
  const { isResume, maxTurns, text } = context;
  onOutput?.(
    "$ claude-agent-sdk query" +
      ` (model=${options.model ?? "default"} maxTurns=${maxTurns}${isResume ? ` resume=${options.resumeSessionId}` : ""})` +
      "\n",
  );
  // The box's instructions are the same on every run and fill pages, so the banner only says they are there.
  const system = text.instructions === null ? text.system : text.system.replace(text.instructions, "(the box's instructions)");
  if (system !== "") {
    onOutput?.(`\nSystem prompt:\n${"─".repeat(40)}\n${system}\n${"─".repeat(40)}\n\n`);
  }
  onOutput?.(`User prompt:\n${"─".repeat(40)}\n${text.prompt}\n${"─".repeat(40)}\n\n`);
}

/**
 * Start the optional prompt-logger proxy and build the SDK env. Returns the
 * logger (or null) and the prepared env record.
 */
async function setupRunEnv(
  options: RunAgentOptions,
  filenameHint: string,
): Promise<{ logger: PromptLogger | null; env: Record<string, string> }> {
  const { boxRoot, onOutput } = options;
  const shouldLog = process.env.BBX_LOG_PROMPTS === "1";
  let logger = shouldLog ? await startPromptLogger(boxRoot, filenameHint) : null;

  // A third-party run (an added OpenRouter model) bypasses the logging
  // proxy: the proxy forwards to first-party, and the two features claim the
  // same ANTHROPIC_BASE_URL slot. Warn and disable rather than teach the proxy
  // other upstreams.
  const thirdParty = isThirdPartyModel(options.model);
  if (thirdParty && logger) {
    stopPromptLogger(logger);
    logger = null;
    onOutput?.("Prompt logging disabled for this run: third-party model runs bypass the logging proxy.\n");
  }

  if (shouldLog && logger) {
    onOutput?.(`Prompt logging enabled → .beebox/logs/${filenameHint}.log\n`);
  } else if (shouldLog) {
    onOutput?.("Warning: prompt logging requested but logger failed to start\n");
  }

  // Build env. CLAUDECODE is unset so the SDK can run nested inside Claude Code.
  // ANTHROPIC_API_KEY is already stripped by buildScriptEnv to force subscription auth.
  const env = await buildScriptEnv(boxRoot, {
    ...options.env,
    CLAUDECODE: undefined,
    ...(logger ? { ANTHROPIC_BASE_URL: `http://localhost:${logger.port}/` } : {}),
  });

  // Endpoint and key for a third-party model; a refusal throws
  // ProviderSetupError, which the preflight in runAgent already shaped.
  await providerEnvAdditions({ boxRoot, model: options.model, purpose: "agent-run", env });

  return { logger, env: dropUndefined(env) };
}

/**
 * Run a single agent turn (or session-resume turn) via the SDK.
 */
export async function runAgent(options: RunAgentOptions): Promise<AgentResult> {
  options.signal?.throwIfAborted();
  const { boxRoot, prompt, dryRun = false, maxTurns = 20 } = options;

  const isResume = options.resumeSessionId !== undefined;
  if (dryRun) {
    return {
      success: true,
      output: `[DRY RUN] Would run Claude via SDK with prompt:\n${prompt}`,
      exitCode: 0,
      sessionId: options.resumeSessionId ?? options.sessionId ?? "",
    };
  }

  // Preflight: a missing/expired Claude login otherwise surfaces as an opaque
  // SDK `success: false` — fail fast with an actionable message instead. The
  // check caches a positive result, so per-turn calls here don't re-shell.
  // Fakes replace `createAgent`, so this real SDK path (and its probe) is never
  // reached by fake-injecting tests.
  try {
    // Provider-aware preflight: a third-party model is gated on its provider
    // setup, not on a Claude login — `claude auth status` reports token
    // presence and says nothing about whether that endpoint will accept it.
    if (isThirdPartyModel(options.model)) {
      await providerEnvAdditions({ boxRoot, model: options.model, purpose: "agent-run" });
    } else {
      await checkClaudeAuth({ boxRoot });
    }
  } catch (e) {
    if (e instanceof ClaudeAuthError || e instanceof ProviderSetupError) {
      return {
        success: false,
        output: "",
        error: e.message,
        exitCode: -1,
        sessionId: options.resumeSessionId ?? options.sessionId ?? "",
        invocationFailure: true,
      };
    }
    throw e;
  }

  const filenameHint = `${new Date().toISOString().replace(/[.:]/g, "-")}-${Math.random().toString(36).slice(2, 8)}`;
  const { logger, env } = await setupRunEnv(options, filenameHint);

  const text = await composeRunText(options);
  emitRunBanner(options, { isResume, maxTurns, text });

  const binaryPath = resolveClaudeCodeBinary();

  const queryOptions = buildQueryOptions(options, {
    env,
    maxTurns,
    binaryPath,
    text,
  });
  const controller = new AbortController();
  const onAbort = (): void => controller.abort(options.signal?.reason);
  options.signal?.addEventListener("abort", onAbort, { once: true });
  if (options.signal?.aborted) onAbort();
  let outcome: RunStreamOutcome;
  try {
    outcome = await consumeAgentStream({
      prompt: text.prompt, queryOptions: { ...queryOptions, abortController: controller },
      onOutput: options.onOutput, onSessionId: options.onSessionId, logger,
    });
  } finally {
    options.signal?.removeEventListener("abort", onAbort);
  }

  const result = buildAgentResult(outcome, options.resumeSessionId);
  // Quota classification reads Claude's own limit messages and parks the
  // whole claude engine. A third-party provider's failure is not Claude's, so
  // it stays an ordinary failure rather than pausing first-party work.
  if (isThirdPartyModel(options.model)) return result;
  return applyEngineUnavailability(result, { provider: "claude", boxRoot });
}
