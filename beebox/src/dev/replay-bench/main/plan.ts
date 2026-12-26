/** Which runs a command line asks for, or why it cannot be run. */

import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { PACKAGE_ROOT } from "../../../lib/package-root.js";
import { ARMS } from "../arms.js";
import { CASES } from "../cases.js";
import { loadRecordedCases } from "../recorded/cases.js";
import { isUnattended, JOB_TYPES, type Arm, type BenchCase } from "../types.js";

const REPORTS = join(PACKAGE_ROOT, "src", "dev", "reports", "replay-bench");
/** Fetched boxes, the cases made from them, and their runs. Private, and outside the repository. */
export const RECORDED_DATA = join(homedir(), "src", "replay-data");

export interface PlannedRun {
  benchCase: BenchCase;
  arm: Arm;
}

export interface RunPlan {
  runs: PlannedRun[];
  /** Case and arm pairs left out, each with its reason. */
  skipped: string[];
  parallel: number;
  recorded: boolean;
  out: string;
  keep: boolean;
  /** Minutes a timed invocation may wait, in all, for a quiet machine. */
  waitMinutes: number;
}

/** A command line the bench cannot run. */
export class BenchUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BenchUsageError";
  }
}

class UnknownNameError extends BenchUsageError {
  constructor(what: string, { given, all }: { given: string[]; all: readonly string[] }) {
    super(`no ${what} named ${given.join(", ")}; there are: ${all.join(", ")}`);
    this.name = "UnknownNameError";
  }
}

export class UnknownCommandError extends BenchUsageError {
  constructor(command: string | undefined) {
    super(`no command named ${command ?? "(none)"}; there are: list, run, report, judge`);
    this.name = "UnknownCommandError";
  }
}

class NotACountError extends BenchUsageError {
  constructor(flag: string) {
    super(`${flag} takes a whole number of at least 1`);
    this.name = "NotACountError";
  }
}

class NothingToRunError extends BenchUsageError {
  constructor() {
    super("nothing to run: name at least one arm with --arm, and a case that fits both --case and --job");
    this.name = "NothingToRunError";
  }
}

class SandboxPlatformError extends BenchUsageError {
  constructor() {
    super("recorded cases run only inside the macOS sandbox, and this is not macOS");
    this.name = "SandboxPlatformError";
  }
}

class RecordedOutputError extends BenchUsageError {
  constructor(dir: string) {
    super(`runs of recorded cases hold private text, so --out must be under ${dir}`);
    this.name = "RecordedOutputError";
  }
}

function names(value: string | undefined): string[] {
  return (value ?? "").split(",").map((name) => name.trim()).filter((name) => name !== "");
}

function known(given: string[], { what, all }: { what: string; all: readonly string[] }): void {
  const unknown = given.filter((name) => !all.includes(name));
  if (unknown.length > 0) throw new UnknownNameError(what, { given: unknown, all });
}

function count(value: string | undefined, flag: string): number {
  const parsed = value === undefined ? 1 : Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) throw new NotACountError(flag);
  return parsed;
}

/**
 * Where the records go. Recorded cases hold a person's words, so their runs stay
 * in the private data directory and never under the repository.
 */
function outputDir(given: string | undefined, { recorded, stamp }: { recorded: boolean; stamp: string }): string {
  if (!recorded) return resolve(given ?? join(REPORTS, stamp));
  const runs = join(RECORDED_DATA, "runs");
  const out = resolve(given ?? join(runs, stamp));
  if (!out.startsWith(`${runs}/`)) throw new RecordedOutputError(runs);
  return out;
}

export async function planRuns(args: string[], stamp: string): Promise<RunPlan> {
  const { values } = parseArgs({
    args,
    options: {
      case: { type: "string" }, job: { type: "string" }, arm: { type: "string" },
      repeats: { type: "string" }, parallel: { type: "string" }, out: { type: "string" }, keep: { type: "boolean" }, wait: { type: "string" }, recorded: { type: "boolean" },
    },
  });
  const [caseIds, jobs, armIds] = [names(values.case), names(values.job), names(values.arm)];
  const recorded = values.recorded === true;
  if (recorded && process.platform !== "darwin") throw new SandboxPlatformError();
  const all: readonly BenchCase[] = recorded ? await loadRecordedCases(join(RECORDED_DATA, "cases")) : CASES.list;
  known(caseIds, { what: "case", all: all.map((benchCase) => benchCase.id) });
  known(jobs, { what: "job type", all: JOB_TYPES });
  known(armIds, { what: "arm", all: ARMS.map((arm) => arm.id) });
  const cases = all.filter((benchCase) => (caseIds.length === 0 || caseIds.includes(benchCase.id)) && (jobs.length === 0 || jobs.includes(benchCase.jobType)));
  if (armIds.length === 0 || cases.length === 0) throw new NothingToRunError();

  // Arms sit side by side within a case, so a busy spell on the machine touches all of them.
  const once: PlannedRun[] = [];
  const skipped: string[] = [];
  for (const benchCase of cases) {
    for (const armId of armIds) {
      const arm = ARMS.find((candidate) => candidate.id === armId);
      if (arm === undefined) continue;
      if (isUnattended(benchCase.jobType) && (arm.editPrompt !== undefined || arm.effort !== undefined)) skipped.push(`${benchCase.id} on ${arm.id}: ${benchCase.jobType} has no chat to change`);
      else if (benchCase.intakePath !== "wakeup" && arm.routineMail !== undefined) skipped.push(`${benchCase.id} on ${arm.id}: no mail waits, so it is the same as ${arm.id.split("+")[0] ?? arm.id}`);
      else once.push({ benchCase, arm });
    }
  }
  const repeats = count(values.repeats, "--repeats");
  return {
    runs: Array.from({ length: repeats }, () => once).flat(),
    skipped,
    parallel: count(values.parallel, "--parallel"),
    recorded,
    out: outputDir(values.out, { recorded, stamp }),
    keep: values.keep === true,
    waitMinutes: count(values.wait ?? "5", "--wait"),
  };
}
