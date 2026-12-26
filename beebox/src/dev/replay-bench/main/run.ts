/** `replay-bench run`: builds the base box, starts one process per run, and appends each record. */

import { appendFile, cp, mkdir, readFile } from "node:fs/promises";
import { loadavg } from "node:os";
import { dirname, join } from "node:path";
import { errorMessage } from "../../../shared/error-guards.js";
import type { RunRecord } from "../types.js";
import { buildBaseBox, buildEngine } from "./base-box.js";
import { writeClock } from "./clock.js";
import { benchEnvironment } from "./environment.js";
import type { RunJob } from "../one-run/main/core.js";
import type { RunMeasures } from "../one-run/record.js";
import { giveOpenRouterKey } from "./openrouter.js";
import { planRuns, type PlannedRun } from "./plan.js";
import { runRecorded, startOneRun } from "./one-process.js";
import { createQuietWait, THIS_MACHINE } from "./quiet-machine.js";
import { claimBoxPath, copyBox, makeWorkDir, removeWorkDir } from "../work-dir.js";

const NOTHING: RunMeasures = { turns: [], tokens: { input: 0, output: 0, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0 }, costUsd: null, diff: "", checks: [] };

/** The day before the synthetic cases, when the household last touched its box. */
const BASE_TIME = "2026-11-16T09:00:00-06:00";

interface Bench {
  workDir: string;
  /** Null when only recorded cases run; each of those brings its own box. */
  baseBox: string | null;
  out: string;
  /** Settles when the run may start: true when its times will count. */
  readyToTime: () => Promise<boolean>;
  keep: boolean;
}

/** Make the run's box and start its process. Everything it writes is in `slotDir`. */
async function runInSlot({ benchCase, arm }: PlannedRun, { bench, boxRoot }: { bench: Bench; boxRoot: string }): Promise<RunMeasures> {
  const slotDir = dirname(boxRoot);
  const [evidenceDir, clockDir, stateDir] = [join(slotDir, "evidence"), join(slotDir, "clock"), join(slotDir, "state")];
  for (const dir of [evidenceDir, stateDir]) await mkdir(dir);
  await writeClock(clockDir, benchCase.at);
  const env = benchEnvironment(process.env, { stateDir, clockDir, boxTime: benchCase.at });
  const job: RunJob = { boxRoot, caseId: benchCase.id, recordedDir: null, armId: arm.id, resultFile: join(slotDir, "result.json"), evidenceDir };
  const logFile = join(evidenceDir, "process.log");
  if (arm.openRouter !== undefined) await giveOpenRouterKey(join(stateDir, "secrets.json"));
  if (bench.baseBox === null) await runRecorded(benchCase, { job, login: arm.openRouter !== undefined ? "openrouter" : arm.engine === "codex" ? "codex" : "claude", env, clockDir, logFile });
  else {
    await copyBox(bench.baseBox, boxRoot);
    await startOneRun(job, { command: [], env, logFile });
  }
  // eslint-disable-next-line no-restricted-syntax -- written a moment ago by our own process, from a value of this type
  return JSON.parse(await readFile(job.resultFile, "utf8")) as RunMeasures;
}

async function measure(planned: PlannedRun, { bench, runId }: { bench: Bench; runId: string }): Promise<RunMeasures> {
  const boxRoot = await claimBoxPath(bench.workDir, runId);
  const slotDir = dirname(boxRoot);
  try {
    return await runInSlot(planned, { bench, boxRoot });
  } finally {
    await cp(join(slotDir, "evidence"), join(bench.out, "evidence", runId), { recursive: true });
    if (!bench.keep) await removeWorkDir(slotDir);
  }
}

async function runOne(planned: PlannedRun, { bench, runId }: { bench: Bench; runId: string }): Promise<RunRecord> {
  const { benchCase, arm } = planned;
  const timed = await bench.readyToTime();
  const about = {
    runId,
    startedAt: new Date().toISOString(),
    caseId: benchCase.id,
    caseTitle: benchCase.title,
    jobType: benchCase.jobType,
    origin: benchCase.origin,
    armId: arm.id,
    engine: arm.engine,
    model: arm.model,
    timed,
    silenceExpected: benchCase.silenceExpected,
    history: benchCase.history,
    loadAverage: Number((loadavg()[0] ?? 0).toFixed(2)),
  };
  try {
    return { ...about, ...(await measure(planned, { bench, runId })), error: null };
  } catch (error) {
    return { ...about, ...NOTHING, error: errorMessage(error).replaceAll(bench.workDir, "/work") };
  }
}

function seconds(ms: number | null | undefined): string {
  return ms === null || ms === undefined ? "-" : `${(ms / 1000).toFixed(1)}s`;
}

function progressLine(record: RunRecord): string {
  const [turn] = record.turns;
  const failed = record.checks.filter((check) => !check.pass).map((check) => (check.critical ? `CRITICAL ${check.name}` : check.name));
  // What a check or an error says about a recorded case can quote the person.
  const cost = record.costUsd === null ? "unpriced" : `$${record.costUsd.toFixed(4)}`;
  if (record.origin === "recorded") {
    const passed = record.checks.length - failed.length;
    const ending = record.error === null ? `${String(passed)}/${String(record.checks.length)} checks` : "ERROR";
    return `${record.jobType.padEnd(12)} ${record.armId.padEnd(12)} answer ${seconds(turn?.answerMs)} settled ${seconds(turn?.settledMs)} ${cost}  ${ending}`;
  }
  const verdict = record.error === null ? (failed.length === 0 ? "pass" : `FAIL ${failed.join("; ")}`) : `ERROR ${record.error}`;
  return `${record.jobType.padEnd(12)} ${record.armId.padEnd(12)} first ${seconds(turn?.firstVisibleMs)} answer ${seconds(turn?.answerMs)} settled ${seconds(turn?.settledMs)} ${cost}  ${verdict}`;
}

export async function runRunCommand(args: string[]): Promise<void> {
  const stamp = new Date().toISOString().replaceAll(/[.:]/g, "-");
  const plan = await planRuns(args, stamp);
  for (const reason of plan.skipped) console.log(`skipped ${reason}`);
  const { out } = plan;
  await mkdir(out, { recursive: true });
  const workDir = await makeWorkDir();
  try {
    const clockDir = join(workDir, "clock");
    await writeClock(clockDir, BASE_TIME);
    // Both ways start the engine's command, which also builds its bundle; a sandboxed run cannot.
    const env = benchEnvironment(process.env, { stateDir: workDir, clockDir, boxTime: BASE_TIME });
    const baseBox = plan.recorded ? await buildEngine(env) : await buildBaseBox(workDir, env);
    const bench: Bench = { workDir, baseBox, out, readyToTime: plan.parallel === 1 ? createQuietWait(plan.waitMinutes * 60_000, THIS_MACHINE) : () => Promise.resolve(false), keep: plan.keep };
    const waiting = plan.runs.map((planned, index) => ({ planned, runId: `${stamp}-${String(index + 1).padStart(3, "0")}` }));
    const worker = async (): Promise<void> => {
      for (let next = waiting.shift(); next !== undefined; next = waiting.shift()) {
        const record = await runOne(next.planned, { bench, runId: next.runId });
        await appendFile(join(out, "runs.jsonl"), `${JSON.stringify(record)}\n`);
        console.log(progressLine(record));
      }
    };
    await Promise.all(Array.from({ length: plan.parallel }, worker));
    console.log(join(out, "runs.jsonl"));
  } finally {
    if (plan.keep) console.log(`boxes kept in ${workDir}`);
    else await removeWorkDir(workDir);
  }
}
