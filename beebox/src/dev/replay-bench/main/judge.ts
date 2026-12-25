/**
 * `replay-bench judge`: asks two models which of two outcomes serves the person
 * better, and appends the verdicts to `judgments.jsonl` beside the runs.
 * plan:fast-cheap-box, Track 2.
 *
 *   replay-bench judge --calibrate tune|report [--judge opus,sol] [--parallel n]
 *   replay-bench judge --runs <dir or runs.jsonl> [--runs ..] [--reference opus] [--candidate id,..] [--judge opus,sol] [--parallel n] [--whole-cases] [--stop-when-clear]
 *
 * A judge is refused until it has passed the `report` half of the planted pairs
 * under the prompt in use. What it says about recorded cases stays in the
 * private data directory; this prints counts only.
 */

import { execFile } from "node:child_process";
import { appendFile, mkdtemp, readFile, realpath, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseArgs, promisify } from "node:util";
import { PACKAGE_ROOT } from "../../../lib/package-root.js";
import { errnoCode, errorMessage } from "../../../shared/error-guards.js";
import { invariant } from "../../../shared/invariant.js";
import { CASES } from "../cases.js";
import { loadRecordedCases } from "../recorded/cases.js";
import type { JobType, RunRecord } from "../types.js";
import { BenchUsageError, RECORDED_DATA } from "./plan.js";
import { readRuns } from "./report/read-runs.js";
import { askBothOrders, categorizeLoss, realJudge } from "./judge/ask.js";
import { hasPassed, runCalibration } from "./judge/calibration/run.js";
import { acrossChats, chatOf } from "./judge/chat.js";
import type { JudgedJob } from "./judge/evidence.js";
import { pairRuns, wholeCases, type RunPair } from "./judge/pairs.js";
import { eachOf } from "./judge/pool.js";
import { PROMPT_VERSION } from "./judge/prompt.js";
import { isSettled } from "./judge/stopping.js";
import { verdictReport } from "./judge/verdict-report.js";
import { JUDGE_IDS, judgmentSchema, type JudgeId, type Judgment } from "./judge/verdict.js";

const CALIBRATION_DIR = join(PACKAGE_ROOT, "src", "dev", "reports", "replay-bench", "judge-calibration");
const JUDGMENTS = "judgments.jsonl";

class NotCalibratedError extends BenchUsageError {
  constructor(judge: JudgeId) {
    super(`the ${judge} judge has not passed calibration with this prompt; run: replay-bench judge --calibrate report --judge ${judge}`);
    this.name = "NotCalibratedError";
  }
}

class JudgeUsageError extends BenchUsageError {
  constructor() {
    super("judge needs --calibrate tune|report, or --runs <dir or runs.jsonl>; --judge takes opus,sol and --parallel a whole number");
    this.name = "JudgeUsageError";
  }
}

class UnknownCaseError extends BenchUsageError {
  constructor(caseId: string) {
    super(`the bench no longer has a case named ${caseId}, so its date is not known`);
    this.name = "UnknownCaseError";
  }
}

class RecordedRunsPlaceError extends BenchUsageError {
  constructor(file: string) {
    super(`${file} holds runs of recorded cases outside ${join(RECORDED_DATA, "runs")}; their verdicts would leave the private data directory`);
    this.name = "RecordedRunsPlaceError";
  }
}

async function runsFile(path: string): Promise<string> {
  const given = resolve(path);
  return realpath((await stat(given)).isDirectory() ? join(given, "runs.jsonl") : given);
}

/** Each run, and the file it is in: its verdicts go beside it. */
async function readRunsByFile(paths: string[]): Promise<{ runs: RunRecord[]; dirOf: Map<string, string> }> {
  const files = new Set(await Promise.all(paths.map(runsFile)));
  // Read together first, which refuses a run that is in two files.
  const runs = await readRuns([...files]);
  const dirOf = new Map<string, string>();
  const recordedRuns = join(await realpath(RECORDED_DATA).catch(() => RECORDED_DATA), "runs");
  for (const file of files) {
    for (const run of await readRuns([file])) {
      if (run.origin === "recorded" && !file.startsWith(`${recordedRuns}/`)) throw new RecordedRunsPlaceError(file);
      dirOf.set(run.runId, dirname(file));
    }
  }
  return { runs, dirOf };
}

export async function readJudgments(dir: string): Promise<Judgment[]> {
  try {
    const text = await readFile(join(dir, JUDGMENTS), "utf8");
    return text.split("\n").filter((line) => line !== "").map((line) => judgmentSchema.parse(JSON.parse(line)));
  } catch (error) {
    if (errnoCode(error) === "ENOENT") return [];
    throw error;
  }
}

type CaseFacts = Pick<JudgedJob, "jobType" | "at" | "original">;

/** What a judge needs that a run record does not hold, by case id. */
async function caseFacts(runs: RunRecord[]): Promise<Map<string, CaseFacts>> {
  const facts = new Map(CASES.list.map(({ id, jobType, at }): [string, CaseFacts] => [id, { jobType, at, original: null }]));
  if (runs.every(({ origin }) => origin === "synthetic")) return facts;
  for (const { id, jobType, at, original: { reply, changedFiles } } of await loadRecordedCases(join(RECORDED_DATA, "cases"))) facts.set(id, { jobType, at, original: { reply, changedFiles } });
  return facts;
}

function jobOf({ reference }: RunPair, facts: Map<string, CaseFacts>): JudgedJob {
  const { caseTitle: title, history, turns } = reference;
  const known = facts.get(reference.caseId);
  if (known === undefined) throw new UnknownCaseError(reference.caseId);
  return { title, history, messages: turns.map(({ message }) => message), ...known };
}

function outcomeOf({ turns, diff }: RunRecord): { replies: string[]; diff: string } {
  return { replies: turns.map(({ reply }) => reply), diff };
}

interface JudgeRequest {
  paths: string[];
  referenceArm: string;
  candidates: string[] | null;
  judges: JudgeId[];
  parallel: number;
  scratchRoot: string;
  /** Compare only cases every arm has run, while a pass is still going. */
  wholeCasesOnly: boolean;
  /** Leave a candidate alone in a job type once no further verdict could change the outcome. */
  stopWhenClear: boolean;
}

/** How many pairs a candidate will have in a job type: the pairs at hand, or every recorded case when more are coming. */
function expectedPairs(pairs: readonly RunPair[], facts: Map<string, CaseFacts>): (about: { jobType: JobType; candidateArm: string }) => number {
  const recorded = pairs.some(({ reference }) => reference.origin === "recorded");
  return ({ jobType, candidateArm }) => {
    const atHand = pairs.filter(({ reference, candidate }) => reference.jobType === jobType && candidate.armId === candidateArm).length;
    const cases = [...facts.values()].filter((known) => known.jobType === jobType && known.original !== null).length;
    return recorded ? Math.max(atHand, cases) : atHand;
  };
}

/** A loss counts whether or not its kind could be named. */
async function lossKind(answers: Judgment["answers"], scratchRoot: string): Promise<Pick<Judgment, "lossCategory">> {
  try {
    return { lossCategory: await categorizeLoss(answers, scratchRoot) };
  } catch (error) {
    // Its message can quote a recorded case, so only its name is shown.
    console.warn(`[replay-bench] a serious loss has no kind: ${error instanceof Error ? error.name : "unknown error"}`);
    return {};
  }
}

async function judgeRuns({ paths, referenceArm, candidates, judges, parallel, scratchRoot, wholeCasesOnly, stopWhenClear }: JudgeRequest): Promise<void> {
  for (const judge of judges) if (!(await hasPassed(judge, CALIBRATION_DIR))) throw new NotCalibratedError(judge);
  const { runs, dirOf } = await readRunsByFile(paths);
  const candidateArms = candidates ?? [...new Set(runs.map(({ armId }) => armId))].filter((armId) => armId !== referenceArm);
  const { pairs, leftOut } = pairRuns(wholeCasesOnly ? wholeCases(runs, [referenceArm, ...candidateArms]) : runs, { referenceArm, candidateArms });
  const held = (await Promise.all([...new Set(dirOf.values())].map(readJudgments))).flat().filter(({ promptVersion }) => promptVersion === PROMPT_VERSION);
  const done = new Set(held.map(({ judge, pairId }) => `${judge} ${pairId}`));
  const wanted = new Set(pairs.map(({ pairId }) => pairId));
  const verdicts = held.filter(({ pairId, judge }) => wanted.has(pairId) && judges.includes(judge));
  const facts = await caseFacts(runs);
  const questions = acrossChats(pairs, ({ reference, candidate }) => `${candidate.armId} ${chatOf(reference)}`)
    .flatMap((pair) => judges.map((judge) => ({ judge, pair })))
    .filter(({ judge, pair }) => !done.has(`${judge} ${pair.pairId}`));
  const expected = expectedPairs(pairs, facts);
  const fresh: Judgment[] = [];
  let skipped = 0;
  const { failed, notStarted } = await eachOf(questions, {
    parallel,
    // An error can quote the answer, and so a recorded case.
    failure: ({ judge, pair }, error) => `${pair.pairId} by ${judge}${pair.reference.origin === "recorded" ? "" : `: ${errorMessage(error).slice(0, 300)}`}`,
    work: async ({ judge, pair }) => {
      const { reference, candidate, pairId } = pair;
      const { jobType } = reference;
      if (stopWhenClear && isSettled(verdicts, { judges, jobType, candidateArm: candidate.armId, expected: expected({ jobType, candidateArm: candidate.armId }) })) {
        skipped += 1;
        return;
      }
      const asked = { job: jobOf(pair, facts), reference: outcomeOf(reference), candidate: outcomeOf(candidate) };
      const verdict = await askBothOrders(asked, { ask: realJudge(judge, scratchRoot), referenceFirst: Math.random() < 0.5 });
      const judgment: Judgment = {
        pairId, judge, promptVersion: PROMPT_VERSION, judgedAt: new Date().toISOString(),
        caseId: reference.caseId, jobType, origin: reference.origin,
        referenceArm, candidateArm: candidate.armId, referenceRunId: reference.runId, candidateRunId: candidate.runId, ...verdict,
        ...(verdict.winner === "reference" && verdict.severity === "serious" && (await lossKind(verdict.answers, scratchRoot))),
      };
      const dir = dirOf.get(candidate.runId);
      invariant(dir !== undefined, "every paired run was read from a file");
      await appendFile(join(dir, JUDGMENTS), `${JSON.stringify(judgment)}\n`);
      fresh.push(judgment);
      verdicts.push(judgment);
    },
  });
  console.log(verdictReport(verdicts, judges));
  const calls = fresh.reduce((sum, { answers }) => sum + answers.length, 0);
  console.log(`${String(fresh.length)} new verdicts with ${String(calls)} model answers; ${String(failed)} failed, ${String(notStarted)} not started, ${String(skipped)} not needed; runs left out: ${String(leftOut.length)}`);
}

function commandLine(args: string[]): Omit<JudgeRequest, "scratchRoot"> & { half: "tune" | "report" | null } {
  const { values } = parseArgs({
    args,
    options: {
      calibrate: { type: "string" }, runs: { type: "string", multiple: true }, reference: { type: "string" },
      candidate: { type: "string" }, judge: { type: "string" }, parallel: { type: "string" },
      "whole-cases": { type: "boolean" }, "stop-when-clear": { type: "boolean" },
    },
  });
  const named = (values.judge ?? JUDGE_IDS.join(",")).split(",");
  const judges = JUDGE_IDS.filter((id) => named.includes(id));
  const parallel = Number(values.parallel ?? "4");
  const half = values.calibrate === "tune" || values.calibrate === "report" ? values.calibrate : null;
  const paths = values.runs ?? [];
  const usable = judges.length === named.length && Number.isInteger(parallel) && parallel > 0 && (half === null ? values.calibrate === undefined && paths.length > 0 : paths.length === 0);
  if (!usable) throw new JudgeUsageError();
  return { half, paths, judges, parallel, referenceArm: values.reference ?? "opus", candidates: values.candidate?.split(",") ?? null, wholeCasesOnly: values["whole-cases"] === true, stopWhenClear: values["stop-when-clear"] === true };
}

export async function runJudgeCommand(args: string[]): Promise<void> {
  const { half, ...request } = commandLine(args);
  const scratchRoot = await realpath(await mkdtemp(join(tmpdir(), "replay-judge-")));
  try {
    // Codex starts only inside a git repository.
    await promisify(execFile)("git", ["init", "--quiet", scratchRoot]);
    if (half === null) await judgeRuns({ ...request, scratchRoot });
    else await runCalibration({ half, judges: request.judges, parallel: request.parallel, dir: CALIBRATION_DIR, askAs: (judge) => realJudge(judge, scratchRoot) });
  } finally {
    await rm(scratchRoot, { recursive: true, force: true });
  }
}
