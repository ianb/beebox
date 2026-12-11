/**
 * Run this checkout's `bin/bbx` and `git` in a box copy. Every bbx child gets
 * `BBX_NOTIFY_FAKE=1`, so a notice is logged and never sent, and never
 * `BBX_NOTIFY_DRY_RUN`, so a notice is not merely printed.
 */

import { spawn } from "node:child_process";
import { openSync, closeSync } from "node:fs";
import * as path from "node:path";
import { PACKAGE_ROOT } from "../../../lib/package-root.js";

const BBX = path.join(PACKAGE_ROOT, "bin", "bbx");

export interface ChildResult {
  code: number | null;
  output: string;
}

interface RunOptions {
  cwd: string;
  /** Box time for the command (`BBX_TIME`). */
  boxTime?: string | undefined;
  /** Write output to this file in place of returning it. */
  logFile?: string;
  timeoutMs?: number;
}

function childEnv(boxTime: string | undefined): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, BBX_NOTIFY_FAKE: "1" };
  // A dry-run notify would hide the notices the steps count.
  delete env["BBX_NOTIFY_DRY_RUN"];
  if (boxTime === undefined) delete env["BBX_TIME"];
  else env["BBX_TIME"] = boxTime;
  return env;
}

export function runChild([command, ...args]: [string, ...string[]], options: RunOptions): Promise<ChildResult> {
  return new Promise((resolve, reject) => {
    const fd = options.logFile === undefined ? null : openSync(options.logFile, "a");
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: childEnv(options.boxTime),
      stdio: ["ignore", fd ?? "pipe", fd ?? "pipe"],
      timeout: options.timeoutMs,
      killSignal: "SIGTERM",
    });
    const chunks: Buffer[] = [];
    child.stdout?.on("data", (chunk: Buffer) => chunks.push(chunk));
    child.stderr?.on("data", (chunk: Buffer) => chunks.push(chunk));
    child.on("error", (e) => {
      if (fd !== null) closeSync(fd);
      reject(e);
    });
    child.on("close", (code) => {
      if (fd !== null) closeSync(fd);
      resolve({ code, output: Buffer.concat(chunks).toString("utf-8") });
    });
  });
}

export function bbx(args: string[], options: RunOptions): Promise<ChildResult> {
  return runChild([BBX, ...args], options);
}

export function git(args: string[], options: RunOptions): Promise<ChildResult> {
  return runChild(["git", ...args], options);
}

class GitFailedError extends Error {
  readonly output: string;
  constructor(args: string[], result: ChildResult) {
    super(`git ${args.join(" ")} exited ${String(result.code)}: ${result.output.trim().slice(-400)}`);
    this.name = "GitFailedError";
    this.output = result.output;
  }
}

/** Run git and throw when it fails. */
export async function gitOk(args: string[], options: RunOptions): Promise<string> {
  const result = await git(args, options);
  if (result.code !== 0) throw new GitFailedError(args, result);
  return result.output;
}
