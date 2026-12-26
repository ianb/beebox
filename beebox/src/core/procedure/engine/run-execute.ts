/** Execute a procedure run phase's agents and shell finalizers. */

import * as path from "node:path";
import { createAgent as realCreateAgent, type AgentInvokeOptions } from "../../agent/invoke/core.js";
import { invariant } from "../../../shared/invariant.js";
import { MEMORY_ENV } from "../../schedule/memory.js";
import { loadJobModel, loadTierResolver } from "../../model-policy.js";
import type { ProcedureModelName } from "../../../shared/agent-models.js";
import type { ExecuteStepParams } from "./step.js";
import {
  buildContextBlock,
  executePhaseShells,
  getStepLineRange,
} from "./phase.js";

/** Hard cost ceiling (USD) per review-retry agent invocation. */
const REVIEW_RETRY_BUDGET_USD = 2;

/** Turn limit for an agent entry with no `max-turns`. */
const DEFAULT_MAX_TURNS = 20;

/** A non-zero exit from a run-phase shell — gates the step like an abort. */
export interface RunShellFailure {
  exitCode: number;
  stdout: string;
  stderr: string;
}

type RunPhaseParams = ExecuteStepParams & {
  precheckOutput?: string | undefined;
  retry?: { sessionId: string; failureContext: string };
};

export interface RunAgentOutcome {
  sessionId: string | undefined;
  engineUnavailable?: string;
  invocationFailure?: string;
  /** The turn limit a run agent stopped at before it finished. */
  cutOffAtTurns?: number;
}

type FailedAgentResult = Extract<Awaited<ReturnType<ReturnType<typeof realCreateAgent>["invoke"]>>, { success: false }>;

/**
 * Whether a failed run ended at its turn limit. The Claude harness reports the
 * SDK subtype `error_max_turns`; pi reports "reached its turn limit". Codex
 * aborts without a distinct error, so a Codex cut-off is not recognized here.
 */
function endedAtTurnLimit(result: FailedAgentResult): boolean {
  return /error_max_turns|reached its turn limit/.test(result.error);
}

/**
 * The outcome of a failed run agent. A run cut off at its turn limit started
 * and did partial work, so it does not gate the step (the procedure guide's
 * checklist pattern depends on that: a validate check decides whether the
 * work is done). It is logged and recorded on the run card instead.
 */
function failedAgentOutcome(
  ctx: RunPhaseParams["ctx"],
  { sessionId, result, maxTurns }: { sessionId: string | undefined; result: FailedAgentResult; maxTurns: number },
): RunAgentOutcome {
  if (result.unavailability !== undefined) {
    ctx.writeLine(`✗ Agent failed: ${result.error}`);
    return { sessionId, engineUnavailable: result.error };
  }
  if (result.invocationFailure === true) {
    ctx.writeLine(`✗ Agent failed: ${result.error}`);
    return { sessionId, invocationFailure: result.error };
  }
  if (endedAtTurnLimit(result)) {
    ctx.writeLine(
      `⚠ Agent cut off at ${String(maxTurns)} turns before it finished; its work may be partial. ` +
        "Raise `max-turns` on the agent entry to allow more turns.",
    );
    return { sessionId, cutOffAtTurns: maxTurns };
  }
  ctx.writeLine(`✗ Agent failed: ${result.error}`);
  return { sessionId };
}

/**
 * The model one run agent uses. A tier resolves through the box policy, so an
 * OpenRouter-defaulted box keeps the step on its own provider. A step
 * that names no model takes the box's pinned model, or the policy's tier for a
 * step. Undefined only on a pi box with no default, whose runner refuses.
 */
async function stepModel(boxRoot: string, name: ProcedureModelName | undefined): Promise<string | undefined> {
  if (name === undefined) return (await loadJobModel(boxRoot, "procedure-step")) ?? undefined;
  return (await loadTierResolver(boxRoot))(name);
}

/** The system prompt a run agent gets: the step's context block, then its own prompt. */
async function runAgentSystemPrompt(params: RunPhaseParams, agentPrompt: string): Promise<string> {
  const { boxRoot, step, procedureCardPath, runCardPath, relProcedurePath } = params;
  // Set only when a scheduled `runs:` started this procedure and the run can take a summary.
  const scheduleName = process.env[MEMORY_ENV.summaryFile] ? process.env[MEMORY_ENV.scheduleName] : undefined;
  const stepLineRange = await getStepLineRange(procedureCardPath, step.id);
  const contextBlock = await buildContextBlock({
    boxRoot,
    runCardPath: path.relative(boxRoot, runCardPath),
    stepId: step.id,
    procedurePath: relProcedurePath,
    ...(stepLineRange !== undefined && { stepLineRange }),
    ...(params.precheckOutput !== undefined && { precheckOutput: params.precheckOutput }),
    ...(params.directive !== undefined && { directive: params.directive }),
    ...(scheduleName !== undefined && { scheduleName }),
  });
  return `${contextBlock}\n\n${agentPrompt}`;
}

async function retryRunAgent(params: RunPhaseParams): Promise<RunAgentOutcome> {
  const { ctx, boxRoot, step, procedure } = params;
  invariant(step.run, "retryRunAgent requires a run phase");
  invariant(params.retry, "retryRunAgent requires retry context");
  const [agentDef] = step.run.agents;
  invariant(agentDef !== undefined, "review retry requires exactly one run agent");
  // Same model rule as the main pass: the retry resumes the same step.
  const modelId = await stepModel(boxRoot, agentDef.model);
  const agentFactory = params.createAgent ?? realCreateAgent;
  const maxTurns = agentDef.maxTurns ?? DEFAULT_MAX_TURNS;
  ctx.writeLine("  Re-running agent with validation feedback...");
  const agent = agentFactory({
    name: `procedure-${procedure.name}-${step.id}`,
    sessionId: params.retry.sessionId,
    resume: true,
    onOutput: (text) => ctx.write(text),
  });
  const invokeOpts: AgentInvokeOptions = {
    boxRoot,
    // Resent on the resumed session, the same prompt the first pass ran with.
    systemPrompt: await runAgentSystemPrompt(params, agentDef.prompt),
    prompt: params.retry.failureContext,
    maxTurns,
    maxBudgetUsd: REVIEW_RETRY_BUDGET_USD,
    ...(modelId !== undefined && { model: modelId }),
  };
  const result = await agent.invoke(invokeOpts);
  const sessionId = agent.sessionId ?? params.retry.sessionId;
  if (result.success) return { sessionId };
  return failedAgentOutcome(ctx, { sessionId, result, maxTurns });
}

/** Run all initial agents, stopping only on engine-level failure. */
export async function runRunAgents(params: RunPhaseParams): Promise<RunAgentOutcome> {
  if (params.retry !== undefined) return retryRunAgent(params);
  const { ctx, boxRoot, step, procedure } = params;
  invariant(step.run, "runRunAgents requires a run phase");
  const agentFactory = params.createAgent ?? realCreateAgent;
  let sessionId: string | undefined;
  let cutOffAtTurns: number | undefined;

  for (const agentDef of step.run.agents) {
    const maxTurns = agentDef.maxTurns ?? DEFAULT_MAX_TURNS;
    const modelId = await stepModel(boxRoot, agentDef.model);
    const modelNote = [agentDef.model, modelId].filter((part) => part !== undefined).join(" → ");
    ctx.writeLine(`  Running agent${modelNote === "" ? "" : ` (${modelNote})`}...`);
    const agent = agentFactory({
      name: `procedure-${procedure.name}-${step.id}`,
      onOutput: (text) => ctx.write(text),
    });
    const result = await agent.invoke({
      boxRoot,
      systemPrompt: await runAgentSystemPrompt(params, agentDef.prompt),
      prompt: `Execute the ${step.id} step of the ${procedure.name} procedure. Follow the instructions you were given for it.`,
      maxTurns,
      ...(modelId !== undefined && { model: modelId }),
    });
    sessionId = agent.sessionId ?? undefined;
    if (!result.success) {
      const failure = failedAgentOutcome(ctx, { sessionId, result, maxTurns });
      if (failure.engineUnavailable !== undefined || failure.invocationFailure !== undefined) {
        return failure;
      }
      cutOffAtTurns ??= failure.cutOffAtTurns;
    }
  }
  return { sessionId, ...(cutOffAtTurns !== undefined && { cutOffAtTurns }) };
}

/** Run declared shells exactly once; they may be cleanup/finalizers. */
export async function runRunShells(
  params: ExecuteStepParams,
): Promise<{ runStdout: string | undefined; runFailure: RunShellFailure | undefined }> {
  const { ctx, boxRoot, step } = params;
  invariant(step.run, "runRunShells requires a run phase");
  if (step.run.shells.length === 0) {
    return { runStdout: undefined, runFailure: undefined };
  }
  ctx.writeLine("  Running shell command...");
  const result = await executePhaseShells(boxRoot, step.run);
  const runStdout = result.stdout || undefined;
  if (result.exitCode !== 0 && !result.skipped) {
    ctx.writeLine(`✗ Shell command failed (exit ${result.exitCode})`);
    if (result.stderr) ctx.writeLine(`  ${result.stderr}`);
    return {
      runStdout,
      runFailure: { exitCode: result.exitCode, stdout: result.stdout, stderr: result.stderr },
    };
  }
  if (result.stdout) ctx.writeLine(`  ${result.stdout}`);
  return { runStdout, runFailure: undefined };
}
