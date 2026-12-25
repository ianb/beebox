/**
 * The base box: a new box from this engine, with the synthetic household laid
 * over it and committed. Built once per invocation and copied for each run.
 */

import { execFile } from "node:child_process";
import { cp, rm } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { PACKAGE_ROOT } from "../../../lib/package-root.js";
import { removeTempCwdTranscripts } from "../../../core/chat/session/transcript-paths.js";
import { git } from "../box-state.js";
import { claimBoxPath } from "../work-dir.js";

const execFileAsync = promisify(execFile);
const BBX = join(PACKAGE_ROOT, "bin", "bbx");
const CONTENT = join(PACKAGE_ROOT, "test", "fixtures", "replay-bench", "box");
/** A new box's first chat asks this question. This household has used its box for a while. */
const FIRST_QUESTION = "_bookkeeping/questions/what-to-keep-track-of.question.card";

/** Build the command's bundle, if it is older than the source. There is no base box to return. */
export async function buildEngine(env: Record<string, string>): Promise<null> {
  await execFileAsync(BBX, ["--version"], { env });
  return null;
}

export async function buildBaseBox(workDir: string, env: Record<string, string>): Promise<string> {
  const boxRoot = await claimBoxPath(workDir, "base");
  await execFileAsync(BBX, ["engine", "init", boxRoot], { cwd: workDir, env });
  await cp(CONTENT, boxRoot, { recursive: true });
  await rm(join(boxRoot, FIRST_QUESTION));
  await git(boxRoot, ["config", "user.name", "Priya Marlowe"]);
  await git(boxRoot, ["config", "user.email", "priya@example.com"]);
  // A second init compiles the new briefing and indexes the new cards.
  await execFileAsync(BBX, ["engine", "init", boxRoot], { cwd: workDir, env });
  await execFileAsync(BBX, ["validate"], { cwd: boxRoot, env });
  await git(boxRoot, ["add", "-A"]);
  await execFileAsync("git", ["commit", "-q", "-m", "Set up the household box"], { cwd: boxRoot, env });
  // Init links the engine's memory folder for this path; only the copies need one.
  await removeTempCwdTranscripts(boxRoot);
  return boxRoot;
}
