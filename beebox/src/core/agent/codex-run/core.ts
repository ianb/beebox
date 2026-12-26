/** Drive one batch-agent turn through the official Codex SDK. */

import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { buildScriptEnv } from "../../script-env/core.js";
import { buildTimezoneContext, loadCodexConnectedApps, loadCodexTelemetry } from "../../box/config.js";
import type { AgentResult } from "../types.js";
import { ensureCodexPluginInstalled } from "../ensure-codex-plugin.js";
import { checkCodexAuth } from "../auth-preflight.js";
import { expandInstructionIncludes } from "../../agent-context-includes.js";
import { instructionFilePath } from "../../agent-instruction-files.js";
import { validateHookPathsResult } from "../../../cli/validate-hook/command.js";
import { resultFromCodexTurn } from "./result.js";
import { errorMessage } from "../../../shared/error-guards.js";
import { applyEngineUnavailability } from "../engine-unavailability-apply.js";
import { recordCodexAgentUsage } from "./usage.js";
import { codexUsageDelta, totalCodexSessionUsage } from "../../codex-usage.js";
import {
  codexSdkUsage,
  createCodexSdkSession,
  type CodexSdkSessionFactory,
} from "../../../services/codex-sdk-session/core.js";
import { emitObservedActivity, renderCodexCommand, type CodexObservedActivity } from "./activity.js";
import { normalizeCodexSdkToolItem } from "../../../services/codex-tool-activity.js";

export type { CodexObservedActivity } from "./activity.js";

export interface CodexRunOptions {
  signal?: AbortSignal | undefined;
  boxRoot: string;
  /** Per-invocation subprocess additions, without changing the parent environment. */
  env?: Record<string, string> | undefined;
  task?: string | undefined;
  systemPrompt: string;
  prompt: string;
  onOutput?: ((text: string) => void) | undefined;
  onActivity?: ((activity: CodexObservedActivity) => void) | undefined;
  dryRun?: boolean | undefined;
  maxTurns?: number | undefined;
  maxBudgetUsd?: number | undefined;
  model?: string | undefined;
  resumeSessionId?: string | undefined;
  onSessionId?: ((id: string) => void) | undefined;
  outputSchema?: Record<string, unknown> | undefined;
  cwd?: string | undefined;
  additionalDirectories?: string[] | undefined;
  /** As `AgentInvokeOptions.loadBoxContext`. False skips every `AGENTS.md` load. */
  loadBoxContext?: boolean | undefined;
  /** As `AgentInvokeOptions.tools`. Only `[]` changes a Codex run: it runs read-only. */
  tools?: string[] | undefined;
}

function invocationSignal(signal: AbortSignal | undefined, limit: AbortSignal): AbortSignal {
  signal?.throwIfAborted();
  return signal ? AbortSignal.any([signal, limit]) : limit;
}

/**
 * Always the agent profile. With no `env` option the Codex SDK copies all of
 * `process.env` into the CLI, which handed a Codex job the server's
 * credentials (`lib/credential-env.ts`).
 */
async function invocationEnv(options: CodexRunOptions): Promise<NodeJS.ProcessEnv> {
  return buildScriptEnv(options.boxRoot, options.env);
}

/** The box guidance Codex does not load itself (`@` includes), or nothing for a run without box context. */
async function includedBoxContext(boxRoot: string, loadBoxContext: boolean): Promise<string> {
  if (!loadBoxContext) return "";
  return expandInstructionIncludes({
    instructionPath: join(boxRoot, await instructionFilePath(boxRoot, "")),
    boxRoot,
  });
}

/** An unattended run has nobody to press stop, so its turn ends after ten minutes. */
const CODEX_AGENT_TURN_TIMEOUT_MS = 600_000;

/** Codex cannot list tools, so only an empty list (a prompt-only pass) changes the run. */
function isPromptOnly(tools: string[] | undefined): boolean {
  return tools !== undefined && tools.length === 0;
}

/**
 * Codex has no turn limit, so its tool calls are counted and the run is aborted
 * past `max`. The abort reads as an interruption; `errorOf` says what it was, in
 * the words callers tell a cut-off run by, which are pi's.
 */
function createTurnLimit(max: number, abort: () => void) {
  let calls = 0;
  return {
    count(): void {
      calls += 1;
      if (calls > max) abort();
    },
    errorOf({ status, error }: { status: string; error: string | null }): string | null {
      return status === "interrupted" && calls > max ? `Codex run reached its turn limit (${String(max)} tool calls)` : error;
    },
  };
}

/**
 * The failure for a run whose edits do not validate, or null when they do.
 * `stopped` is why the run ended early: callers tell a cut-off run by it, so the
 * failure keeps it, and the validation detail goes to the run's output as well.
 */
async function rejectInvalidEdits({ changedPaths, completed, stopped, onOutput }: {
  changedPaths: ReadonlySet<string>;
  completed: { output: string; resultText: string; sessionId: string };
  stopped: string | null;
  onOutput: CodexRunOptions["onOutput"];
}): Promise<AgentResult | null> {
  const validation = await validateHookPathsResult([...changedPaths]);
  if (!validation.hasErrors) {
    if (validation.feedback !== null) onOutput?.(`Bee Box validation warning:\n${validation.feedback}\n`);
    return null;
  }
  const failure = `Bee Box validation failed:\n${validation.feedback ?? "Unknown validation error"}`;
  if (stopped !== null) onOutput?.(`${failure}\n`);
  return {
    success: false,
    output: [completed.output, failure].filter(Boolean).join("\n"),
    resultText: completed.resultText,
    error: [stopped, "Codex edits failed Bee Box validation"].filter(Boolean).join("; "),
    exitCode: 1,
    sessionId: completed.sessionId,
  };
}

/** Run one fresh or resumed Codex turn and map it to the existing Agent result. */
export async function runCodexAgent(
  options: CodexRunOptions,
  createSession?: CodexSdkSessionFactory,
): Promise<AgentResult> {
  const controller = new AbortController();
  const signal = invocationSignal(options.signal, controller.signal);
  if (options.dryRun === true) {
    return {
      success: true,
      output: `[DRY RUN] Would run Codex SDK with prompt:\n${options.prompt}`,
      exitCode: 0,
      sessionId: options.resumeSessionId ?? "",
    };
  }
  const activity = { seen: false };
  const turnLimit = createTurnLimit(options.maxTurns ?? 20, () => { controller.abort(); });
  let observedSessionId = options.resumeSessionId ?? "";
  try {
    await checkCodexAuth();
    await ensureCodexPluginInstalled();
    const tzContext = await buildTimezoneContext(options.boxRoot);
    const loadBoxContext = options.loadBoxContext !== false;
    const includedContext = await includedBoxContext(options.boxRoot, loadBoxContext);
    const readOnly = isPromptOnly(options.tools);
    if (options.maxBudgetUsd !== undefined) {
      options.onOutput?.(
        "Codex does not expose a per-turn USD budget; beebox will enforce the configured tool-turn limit only.\n",
      );
    }
    const env = await invocationEnv(options);
    const session = (createSession ?? createCodexSdkSession)({
      cwd: options.cwd ?? options.boxRoot,
      env,
      systemPrompt: [options.systemPrompt + tzContext, includedContext].filter(Boolean).join("\n\n"),
      model: options.model,
      resumeSessionId: options.resumeSessionId,
      additionalDirectories: options.additionalDirectories,
      analytics: (await loadCodexTelemetry(options.boxRoot)) === "on",
      connectedApps: (await loadCodexConnectedApps(options.boxRoot)) === "on",
      loadProjectDocs: loadBoxContext,
      readOnly,
      turnTimeoutMs: CODEX_AGENT_TURN_TIMEOUT_MS,
    });
    const changedPaths = new Set<string>();
    const completed = await session.run({
      input: options.prompt,
      outputSchema: options.outputSchema,
      signal,
      onSessionId(sessionId) {
        observedSessionId = sessionId;
        options.onSessionId?.(sessionId);
      },
      onEvent(event) {
        if (event.type !== "item.completed") return;
        activity.seen = true;
        const { item } = event;
        if (item.type === "agent_message") {
          options.onOutput?.(`${item.text}\n`);
          return;
        }
        emitObservedActivity(item, options.onActivity);
        if (item.type === "file_change" && item.status === "completed") {
          for (const change of item.changes) changedPaths.add(change.path);
        }
        if (normalizeCodexSdkToolItem(item) !== null) turnLimit.count();
        const rendered = renderCodexCommand(item);
        if (rendered !== "") options.onOutput?.(`${rendered}\n`);
      },
    });
    observedSessionId = completed.sessionId;
    options.onSessionId?.(completed.sessionId);
    try {
      const cumulative = completed.usage === null ? null : codexSdkUsage(completed.usage);
      const previous = cumulative === null
        ? null
        : await totalCodexSessionUsage(options.boxRoot, completed.sessionId);
      await recordCodexAgentUsage({
        boxRoot: options.boxRoot,
        threadId: completed.sessionId,
        invocationId: randomUUID(),
        task: options.task,
        model: options.model,
        env,
        usage: cumulative === null || previous === null ? null : codexUsageDelta(cumulative, previous),
        onOutput: options.onOutput,
      });
    } catch (error) {
      options.onOutput?.(`Could not record Codex token usage: ${errorMessage(error)}\n`);
    }
    const stopped = turnLimit.errorOf(completed);
    const invalid = await rejectInvalidEdits({ changedPaths, completed, stopped, onOutput: options.onOutput });
    if (invalid !== null) return invalid;
    let structuredOutput: unknown;
    if (options.outputSchema !== undefined && completed.status === "completed") {
      structuredOutput = JSON.parse(completed.resultText);
    }
    return await applyEngineUnavailability(
      resultFromCodexTurn({
        ...completed,
        error: stopped,
        threadId: completed.sessionId,
        structuredOutput,
        hadAssistantActivity: activity.seen,
      }),
      { provider: "codex", boxRoot: options.boxRoot },
    );
  } catch (error) {
    return applyEngineUnavailability(
      {
        success: false,
        output: "",
        error: errorMessage(error),
        exitCode: -1,
        sessionId: observedSessionId,
        ...(!activity.seen && { invocationFailure: true }),
      },
      { provider: "codex", boxRoot: options.boxRoot },
    );
  }
}
