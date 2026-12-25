/** Bounded data repair; questions and Git receipts retain unfinished decisions. */
import { MIGRATION_REPAIR_DIRECTIVE } from "./migration-repair-policy.js";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { captureMigrationSnapshot, changedMigrationPaths } from "./migration-recovery.js";
import { createAgent } from "./agent/invoke/core.js";
import { loadJobModel } from "./model-policy.js";
import { cardFields, parseCardText } from "./card-io.js";
import { QuestionSchema, createTextQuestionTemplate, questionState } from "../schemas/question.js";
import { errnoCode } from "../shared/error-guards.js";
import { getBoxTimeISO } from "../lib/time.js";
import { withBoxGitLock } from "../lib/git-lock.js";
import { findAbsoluteMachinePaths, redactAbsoluteMachinePaths } from "../lib/absolute-path-check.js";
import type { ManifestEntry } from "./migrations.js";
import { gitEnvironment } from "../lib/git/env.js";


class MigrationRepairUnavailableError extends Error {
  constructor(reason: string) { super(`Migration repair could not start: ${reason}`); this.name = "MigrationRepairUnavailableError"; }
}
const exec = promisify(execFile);
const directory = "_bookkeeping/questions";
const schemas = new Map([["question", QuestionSchema]]);
const outcome = z.object({ status: z.enum(["repaired", "needs-human", "failed"]), reason: z.string() });


async function migrationQuestionFiles(boxRoot: string): Promise<string[]> {
  const names = await readdir(join(boxRoot, directory)).catch((error: unknown) => {
    if (errnoCode(error) === "ENOENT") return []; throw error;
  });
  return names.filter((entry) => entry.startsWith("Migration_") && entry.endsWith(".question.card")).map((name) => `${directory}/${name}`);
}

/**
 * The card, null when it is absent, or `malformed` when a person or agent
 * edited it into a shape QuestionSchema refuses. A malformed card is never an
 * answer; callers report it as an open question so one bad card cannot stop
 * every sweep.
 */
async function question(boxRoot: string, file: string) {
  let content: string;
  try {
    content = await readFile(join(boxRoot, file), "utf8");
  } catch (error) { if (errnoCode(error) === "ENOENT") return null; throw error; }
  try {
    return { content, fields: cardFields(parseCardText(content, { source: file, schemas }), QuestionSchema) };
  } catch (error) {
    return { malformed: error instanceof Error ? error.message : String(error) };
  }
}

export async function migrationQuestions(boxRoot: string): Promise<string[]> {
  const pending: string[] = [];
  for (const file of await migrationQuestionFiles(boxRoot)) {
    const existing = await question(boxRoot, file);
    if (existing === null || "malformed" in existing || questionState(existing.fields) !== "answered") pending.push(file);
  }
  return pending;
}

/** The migration a `Migration_<name>-N.question.card` path asks about. */
function questionMigration(file: string): string | undefined {
  return /Migration_(.+)-\d+\.question\.card$/.exec(file)?.[1];
}

/**
 * Pending questions the manifest has overtaken: the migration is recorded,
 * and the question is not the one its partial apply recorded, so it is from a
 * failed earlier run. Its answer would authorize a repair of a migration that
 * has applied; the sweep deletes the card (git history keeps it).
 */
export async function supersededMigrationQuestions(boxRoot: string, manifest: readonly ManifestEntry[]): Promise<string[]> {
  const pending = await migrationQuestions(boxRoot);
  return pending.filter((file) => {
    const name = questionMigration(file);
    const entry = manifest.find((candidate) => candidate.name === name);
    return entry !== undefined && entry.question !== file;
  });
}

/**
 * Rewrite machine paths in unanswered migration questions written before their
 * failure text was redacted. The box commit lint refuses such a card, so its
 * commit, and every later commit that carries it, fails. An unanswered card
 * holds only engine text; an answer is never rewritten. Returns the files rewritten.
 */
export async function redactMigrationQuestions(boxRoot: string): Promise<string[]> {
  const rewritten: string[] = [];
  for (const file of await migrationQuestions(boxRoot)) {
    const existing = await question(boxRoot, file);
    if (existing === null || "malformed" in existing || findAbsoluteMachinePaths(existing.content).length === 0) continue;
    const { content } = existing;
    const redacted = redactAbsoluteMachinePaths(content);
    cardFields(parseCardText(redacted, { source: file, schemas }), QuestionSchema);
    await writeFile(join(boxRoot, file), redacted);
    rewritten.push(file);
  }
  return rewritten;
}

export function finishMigrationRepair(boxRoot: string, name: string): Promise<void> {
  return withBoxGitLock(boxRoot, async () => {
    await exec("git", ["update-ref", "-d", `refs/bbx/migrations/${name}/repair-started`], { cwd: boxRoot, env: gitEnvironment() });
  });
}

/** One attempt's verdict, from the runner that can prove it, never from agent prose. */
interface AttemptOutcome { code: number; reason: string; sessionId?: string | undefined; failure?: string | undefined }

interface BoundedAttempt {
  boxRoot: string; name: string; recoveryRef: string; failure: string; code: number;
  signal?: AbortSignal | undefined;
  /** The directive of the question written when the attempt fails. */
  directive: string;
  /** Runs once under the receipt; `answer` is the boxholder's latest answered question, if any. */
  attempt: (answer: string) => Promise<AttemptOutcome>;
}

/**
 * At most one unfinished attempt per migration, ever, without a human answer.
 * An unanswered question returns at once; a receipt left by an attempt that
 * never finished writes the next question instead of running again; a failed
 * attempt writes the next question. Only a finished attempt clears the receipt.
 */
export async function runBoundedAttempt(opts: BoundedAttempt): Promise<{ code: number; question?: string | undefined; sessionId?: string | undefined; stale?: true | undefined }> {
  let attempt = 0;
  let answer = "";
  let file: string;
  for (;;) {
    file = `${directory}/Migration_${opts.name}-${String(attempt)}.question.card`;
    const existing = await question(opts.boxRoot, file);
    if (!existing) break;
    // `stale`: the question predates this run and does not carry its output.
    if ("malformed" in existing || questionState(existing.fields) !== "answered") return { code: opts.code, question: file, stale: true };
    answer = `Previous answered question (${file}):\n${existing.content}`;
    attempt += 1;
  }
  const receipt = `refs/bbx/migrations/${opts.name}/repair-started`;
  // A receipt from an attempt that never finished points at that attempt's snapshot, not this pass's.
  const refs = await exec("git", ["for-each-ref", "--format=%(objectname)", receipt], { cwd: opts.boxRoot, env: gitEnvironment() });
  let recoveryRef = refs.stdout.trim() || opts.recoveryRef;
  let reason = "The previous attempt did not reach a verified committed result. Inspect its Git recovery and partial output before authorizing another attempt.";
  let { failure } = opts;
  let sessionId: string | undefined;
  let code = opts.code;
  if (!refs.stdout.trim()) {
    recoveryRef = opts.recoveryRef;
    await withBoxGitLock(opts.boxRoot, async () => {
      await exec("git", ["update-ref", receipt, opts.recoveryRef], { cwd: opts.boxRoot, env: gitEnvironment() });
    });
    opts.signal?.throwIfAborted();
    const attempted = await opts.attempt(answer);
    opts.signal?.throwIfAborted();
    sessionId = attempted.sessionId;
    code = attempted.code;
    if (code === 0) return { code, sessionId };
    reason = attempted.reason;
    failure = attempted.failure ?? failure;
  }
  const content = createTextQuestionTemplate({
    title: `Migration ${opts.name} needs a decision`,
    memo: `Migration ${opts.name} needs attention`, askedAt: getBoxTimeISO(opts.boxRoot),
    // Failure output names host paths; the box commit lint refuses them in a card.
    prompt: redactAbsoluteMachinePaths(`${reason}\nMigration: ${opts.name}\nRecovery: ${recoveryRef}\n${failure}`),
    directive: opts.directive,
  });
  cardFields(parseCardText(content, { source: file, schemas }), QuestionSchema);
  await mkdir(join(opts.boxRoot, directory), { recursive: true });
  await writeFile(join(opts.boxRoot, file), content, { flag: "wx" });
  return { code, question: file, sessionId };
}

/** Retry is supplied by the deterministic runner, never inferred from agent prose. */
export function repairMigration(opts: {
  boxRoot: string; name: string; recoveryRef: string; failure: string; code: number;
  signal?: AbortSignal | undefined;
  retry: () => Promise<number>; agent?: ReturnType<typeof createAgent> | undefined;
}): ReturnType<typeof runBoundedAttempt> {
  return runBoundedAttempt({
    ...opts,
    directive: `Inspect the migration manifest. If ${opts.name} is recorded, repair the affected cards against the current schema using this answer; never replay its old script. Otherwise this answer authorizes one bounded migration repair attempt. ${MIGRATION_REPAIR_DIRECTIVE}`,
    attempt: async (answer) => {
      const beforeAgent = await captureMigrationSnapshot(opts.boxRoot, opts.name);
      const agent = opts.agent ?? createAgent({ name: "migration-repair", onOutput: (text) => process.stderr.write(text) });
      const model = await loadJobModel(opts.boxRoot, "migration-repair");
      const result = await agent.invokeStructured(outcome, {
        signal: opts.signal,
        ...(model !== null && { model }),
        boxRoot: opts.boxRoot, maxTurns: 12, systemPrompt: MIGRATION_REPAIR_DIRECTIVE,
        prompt: `Migration: ${opts.name}\nRecovery: ${opts.recoveryRef}\nFailure:\n${opts.failure}\n${answer}`,
      });
      opts.signal?.throwIfAborted();
      if (!result.success && result.invocationFailure && (await changedMigrationPaths(opts.boxRoot, beforeAgent)).length === 0) {
        await finishMigrationRepair(opts.boxRoot, opts.name);
        throw new MigrationRepairUnavailableError(result.error);
      }
      const code = await opts.retry();
      return { code, sessionId: result.sessionId, reason: result.success ? result.data.reason : result.error };
    },
  });
}

/** A procedure migration run by the unattended sweep: one run per human answer. */
export function runProcedureMigration(opts: {
  boxRoot: string; name: string; recoveryRef: string; signal?: AbortSignal | undefined;
  run: () => Promise<number>; output: () => string;
}): ReturnType<typeof runBoundedAttempt> {
  return runBoundedAttempt({
    boxRoot: opts.boxRoot, name: opts.name, recoveryRef: opts.recoveryRef, signal: opts.signal, code: 1, failure: "",
    directive: `Migration ${opts.name} is a procedure that an agent applies. Its last run failed; the output is in this question. Fix what blocked it, then answer: the answer authorizes the next scheduled pass to run the procedure once more.`,
    attempt: async () => ({ code: await opts.run(), reason: "The procedure exited nonzero; its output follows.", failure: opts.output() }),
  });
}

/**
 * A retired migration that failed: the box never applied it, and the migrator
 * is in git history. No agent attempt can succeed, so the question goes to the
 * boxholder at once; an answer authorizes the next pass to ask again.
 */
export function runRetiredMigration(opts: {
  boxRoot: string; name: string; recoveryRef: string; signal?: AbortSignal | undefined;
  code: number; failure: string;
}): ReturnType<typeof runBoundedAttempt> {
  return runBoundedAttempt({
    ...opts,
    directive: `Migration ${opts.name} was retired and this box never applied it. Restore its migrator from git history, run it by hand, and record it in the manifest; no agent attempt is made.`,
    attempt: () => Promise.resolve({ code: opts.code, reason: "The migration is retired and needs a human; no agent repair was attempted.", failure: opts.failure }),
  });
}
