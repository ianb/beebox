/**
 * Procedure engine — executes procedure definitions step by step.
 *
 * Loads a procedure definition card, creates a run directory with a run card,
 * executes steps sequentially, records results, and maintains git-clean state
 * between steps. Run orchestration (runSteps/finalizeRun) lives in
 * engine-orchestrate.ts; read-only queries in engine-query.ts.
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { parseProcedureRun, type ProcedureRunFields } from "../../../schemas/procedure-run.js";
import { captureBaseline } from "../../agent/invoke/core.js";
import { getBoxTime, getBoxTimeISO } from "../../../lib/time.js";
import { ok, err, type Result } from "../../../shared/result.js";
import type { CommandContext } from "../../command-runner.js";
import {
  type ProcedureOptions,
  type ParsedProcedure,
  type ProcedureError,
  type ProcedureOutcome,
  type ProcedureInconclusive,
} from "../engine-types.js";
import { parseInconclusiveValidateError } from "../../../shared/inconclusive.js";
import { loadProcedureDefinition } from "./parse.js";
import { buildInitialRunCard, reopenRunCard } from "./run-card.js";
import { createRunCommit, unfinishedMerge } from "./run-commit.js";
import { runSteps, finalizeRun } from "./orchestrate.js";
import { resolveRunDir } from "../engine-query.js";
import { errorMessage } from "../../../shared/error-guards.js";
import { getBoxDir } from "../../../lib/paths/core.js";

export type { AgentFactory } from "../engine-types.js";
export type {
  ProcedureOptions,
  ProcedureError,
  ProcedureOutcome,
  ProcedureInconclusive,
} from "../engine-types.js";

/**
 * Parameters for startProcedure
 */
export interface StartProcedureParams {
  ctx: CommandContext;
  procedureNameOrPath: string;
  options?: ProcedureOptions;
}

/**
 * Resolve a procedure definition path from a bare name or a path.
 */
function resolveProcedureCardPath(boxRoot: string, procedureNameOrPath: string): string {
  if (
    procedureNameOrPath.endsWith(".procedure.card") ||
    procedureNameOrPath.includes("/")
  ) {
    // Treat as a path (absolute or relative to boxRoot)
    return path.isAbsolute(procedureNameOrPath)
      ? procedureNameOrPath
      : path.join(boxRoot, procedureNameOrPath);
  }
  // Bare name → _config/procedures/<name>.procedure.card
  return path.join(
    getBoxDir(boxRoot, "procedures"),
    `${procedureNameOrPath}.procedure.card`
  );
}

/**
 * Print the dry-run summary of a procedure's steps.
 */
function printDryRun(args: {
  ctx: CommandContext;
  procedure: ParsedProcedure;
  directive: string | undefined;
}): void {
  const { ctx, procedure, directive } = args;
  ctx.writeLine(`Procedure: ${procedure.name}`);
  ctx.writeLine(procedure.description);
  if (directive) {
    ctx.writeLine(`Directive: ${directive}`);
  }
  ctx.writeLine("");
  for (const step of procedure.steps) {
    const hasPrecheck = step.precheck !== undefined;
    const hasValidate = step.validate !== undefined;
    const runType = step.run?.agents.length
      ? "agent"
      : step.run?.shells.length
        ? "shell"
        : "none";
    ctx.writeLine(
      `  ${step.id}: ${step.description} [${runType}${hasPrecheck ? ", precheck" : ""}${hasValidate ? ", validate" : ""}]`
    );
  }
}

/**
 * Start a new procedure run.
 */
export async function startProcedure(
  params: StartProcedureParams
): Promise<Result<ProcedureOutcome, ProcedureError>> {
  const { ctx, procedureNameOrPath, options = {} } = params;
  const { boxRoot } = ctx;

  const procedureCardPath = resolveProcedureCardPath(boxRoot, procedureNameOrPath);

  try {
    await fs.access(procedureCardPath);
  } catch (e) {
    console.warn(`Procedure definition not accessible at ${procedureCardPath}:`, e);
    return err({
      cause: "not-found",
      message: `Procedure definition not found: ${procedureCardPath}`,
    });
  }

  // Parse procedure definition
  const procedure = await loadProcedureDefinition(procedureCardPath);
  const procedureName = procedure.name;

  if (options.dryRun) {
    printDryRun({ ctx, procedure, directive: options.directive });
    return ok({ status: "completed", procedure: procedureName, inconclusive: [] });
  }

  // Validate --step if provided
  if (options.step) {
    const found = procedure.steps.find((s) => s.id === options.step);
    if (!found) {
      const validIds = procedure.steps.map((s) => s.id).join(", ");
      return err({
        cause: "not-found",
        message: `Unknown step "${options.step}". Available steps: ${validIds}`,
      });
    }
  }

  const merge = await unfinishedMerge(boxRoot);
  if (merge !== null) return err({ cause: "merge", message: merge });
  const commitRunWork = createRunCommit(boxRoot, await captureBaseline(boxRoot));

  // Create run directory. Domain time (getBoxTime) so a scenario test's frozen
  // clock produces a deterministic run-dir name.
  const timestamp = getBoxTime(boxRoot)
    .toISOString()
    .replace(/[.:]/g, "")
    .replace("T", "T")
    .slice(0, 15);
  const runDirName = `${procedureName}_${timestamp}`;
  const runDir = path.join(getBoxDir(boxRoot, "procedureRuns"), runDirName);
  await fs.mkdir(runDir, { recursive: true });

  const runCardPath = path.join(runDir, "run.procedure-run.card");

  // Generate initial run card
  const now = getBoxTimeISO(boxRoot);
  const relProcedurePath = path.relative(boxRoot, procedureCardPath);
  const initialRunCard = buildInitialRunCard({ procedure, procedurePath: relProcedurePath, startedAt: now, ...(options.directive && { directive: options.directive }) });
  await fs.writeFile(runCardPath, initialRunCard);

  // The on-disk card is the "procedure is running" signal (see
  // loadRunningProcedures), but the start commit is deferred until a step
  // actually does something — a run where every step skips is a no-op whose
  // dir is removed below, leaving no git trace. Provenance for no-op ticks
  // lives in scheduler.jsonl.
  let materialized = false;
  const ensureMaterialized = async (): Promise<void> => {
    if (materialized) return;
    materialized = true;
    await commitRunWork({
      message: `Start procedure: ${procedureName}`,
      trailers: { Procedure: procedureName },
    });
  };

  ctx.writeLine(`Starting procedure: ${procedure.name}`);
  ctx.writeLine(`Run: ${path.relative(boxRoot, runDir)}`);
  ctx.writeLine("");

  // Execute steps (optionally filtered to a single step)
  const { allSucceeded, failedStepId, failedStepError, inconclusive } = await runSteps({
    ctx,
    boxRoot,
    procedure,
    procedureCardPath,
    runCardPath,
    relProcedurePath,
    options,
    ensureMaterialized,
    commitRunWork,
  });

  return finalizeRun({
    ctx,
    boxRoot,
    procedure,
    runDir,
    runCardPath,
    result: { allSucceeded, failedStepId, failedStepError, inconclusive },
    materialized,
    commitRunWork,
  });
}

/**
 * The non-verdicts a run card already records — one per step whose validate
 * phase reached no verdict. The card is the only record: the run that wrote it
 * has exited, so `bbx procedure resume` reads the reason back rather than
 * re-deriving (or re-running) it.
 */
function recordedInconclusive(run: ProcedureRunFields): ProcedureInconclusive[] {
  return run.steps.flatMap((step) => {
    const validate = step.validate;
    if (validate?.status !== "inconclusive") return [];
    const detail =
      (validate.error === undefined ? null : parseInconclusiveValidateError(validate.error)) ??
      "reached no verdict";
    return [{ stepId: step.id, reason: validate.reason ?? "unknown", detail }];
  });
}

/**
 * Answer a resume request against a run whose work is done but unjudged.
 * Nothing is re-run and nothing is re-judged — resume has no re-review path —
 * so the honest answer is the non-verdict itself, which the CLI turns into the
 * same stderr line and exit code `bbx procedure run` produced.
 */
function reportStandingInconclusive(args: {
  ctx: CommandContext;
  run: ProcedureRunFields;
  relRunDir: string;
}): Result<ProcedureOutcome, ProcedureError> {
  const { ctx, run, relRunDir } = args;
  const inconclusive = recordedInconclusive(run);
  ctx.writeLine(
    `Run completed with no verdict: ${relRunDir} — nothing to resume (resume does not re-judge)`
  );
  for (const item of inconclusive) {
    ctx.writeLine(`  Review of ${item.stepId} ${item.detail} — the work is unjudged, not rejected.`);
  }
  return ok({ status: "inconclusive", procedure: run.procedure, inconclusive });
}

/**
 * Resume a failed (or interrupted) procedure run from its first
 * not-yet-completed step, reusing the existing run dir and card. Earlier
 * completed/skipped steps are not re-run.
 */
export async function resumeProcedure(params: {
  ctx: CommandContext;
  runDir?: string;
  options?: ProcedureOptions;
}): Promise<Result<ProcedureOutcome, ProcedureError>> {
  const { ctx, options = {} } = params;
  const { boxRoot } = ctx;

  const runDir = await resolveRunDir(boxRoot, params.runDir);
  if (runDir === null) {
    return err({ cause: "resume", message: "No procedure run found to resume." });
  }
  const runCardPath = path.join(runDir, "run.procedure-run.card");

  let run;
  try {
    run = parseProcedureRun(await fs.readFile(runCardPath, "utf-8"));
  } catch (e) {
    return err({ cause: "parse", message: `Could not read run card: ${errorMessage(e)}` });
  }
  if (run === null) {
    return err({ cause: "parse", message: `Could not parse run card: ${runCardPath}` });
  }

  const relRunDir = path.relative(boxRoot, runDir);
  if (run.outcome === "completed") {
    ctx.writeLine(`✓ Run already completed: ${relRunDir} — nothing to resume`);
    return ok({ status: "completed", procedure: run.procedure, inconclusive: [] });
  }
  // An inconclusive run has nothing to resume — every step's work finished —
  // but it is not "completed" either, and saying so is what this whole path
  // exists to stop. Report the standing non-verdict, in the same words and
  // with the same exit code as the original run.
  if (run.outcome === "inconclusive") {
    return reportStandingInconclusive({ ctx, run, relRunDir });
  }

  // Resume index: the first step that is neither completed nor skipped (both
  // are terminal-success and never re-run). Since execution halts at the first
  // failure, this is the failed step, and everything after it is pending.
  const resumeStep = run.steps.find((s) => s.status !== "completed" && s.status !== "skipped");
  if (resumeStep === undefined) {
    if (recordedInconclusive(run).length > 0) {
      return reportStandingInconclusive({ ctx, run, relRunDir });
    }
    ctx.writeLine(`✓ All steps already completed: ${relRunDir} — nothing to resume`);
    return ok({ status: "completed", procedure: run.procedure, inconclusive: [] });
  }

  // Load the procedure definition the run was created from.
  const procedureCardPath = path.isAbsolute(run.procedure)
    ? run.procedure
    : path.join(boxRoot, run.procedure);
  try {
    await fs.access(procedureCardPath);
  } catch (e) {
    console.warn(`Procedure definition not accessible at ${procedureCardPath}:`, e);
    return err({ cause: "not-found", message: `Procedure definition not found: ${procedureCardPath}` });
  }
  const procedure = await loadProcedureDefinition(procedureCardPath);

  // The resume step must still exist in the (possibly edited) definition.
  if (!procedure.steps.some((s) => s.id === resumeStep.id)) {
    return err({
      cause: "resume",
      message: `Step "${resumeStep.id}" no longer exists in procedure definition: ${run.procedure}`,
    });
  }

  const merge = await unfinishedMerge(boxRoot);
  if (merge !== null) return err({ cause: "merge", message: merge });

  // Re-open the run: no outcome is the on-disk "not finished" signal.
  await reopenRunCard(runCardPath);

  ctx.writeLine(`Resuming procedure: ${procedure.name}`);
  ctx.writeLine(`Run: ${relRunDir}`);
  ctx.writeLine(`From step: ${resumeStep.id}`);
  ctx.writeLine("");

  // The run dir already has commits, so materialization is a no-op.
  const ensureMaterialized = (): Promise<void> => Promise.resolve();
  const commitRunWork = createRunCommit(boxRoot, null);

  const resumeOptions: ProcedureOptions = { ...options, fromStep: resumeStep.id };
  if (run.directive !== undefined && resumeOptions.directive === undefined) {
    resumeOptions.directive = run.directive;
  }

  const { allSucceeded, failedStepId, failedStepError, inconclusive } = await runSteps({
    ctx,
    boxRoot,
    procedure,
    procedureCardPath,
    runCardPath,
    relProcedurePath: run.procedure,
    options: resumeOptions,
    ensureMaterialized,
    commitRunWork,
  });

  return finalizeRun({
    ctx,
    boxRoot,
    procedure,
    runDir,
    runCardPath,
    result: { allSucceeded, failedStepId, failedStepError, inconclusive },
    materialized: true,
    commitRunWork,
  });
}
