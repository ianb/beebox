/**
 * One case on one arm, in a process of its own: the environment, the box time
 * and a crash all stay inside it. `../main/run.ts` starts it with the allow-listed
 * environment and a job file, and reads the result file it leaves.
 */

import { execFile } from "node:child_process";
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { userInfo } from "node:os";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import { symlinkClaudeMemory } from "../../../core/box/structure/core.js";
import { removeTempCwdTranscripts } from "../../../core/chat/session/transcript-paths.js";
import { generateDocs } from "../../../core/docs-gen/generate/core.js";
import { runTriage } from "../../../core/triage/run/core.js";
import { runReactor } from "../../../core/reactor/engine/core.js";
import { fileRoutineMail } from "../../../cli/commands/wakeup/routine-mail.js";
import { jevJudge } from "../../../core/triage/routine/judge.js";
import { OPENROUTER_KEY_ENV, openRouterDevKey } from "../../lib/openrouter-dev-key.js";
import { createIntakeJobsForUnjobbed } from "../../../cli/commands/wakeup/steps/core.js";
import { errnoCode } from "../../../shared/error-guards.js";
import { ARMS } from "../arms.js";
import { git } from "../box-state.js";
import { CASES } from "../cases.js";
import type { Arm, BenchCase } from "../types.js";
import { loadRecordedCases } from "../recorded/cases.js";
import { assertBenchBox } from "../work-dir.js";
import { runChatJob, type SentTurn } from "./chat-job.js";
import { claudeCalls, codexTurns, createMeteredJev, transcriptFiles, type ModelCall } from "./model-calls.js";
import { measureRun, type RunMeasures } from "./record.js";

const looseObject = z.record(z.string(), z.unknown());

const jobSchema = z.object({
  boxRoot: z.string(),
  caseId: z.string(),
  /** For a recorded case: a directory that holds its file and nothing else. */
  recordedDir: z.string().nullable(),
  armId: z.string(),
  resultFile: z.string(),
  /** Where the transcript and the timed events are kept, for a person to read. */
  evidenceDir: z.string(),
});
export type RunJob = z.infer<typeof jobSchema>;

class UnknownJobError extends Error {
  constructor(job: RunJob) {
    super(`no case ${job.caseId} or no arm ${job.armId}`);
    this.name = "UnknownJobError";
  }
}

class NotSandboxedError extends Error {
  constructor() {
    super("This run can read the home directory, so it is not in the sandbox; a recorded case will not start");
    this.name = "NotSandboxedError";
  }
}

/** Fails closed: only a refusal by the system counts as a sandbox. */
async function assertSandboxed(): Promise<void> {
  try {
    await readdir(userInfo().homedir);
  } catch (error) {
    if (errnoCode(error) === "EPERM") return;
    throw error;
  }
  throw new NotSandboxedError();
}

/** The case file also says what the original box did, so it is gone before the agent starts. */
async function takeRecordedCase(dir: string): Promise<BenchCase | undefined> {
  await assertSandboxed();
  const [benchCase] = await loadRecordedCases(dir);
  await rm(dir, { recursive: true });
  return benchCase;
}

/** Date the files as the case's day: a listing with today's date gives the bench away. */
async function backdate(boxRoot: string, at: string): Promise<void> {
  const stamp = new Date(at).toISOString();
  await promisify(execFile)("find", [".", "-name", "node_modules", "-prune", "-o", "-exec", "touch", "-h", "-d", stamp, "{}", "+"], { cwd: boxRoot });
}

/** Change a JSON object file, which may not exist yet. */
async function editJson(file: string, change: (value: Record<string, unknown>) => Record<string, unknown>): Promise<void> {
  const text = await readFile(file, "utf8").catch((error: unknown) => {
    if (errnoCode(error) === "ENOENT") return "{}";
    throw error;
  });
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(change(looseObject.parse(JSON.parse(text))), null, 2)}\n`);
}

/** Lay the case's files over the box, point the box at the arm's model, and commit both. */
async function prepareBox(boxRoot: string, { benchCase, arm }: { benchCase: BenchCase; arm: Arm }): Promise<string> {
  for (const remote of (await git(boxRoot, ["remote"])).split("\n").filter((name) => name !== "")) await git(boxRoot, ["remote", "remove", remote]);
  for (const [path, text] of Object.entries(benchCase.files)) {
    await mkdir(dirname(join(boxRoot, path)), { recursive: true });
    await writeFile(join(boxRoot, path), text);
  }
  // Intake picks the small model and chat the box's own; an arm means both.
  await editJson(join(boxRoot, "_config", "box.json"), (config) => ({ ...config, agentEngine: arm.engine, agentModel: arm.model, smallModel: arm.smallModel ?? arm.model, ...(arm.routineMail === undefined ? {} : { routineMail: arm.routineMail }) }));
  await symlinkClaudeMemory(boxRoot);
  // A mail case can change the guide or the landmarks, which the intake agent reads compiled.
  // Forced, because `backdate` hides the change from the cache.
  if (benchCase.intakePath === "wakeup") await generateDocs(boxRoot, { force: true, commit: false });
  await git(boxRoot, ["add", "-A"]);
  // The bench's commit, not the agent's, so the box's own hooks have no say in it.
  await git(boxRoot, ["-c", "core.hooksPath=/dev/null", "commit", "-q", "-m", "Settings"]);
  await backdate(boxRoot, benchCase.at);
  return (await git(boxRoot, ["rev-parse", "HEAD"])).trim();
}

/** Triage moves files and commits nothing, so its moves are committed here, after the clock stops. */
async function runIntakeJob(boxRoot: string): Promise<SentTurn[]> {
  const sentAt = Date.now();
  await runTriage({ boxRoot });
  const settledMs = Date.now() - sentAt;
  await git(boxRoot, ["add", "-A"]);
  await git(boxRoot, ["commit", "-q", "--allow-empty", "-m", "Sort the staged mail"]);
  return [{ message: "", sentAt, settledMs, events: [] }];
}

/** Enough to drain twenty mails: a job holds five, because a mail is two inbox items. A box takes one per wakeup, or three in a job check. */
const MAIL_CYCLES = 6;

class NoDevKeyError extends Error {
  constructor() {
    super(`a Jev arm needs ${OPENROUTER_KEY_ENV} in beebox/.env`);
    this.name = "NoDevKeyError";
  }
}

/** An agent that never ran is an error of the run, and not an answer to score. */
class MailNotHandledError extends Error {
  constructor(jobsRemaining: number) {
    super(`the intake agent failed or left ${String(jobsRemaining)} jobs`);
    this.name = "MailNotHandledError";
  }
}

async function requireDevKey(): Promise<string> {
  const key = await openRouterDevKey();
  if (key === null) throw new NoDevKeyError();
  return key;
}

/** The steps of `bbx wakeup` that handle new mail; each commits its own work. */
async function runMailJob(boxRoot: string, { arm, jevCalls }: { arm: Arm; jevCalls: ModelCall[] }): Promise<SentTurn[]> {
  // The key stays in this process: the box's secret store, which the agent can read, holds none.
  const metered = arm.routineMail === "jev" ? createMeteredJev(await requireDevKey()) : null;
  const sentAt = Date.now();
  await fileRoutineMail(boxRoot, metered === null ? {} : { judge: jevJudge(boxRoot, metered.jev) });
  jevCalls.push(...(metered?.calls ?? []));
  await createIntakeJobsForUnjobbed(boxRoot);
  const { success, jobsRemaining } = await runReactor({ boxRoot, maxCycles: MAIL_CYCLES, skipLowPriority: true, onLog: (text) => process.stdout.write(text) });
  if (!success || jobsRemaining > 0) throw new MailNotHandledError(jobsRemaining);
  return [{ message: "", sentAt, settledMs: Date.now() - sentAt, events: [] }];
}

function startJob(boxRoot: string, { benchCase, arm, jevCalls }: { benchCase: BenchCase; arm: Arm; jevCalls: ModelCall[] }): Promise<SentTurn[]> {
  if (benchCase.jobType !== "intake") return runChatJob(boxRoot, { benchCase, arm });
  return benchCase.intakePath === "wakeup" ? runMailJob(boxRoot, { arm, jevCalls }) : runIntakeJob(boxRoot);
}

async function runJob(job: RunJob): Promise<RunMeasures> {
  const benchCase = job.recordedDir === null ? CASES.get(job.caseId) : await takeRecordedCase(job.recordedDir);
  const arm = ARMS.find((candidate) => candidate.id === job.armId);
  if (benchCase === undefined || arm === undefined) throw new UnknownJobError(job);
  const { boxRoot } = job;
  await assertBenchBox(boxRoot);
  const baseCommit = await prepareBox(boxRoot, { benchCase, arm });
  const chatDir = join(boxRoot, benchCase.send?.contextDir ?? "");
  try {
    const jevCalls: ModelCall[] = [];
    const sent = await startJob(boxRoot, { benchCase, arm, jevCalls });
    const callsAreTurns = arm.engine === "codex";
    const calls = [...jevCalls, ...(callsAreTurns ? await codexTurns(boxRoot) : await claudeCalls(chatDir))];
    await writeFile(join(job.evidenceDir, "calls.json"), JSON.stringify(calls.toSorted((a, b) => a.at - b.at), null, 1));
    await writeFile(join(job.evidenceDir, "events.json"), JSON.stringify(sent, null, 1));
    return await measureRun({ benchCase, outcome: { boxRoot, baseCommit }, sent, calls, callsAreTurns });
  } finally {
    if (arm.engine === "claude") {
      for (const file of await transcriptFiles(chatDir)) await copyFile(file, join(job.evidenceDir, `${basename(file)}.txt`));
      await removeTempCwdTranscripts(boxRoot);
    }
  }
}

const [jobFile = ""] = process.argv.slice(2);
const job = jobSchema.parse(JSON.parse(await readFile(jobFile, "utf8")));
await writeFile(job.resultFile, JSON.stringify(await runJob(job)));
// A warm engine process can hold the event loop open after its work is done.
process.exit(0);
