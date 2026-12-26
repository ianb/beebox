/**
 * Phase-level helpers for the procedure engine: running a phase's shell
 * commands, validation, git-clean enforcement, agent context blocks, and
 * locating a step's line range in its definition card.
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { getStatus, stageAll, commit, getHead, withBoxGitLock } from "../../../lib/git/core/operations.js";
import { getRangeDiff } from "../../../lib/git-range.js";
import { BOX_DIRS } from "../../../lib/paths/core.js";
import { boxLocalDay } from "../../box/local-day.js";
import { runShell, CHECK_SKIP_CODE } from "../shell.js";
import { evaluateInstructions } from "./validate-model.js";
import { invariant, assertNever } from "../../../shared/invariant.js";
import type { InconclusiveReason } from "../../../shared/inconclusive.js";
import type { CommandContext } from "../../command-runner.js";
import type { ParsedPhase, ParsedStep, AgentFactory, ProcedureSeverity, ValidateStatus } from "../engine-types.js";
import { errnoCode } from "../../../shared/error-guards.js";

/**
 * The instruction judge sees the step's diff minus what the engine itself
 * writes while the step runs: the run's own procedure-run card and the usage
 * session manifest. Those land in the step's commit range (git-clean commits
 * them), and a judge told "touch nothing but X" failed real steps for them.
 */
const JUDGED_DIFF_PATHS = [
  `:(exclude)${BOX_DIRS.procedureRuns}`,
  `:(exclude)${BOX_DIRS.usage}`,
];

export interface PhaseShellResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  skipped: boolean;
}

/**
 * Execute shell commands in a phase, returning the combined result.
 */
export async function executePhaseShells(
  boxRoot: string,
  phase: ParsedPhase
): Promise<PhaseShellResult> {
  let combinedStdout = "";
  let combinedStderr = "";

  for (const script of phase.shells) {
    const result = await runShell(boxRoot, script);
    if (result.stdout) {
      combinedStdout += (combinedStdout ? "\n" : "") + result.stdout;
    }
    if (result.stderr) {
      combinedStderr += (combinedStderr ? "\n" : "") + result.stderr;
    }

    if (result.skipped) {
      return { exitCode: CHECK_SKIP_CODE, stdout: combinedStdout, stderr: combinedStderr, skipped: true };
    }
    if (result.exitCode !== 0) {
      return { exitCode: result.exitCode, stdout: combinedStdout, stderr: combinedStderr, skipped: false };
    }
  }

  return { exitCode: 0, stdout: combinedStdout, stderr: combinedStderr, skipped: false };
}

/**
 * Parameters for executeValidation
 */
export interface ExecuteValidationParams {
  ctx: CommandContext;
  boxRoot: string;
  step: ParsedStep;
  procedureName: string;
  /** Git ref captured before the run phase — start of the step's diff range. */
  baseline?: string;
  /** Git ref after the run phase (post-ensureGitClean) — end of the range. */
  gitRef?: string;
  /** Agent factory override for the instruction-validation judge. */
  createAgent?: AgentFactory;
}

/** What a validate phase produced. */
export interface ValidationPhaseResult {
  status: ValidateStatus;
  stdout?: string;
  review?: string;
  /** Set when `status` is "inconclusive": why no verdict was reached. */
  inconclusiveReason?: InconclusiveReason;
  /** Set when `status` is "inconclusive": the human phrase for the reason. */
  inconclusiveDetail?: string;
  invocationFailure?: string;
}

/** Map a failing check to a status given the phase severity. */
function failStatus(severity: ProcedureSeverity): "warn" | "fail" {
  return severity === "warn" ? "warn" : "fail";
}

/**
 * Execute validation phase.
 *
 * Two kinds of check, both gated by `severity`: `shells:` (objective exit code)
 * and `instructions:` (model-judged against the step's git diff). A failing
 * shell check short-circuits the model call. A failing `review` check returns
 * `fail` here; the auto-retry that tries to heal it (and the terminal gate when
 * it can't) lives in `runAndValidate` (engine-run-phase.ts).
 *
 * A judge that reached no verdict returns `inconclusive` — which is not a
 * failing check and gates nothing, whatever the severity. It wins over a
 * shell `warn` in the single `status` field, because "one check warned and
 * another never decided" reads as unknown, not as a completed warning; the
 * shell's own text stays in `stdout`.
 */
export async function executeValidation(
  params: ExecuteValidationParams
): Promise<ValidationPhaseResult> {
  const { ctx, boxRoot, step, procedureName } = params;
  invariant(step.validate, "executeValidation requires step.validate (checked by callers before invoking)");
  const { phase, severity, model } = step.validate;
  let status: ValidateStatus = "pass";
  let stdout = "";
  let review: string | undefined = undefined;
  let invocationFailure: string | undefined = undefined;
  let inconclusiveReason: InconclusiveReason | undefined = undefined;
  let inconclusiveDetail: string | undefined = undefined;

  // Run shell checks
  if (phase.shells.length > 0) {
    const shellResult = await executePhaseShells(boxRoot, phase);
    stdout = shellResult.stdout;

    if (shellResult.exitCode !== 0) {
      status = failStatus(severity);
      ctx.writeLine(
        severity === "warn"
          ? `  Validation warning: ${stdout || shellResult.stderr}`
          : `✗   Validation failed: ${stdout || shellResult.stderr}`
      );
    } else {
      ctx.writeLine(`✓ Validation passed${stdout ? `: ${stdout}` : ""}`);
    }
  }

  // Run instruction checks (model evaluation against the step's diff). Skipped
  // when a shell check already hard-failed — no point paying for a verdict.
  if (phase.instructions.length > 0 && status !== "fail") {
    const diff =
      params.baseline && params.gitRef
        ? await getRangeDiff(boxRoot, { range: `${params.baseline}..${params.gitRef}`, paths: JUDGED_DIFF_PATHS })
        : "";
    const verdict = await evaluateInstructions({
      boxRoot,
      instructions: phase.instructions,
      whys: phase.whys,
      diff,
      name: `procedure-${procedureName}-validate`,
      ...(model && { model }),
      ...(params.createAgent && { createAgent: params.createAgent }),
    });
    review = verdict.review;

    switch (verdict.outcome) {
      case "invocation-failure":
        invocationFailure = verdict.error;
        status = failStatus(severity);
        ctx.writeLine(`✗   Instruction check could not run: ${verdict.error}`);
        break;
      case "inconclusive":
        status = "inconclusive";
        inconclusiveReason = verdict.reason;
        inconclusiveDetail = verdict.detail;
        ctx.writeLine(`  Instruction check inconclusive: ${verdict.review}`);
        break;
      case "verdict":
        if (verdict.passed) {
          ctx.writeLine(`✓ Instruction check passed: ${verdict.review}`);
        } else {
          status = failStatus(severity);
          ctx.writeLine(
            severity === "warn"
              ? `  Instruction check warning: ${verdict.review}`
              : `✗   Instruction check failed: ${verdict.review}`
          );
        }
        break;
      default:
        assertNever(verdict);
    }
  }

  const result: ValidationPhaseResult = { status };
  if (stdout) {
    result.stdout = stdout;
  }
  if (review) {
    result.review = review;
  }
  if (inconclusiveReason !== undefined) {
    result.inconclusiveReason = inconclusiveReason;
  }
  if (inconclusiveDetail !== undefined) {
    result.inconclusiveDetail = inconclusiveDetail;
  }
  if (invocationFailure !== undefined) {
    result.invocationFailure = invocationFailure;
  }
  return result;
}

/**
 * Parameters for ensureGitClean
 */
export interface EnsureGitCleanParams {
  boxRoot: string;
  stepId: string;
  procedureName: string;
  sessionId?: string;
}

/**
 * Ensure git is clean after a step's run phase.
 * If there are uncommitted changes, make a fallback commit.
 * Returns the git ref of the step's work.
 */
export async function ensureGitClean(params: EnsureGitCleanParams): Promise<string> {
  const { boxRoot, stepId, procedureName, sessionId } = params;
  // The status read decides whether to commit at all, so it belongs inside the
  // lock with the commit it gates — read outside, another writer could commit
  // between the check and the stage and we would attribute its work to this
  // step (or report a stale HEAD as this step's ref).
  return withBoxGitLock(boxRoot, async () => {
    const gitStatus = await getStatus(boxRoot);
    if (gitStatus.clean) {
      // Git is clean — get the latest commit ref
      return getHead(boxRoot);
    }

    // Fallback commit — the agent didn't commit its own work
    await stageAll(boxRoot);
    const trailers: Record<string, string> = {
      Procedure: procedureName,
      Step: stepId,
      "Commit-Source": "procedure-fallback",
    };
    if (sessionId) {
      trailers["Session"] = sessionId;
    }

    // Build a summary of what changed
    const allFiles = [...gitStatus.staged, ...gitStatus.modified, ...gitStatus.untracked];
    const summary = buildFallbackSummary(allFiles);

    return commit(boxRoot, {
      message: `[procedure] ${stepId}: ${summary}`,
      trailers,
    });
  });
}

/**
 * Build a short summary of changed files for fallback commit messages.
 */
function buildFallbackSummary(files: string[]): string {
  if (files.length === 0) return "uncommitted changes";
  if (files.length === 1) {
    const [only] = files;
    invariant(only !== undefined, "files has exactly one element (checked above)");
    return `update ${path.basename(only)}`;
  }

  // Extract basenames and count by directory
  const dirCounts = new Map<string, number>();
  for (const f of files) {
    const dir = path.dirname(f);
    dirCounts.set(dir, (dirCounts.get(dir) || 0) + 1);
  }

  // If all files are in one directory, mention it
  if (dirCounts.size === 1) {
    const entries = [...dirCounts.entries()];
    const entry = entries[0];
    invariant(entry !== undefined, "dirCounts has exactly one entry (size checked above)");
    const [dir] = entry;
    const shortDir = dir.replace(/^.*?\//, ""); // trim leading segment
    return `update ${files.length} files in ${shortDir}`;
  }

  // Multiple dirs — summarize
  return `update ${files.length} files`;
}

/**
 * Parameters for buildContextBlock
 */
export interface BuildContextBlockParams {
  /** Box root, for the "Current date" the agent sees: the box clock in the box's timezone. */
  boxRoot: string;
  runCardPath: string;
  stepId: string;
  procedurePath: string;
  stepLineRange?: string;
  precheckOutput?: string;
  directive?: string;
  /** The schedule this run belongs to, when a scheduled `runs:` started it (`BBX_SCHEDULE_NAME`). */
  scheduleName?: string;
}

/** What a step agent in a scheduled run is told about ending it with a summary (`core/schedule/summary.ts`). */
function scheduledRunBlock(scheduleName: string): string {
  return `<scheduled-run>
This procedure is running as the scheduled task "${scheduleName}". The boxholder sees each run's summary on the dashboard. Before you finish, write one:

    bbx run-summary "<one line: what this run did>" --body "<a few Markdown lines: what changed, what was skipped and why>"

Add \`--priority attention\` only when the boxholder should look at this run (something failed, needs a decision, or is unusual); a routine run is \`normal\`, the default. Longer detail goes in \`--notes\`. A later \`bbx run-summary\` in the same run replaces an earlier one.
</scheduled-run>`;
}

/**
 * Build the context block prepended to agent system prompts.
 */
export async function buildContextBlock(params: BuildContextBlockParams): Promise<string> {
  const { boxRoot, runCardPath, stepId, procedurePath, stepLineRange, precheckOutput, directive, scheduleName } = params;
  const date = await boxLocalDay(boxRoot);
  const stepRef = stepLineRange
    ? `${stepId} (defined at ${procedurePath} ${stepLineRange})`
    : stepId;

  let block = `# Context

Current date: ${date}
Procedure run: ${runCardPath}
Step: ${stepRef}`;

  if (precheckOutput) {
    block += `

<precheck>
${precheckOutput}
</precheck>`;
  }

  if (directive) {
    block += `

<directive>
${directive}
</directive>`;
  }

  if (scheduleName !== undefined) block += `\n\n${scheduledRunBlock(scheduleName)}`;

  return block;
}

/**
 * Find the line range of a step definition in the procedure card.
 */
export async function getStepLineRange(
  procedureCardPath: string,
  stepId: string
): Promise<string | undefined> {
  try {
    const content = await fs.readFile(procedureCardPath, "utf-8");
    const lines = content.split("\n");

    // Steps are YAML list items: `  - id: <stepId>`. The step runs until
    // the next list item at the same indent (another `- id:`) or EOF.
    const idRe = /^(\s*)-\s+id:\s*["']?([^\s"']+)/;
    let startLine: number | undefined;
    let endLine: number | undefined;
    let stepIndent = "";

    for (const [i, line] of lines.entries()) {
      const m = idRe.exec(line);
      if (startLine === undefined) {
        if (m && m[2] === stepId) {
          startLine = i + 1; // 1-indexed
          stepIndent = m[1] ?? "";
        }
        continue;
      }
      // A subsequent list item at the same indent ends this step.
      if (m && (m[1] ?? "") === stepIndent) {
        endLine = i; // previous line is the last of this step
        break;
      }
    }
    if (startLine !== undefined && endLine === undefined) {
      endLine = lines.length;
    }

    if (startLine !== undefined && endLine !== undefined) {
      return `lines ${startLine}-${endLine}`;
    }
  } catch (e) {
    // If we can't read the file, just skip the line range
    if (errnoCode(e) !== "ENOENT") {
      console.warn(`Could not read procedure card for step line range ${procedureCardPath}:`, e);
    }
  }
  return undefined;
}
