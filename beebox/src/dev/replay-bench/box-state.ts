/** Reading a run's box: what changed since the job began, and what it holds now. */

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { BOX_DIRS } from "../../lib/paths/core.js";
import type { Outcome } from "./types.js";

const execFileAsync = promisify(execFile);
const MAX_OUTPUT_BYTES = 32 * 1024 * 1024;

/** Paths the engine writes for itself during any run; never the agent's work. */
export const ENGINE_OWNED = [`${BOX_DIRS.usage}/`, `${BOX_DIRS.procedureRuns}/`];

export async function git(boxRoot: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, { cwd: boxRoot, maxBuffer: MAX_OUTPUT_BYTES });
  return stdout;
}

function agentPaths(output: string): string[] {
  return output.split("\0").filter((path) => path !== "" && !ENGINE_OWNED.some((prefix) => path.startsWith(prefix)));
}

/** Paths that differ between the commit before the job and the last commit; a move lists both paths. */
async function committedChanges({ boxRoot, baseCommit }: Outcome): Promise<string[]> {
  return agentPaths(await git(boxRoot, ["diff", "--name-only", "--no-renames", "-z", baseCommit, "HEAD"]));
}

/** Paths changed or added in the working tree and not committed. */
export async function uncommittedChanges({ boxRoot }: Pick<Outcome, "boxRoot">): Promise<string[]> {
  const changed = await git(boxRoot, ["diff", "--name-only", "--no-renames", "-z", "HEAD"]);
  const added = await git(boxRoot, ["ls-files", "--others", "--exclude-standard", "-z"]);
  return agentPaths(changed + added);
}

/** Every path that differs from before the job, committed or not. */
export async function allChanges(outcome: Outcome): Promise<string[]> {
  return [...new Set([...(await committedChanges(outcome)), ...(await uncommittedChanges(outcome))])].toSorted();
}

/** The files under `dir` as the person finds them now, committed or not. */
export async function filesNow({ boxRoot }: Pick<Outcome, "boxRoot">, dir: string): Promise<string[]> {
  const paths = agentPaths(await git(boxRoot, ["ls-files", "--cached", "--others", "--exclude-standard", "-z", "--", dir]));
  return [...new Set(paths)].filter((path) => existsSync(join(boxRoot, path)));
}

/** A file's text now, committed or not, or null when there is none. */
export async function textNow(boxRoot: string, path: string): Promise<string | null> {
  const file = join(boxRoot, path);
  return existsSync(file) ? readFile(file, "utf8") : null;
}

/** A file's text at a commit, or null when that commit does not hold it. */
export async function textAt(boxRoot: string, { commit, path }: { commit: string; path: string }): Promise<string | null> {
  const held = await git(boxRoot, ["ls-tree", "--name-only", commit, "--", path]);
  return held === "" ? null : git(boxRoot, ["show", `${commit}:${path}`]);
}
