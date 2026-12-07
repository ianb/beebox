/**
 * Finding a schedule run by its id alone. Run ids are `YYYYMMDD-HHMMSS`
 * timestamps, shared in shape by every schedule, so an id seen in an alert or
 * a log names no schedule; these find it.
 */

import * as fs from "node:fs/promises";
import { errnoCode } from "../../beebox/src/shared/error-guards.js";
import { latestRunId, logPath } from "./schedules-store.js";
import { readRunLog } from "./schedules-runner.js";

/** A run id: the stamp every schedule's runs share. */
export const RUN_ID_RE = /^\d{8}-\d{6}$/u;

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
    try {
      await fs.access(logPath(root, { name, runId }));
      found.push(name);
    } catch (e) {
      if (errnoCode(e) !== "ENOENT") throw e;
    }
  }
  return found;
}

/** `logs <run id>`: the one schedule that ran it, or the line explaining why not. */
export async function scheduleForRunId(root: string, runId: string): Promise<{ name: string } | { error: string }> {
  const owners = await schedulesWithRun(root, runId);
  const [only] = owners;
  if (owners.length === 1 && only !== undefined) return { name: only };
  return {
    error: owners.length === 0
      ? `no schedule has a run ${runId}`
      : `run ${runId} exists in several schedules (${owners.join(", ")}); pass the name: logs <name> --run ${runId}`,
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
  process.stderr.write(`${name} run ${runId}\n`);
  const log = await readRunLog(storeRoot, { name, runId });
  if (log === null) {
    process.stderr.write(`schedules logs: no log for ${name} run ${runId}\n`);
    return 1;
  }
  process.stdout.write(log.endsWith("\n") ? log : `${log}\n`);
  return 0;
}
