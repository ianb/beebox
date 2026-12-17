/**
 * Finding a schedule run by its id alone. Run ids are `run-YYYYMMDD-HHMMSS`,
 * shared in shape by every schedule, so an id seen in an alert or a log names
 * no schedule; these find it. Older runs are stored under the bare stamp, so
 * an id is looked up in both forms.
 */

import * as fs from "node:fs/promises";
import { errnoCode } from "../../beebox/src/shared/error-guards.js";
import { latestRunId, logPath } from "./schedules-store.js";
import { readRunLog } from "./schedules-runner.js";

const RUN_ID_RE = /^(?:run-)?(?<stamp>\d{8}-\d{6})$/u;

/** The id as this schedule stored it, prefixed or bare; `null` when it has no such run. */
async function storedRunId(root: string, run: { name: string; runId: string }): Promise<string | null> {
  const stamp = RUN_ID_RE.exec(run.runId)?.groups?.["stamp"];
  const forms = stamp === undefined ? [run.runId] : [`run-${stamp}`, stamp];
  for (const runId of forms) {
    try {
      await fs.access(logPath(root, { name: run.name, runId }));
      return runId;
    } catch (e) {
      if (errnoCode(e) !== "ENOENT") throw e;
    }
  }
  return null;
}

/** The schedules holding a run with this id, sorted. */
export async function schedulesWithRun(root: string, runId: string): Promise<string[]> {
  let names: string[];
  try {
    const entries = await fs.readdir(root, { withFileTypes: true });
    names = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name).toSorted();
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return [];
    throw e;
  }
  const found: string[] = [];
  for (const name of names) {
    if (await storedRunId(root, { name, runId }) !== null) found.push(name);
  }
  return found;
}

/** `logs <run id>`: the one schedule that ran it, or the line explaining why not. */
async function scheduleForRunId(root: string, runId: string): Promise<{ name: string } | { error: string }> {
  const owners = await schedulesWithRun(root, runId);
  const [only] = owners;
  if (owners.length === 1 && only !== undefined) return { name: only };
  return {
    error: owners.length === 0
      ? `no schedule has ${runId}`
      : `${runId} exists in several schedules (${owners.join(", ")}); pass the name: logs <name> --run ${runId}`,
  };
}

/** `schedules logs <name> [--run <id>]` or `schedules logs <run id>`. */
export async function logsCommand(storeRoot: string, { first, runFlag }: { first: string | undefined; runFlag: string | undefined }): Promise<number> {
  if (first === undefined || first.startsWith("--")) {
    process.stderr.write("schedules logs: needs a schedule name or a run id\n");
    return 2;
  }
  let name = first;
  let runId: string | null | undefined = runFlag;
  if (RUN_ID_RE.test(first)) {
    const owner = await scheduleForRunId(storeRoot, first);
    if ("error" in owner) {
      process.stderr.write(`schedules logs: ${owner.error}\n`);
      return 1;
    }
    ({ name } = owner);
    runId = first;
  }
  runId ??= await latestRunId(storeRoot, name);
  if (runId === null || runId === "") {
    process.stdout.write(`${name} has no recorded runs.\n`);
    return 0;
  }
  runId = await storedRunId(storeRoot, { name, runId }) ?? runId;
  process.stderr.write(`${name} ${runId}\n`);
  const log = await readRunLog(storeRoot, { name, runId });
  if (log === null) {
    process.stderr.write(`schedules logs: no log for ${name} ${runId}\n`);
    return 1;
  }
  process.stdout.write(log.endsWith("\n") ? log : `${log}\n`);
  return 0;
}
