/** Starts the process of one run, and for a recorded case the sandbox around it. */

import { spawn } from "node:child_process";
import { copyFile, mkdir, open, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { PACKAGE_ROOT } from "../../../lib/package-root.js";
import type { RunJob } from "../one-run/main/core.js";
import { RECORDED_DATA } from "./plan.js";
import { checkoutRecordedBox } from "../recorded/checkout.js";
import { caseFileSchema } from "../recorded/case-file.js";
import { openSandbox } from "../recorded/sandbox/core.js";
import type { BenchCase } from "../types.js";

const ONE_RUN = join(PACKAGE_ROOT, "src", "dev", "replay-bench", "one-run", "main", "core.ts");
const RUN_LIMIT_MS = 8 * 60_000;

interface Launch {
  /** Words that go in front, such as the sandbox's. */
  command: string[];
  env: Record<string, string>;
  logFile: string;
}

class RunProcessError extends Error {
  readonly logFile: string;
  constructor(logFile: string, { ending, lastLines }: { ending: string; lastLines: string }) {
    super(`the run process ${ending}: ${lastLines}`);
    this.name = "RunProcessError";
    this.logFile = logFile;
  }
}

/** Run a program to its end, with its output added to the log file. */
async function runToEnd(program: string[], { command, env, logFile }: Launch): Promise<void> {
  const [first = "", ...rest] = [...command, ...program];
  const log = await open(logFile, "a");
  try {
    const ending = await new Promise<string>((done, fail) => {
      const child = spawn(first, rest, { cwd: PACKAGE_ROOT, env, stdio: ["ignore", log.fd, log.fd], timeout: RUN_LIMIT_MS });
      child.on("error", fail);
      child.on("close", (code, signal) => { done(code === 0 ? "" : `ended with ${signal ?? `code ${String(code)}`}`); });
    });
    if (ending !== "") throw new RunProcessError(logFile, { ending, lastLines: (await readFile(logFile, "utf8")).trim().slice(-600) });
  } finally {
    await log.close();
  }
}

export async function startOneRun(job: RunJob, launch: Launch): Promise<void> {
  const jobFile = join(dirname(job.boxRoot), "job.json");
  await writeFile(jobFile, JSON.stringify(job));
  await runToEnd([process.execPath, "--import", "tsx", ONE_RUN, jobFile], launch);
}

/**
 * A recorded case: the box is checked out here, since the sandbox hides the
 * fetched data, and everything after that happens inside.
 */
export async function runRecorded(benchCase: BenchCase, { job, login, env, clockDir, logFile }: {
  job: RunJob;
  login: Parameters<typeof openSandbox>[0]["login"];
  env: Record<string, string>;
  clockDir: string;
  logFile: string;
}): Promise<void> {
  const { boxRoot, evidenceDir } = job;
  const runDir = dirname(boxRoot);
  const caseFile = join(RECORDED_DATA, "cases", `${benchCase.id}.json`);
  const recordedDir = join(runDir, "case");
  await mkdir(recordedDir);
  await copyFile(caseFile, join(recordedDir, "case.json"));
  await checkoutRecordedBox(caseFileSchema.parse(JSON.parse(await readFile(caseFile, "utf8"))), { boxRoot, dataDir: RECORDED_DATA });
  const sandbox = await openSandbox({ runDir, login });
  try {
    const launch = { command: sandbox.command, env: { ...env, ...sandbox.env, PATH: `${clockDir}:${sandbox.env["PATH"] ?? ""}` }, logFile };
    await runToEnd([join(PACKAGE_ROOT, "bin", "bbx"), "engine", "init", boxRoot], launch);
    await startOneRun({ ...job, recordedDir }, launch);
  } finally {
    await sandbox.close();
    await writeFile(join(evidenceDir, "refused-hosts.json"), JSON.stringify(sandbox.refusedHosts));
  }
}
