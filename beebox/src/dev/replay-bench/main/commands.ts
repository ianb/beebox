/**
 * The replay bench: one job on many arms, with its speed, cost and result.
 * plan:fast-cheap-box, Track 2.
 *
 *   pnpm replay-bench list
 *   pnpm replay-bench run --arm id,.. [--case id,..] [--job type,..] [--repeats n] [--parallel n] [--wait minutes] [--out dir] [--keep] [--recorded]
 *   pnpm replay-bench report --runs <file or dir> [--runs ..] [--baseline <arm>] [--page <dir>]
 *   pnpm replay-bench judge --calibrate tune|report | --runs <dir or runs.jsonl> [--runs ..] [--reference opus] [--candidate id,..] [--judge opus,sol] [--parallel n]
 *
 * `--recorded` runs the private cases in `~/src/replay-data/cases/`, each in the
 * macOS sandbox, and keeps their records there too.
 *
 * `run` makes real model calls on this machine's own logins. `--parallel` over 1
 * marks its runs as not timed. With 1, each run first waits for a quiet machine,
 * up to `--wait` minutes in all (5), and is marked not timed if the wait runs out.
 */

import { ARMS } from "../arms.js";
import { CASES } from "../cases.js";
import { runJudgeCommand } from "./judge.js";
import { runReportCommand } from "./report.js";
import { BenchUsageError, UnknownCommandError } from "./plan.js";
import { runRunCommand } from "./run.js";

function list(): void {
  for (const { id, jobType, title } of CASES.list) console.log(`${id.padEnd(24)} ${jobType.padEnd(12)} ${title}`);
  console.log(`\narms: ${ARMS.map((arm) => arm.id).join(", ")}`);
}

const [command, ...args] = process.argv.slice(2);
try {
  if (command === "list") list();
  else if (command === "run") await runRunCommand(args);
  else if (command === "report") await runReportCommand(args);
  else if (command === "judge") await runJudgeCommand(args);
  else throw new UnknownCommandError(command);
} catch (error) {
  if (!(error instanceof BenchUsageError)) throw error;
  console.error(`replay-bench: ${error.message}`);
  process.exitCode = 2;
}
