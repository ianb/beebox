/**
 * One run of a trick for a view's button: one at a time for each trick, with a
 * time limit and an output limit. Only standard output goes back, as one JSON
 * value, with the trick's secrets taken out: a member of the box who is not its
 * owner cannot otherwise see them.
 */

import { spawn } from "node:child_process";
import { prepareTrick, type RunTrickOptions } from "../../../cli/lib/trick-launch.js";
import { isRecord } from "../../../shared/is-record.js";

const TIMEOUT_MS = 30_000;
const MAX_OUTPUT_BYTES = 1024 * 1024;
const MAX_STDERR_CHARS = 4000;
const HIDDEN = "[hidden]";

export type ButtonRun =
  | { kind: "answered"; value: unknown }
  /** The trick's own words for the person. */
  | { kind: "refused"; error: string }
  /** `detail` is for the server log only. */
  | { kind: "broken"; detail: string };

function hideText(text: string, secrets: readonly string[]): string {
  return secrets.reduce((out, secret) => out.replaceAll(secret, HIDDEN), text);
}

/** The value with every secret taken out of its strings, keys and numbers. */
function hideIn(value: unknown, secrets: readonly string[]): unknown {
  if (Array.isArray(value)) return value.map((item) => hideIn(item, secrets));
  if (isRecord(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [hideText(key, secrets), hideIn(item, secrets)]));
  const text = String(value);
  const hidden = hideText(text, secrets);
  return hidden === text ? value : hidden;
}

interface Finished {
  code: number | null;
  stdout: string;
  stderr: string;
  /** Why the run was stopped, if it was. */
  stopped: string | null;
}

function runLimited(launch: { args: string[]; cwd: string; env: NodeJS.ProcessEnv }, timeoutMs: number): Promise<Finished> {
  return new Promise((resolve, reject) => {
    // Its own process group: the tsx wrapper starts the trick in a second process.
    const child = spawn(process.execPath, launch.args, { cwd: launch.cwd, env: launch.env, stdio: ["ignore", "pipe", "pipe"], detached: true });
    const chunks: Buffer[] = [];
    let size = 0;
    let stderr = "";
    const finish = (code: number | null, stopped: string | null): void => {
      clearTimeout(timer);
      resolve({ code, stdout: Buffer.concat(chunks).toString("utf8"), stderr, stopped });
    };
    const stop = (why: string): void => {
      if (child.pid !== undefined) {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch (_e) {
          // The process group already ended.
        }
      }
      finish(null, why);
    };
    const timer = setTimeout(() => { stop(`stopped after ${String(timeoutMs / 1000)} seconds`); }, timeoutMs);
    child.stdout.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_OUTPUT_BYTES) stop("printed more than 1 MB");
      else chunks.push(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => { stderr = (stderr + chunk.toString("utf8")).slice(-MAX_STDERR_CHARS * 2); });
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => { finish(code, null); });
  });
}

function parseOutput(stdout: string): { value: unknown } | null {
  try {
    const value: unknown = JSON.parse(stdout);
    return { value };
  } catch (_e) {
    return null;
  }
}

/** What a finished run tells the view. */
function readRun(finished: Finished, secrets: readonly string[]): ButtonRun {
  const stderr = hideText(finished.stderr, secrets).slice(-MAX_STDERR_CHARS).trim();
  const broken = (why: string): ButtonRun => ({ kind: "broken", detail: stderr === "" ? why : `${why}\n${stderr}` });
  if (finished.stopped !== null) return broken(finished.stopped);
  const output = parseOutput(finished.stdout);
  if (output === null) return broken(`exited ${String(finished.code)}, and its standard output is not one JSON value`);
  const value = hideIn(output.value, secrets);
  if (finished.code === 0) return { kind: "answered", value };
  if (isRecord(value) && typeof value.error === "string") return { kind: "refused", error: value.error };
  return broken(`exited ${String(finished.code)}`);
}

/** The last run of each trick, by entry point: the next one waits for it. */
const lastRun = new Map<string, Promise<unknown>>();

export async function runButtonTrick(opts: Omit<RunTrickOptions, "args"> & { input: unknown; timeoutMs?: number }): Promise<ButtonRun> {
  const run = async (): Promise<ButtonRun> => {
    const launch = await prepareTrick({ ...opts, args: [JSON.stringify(opts.input ?? null)] });
    return readRun(await runLimited(launch, opts.timeoutMs ?? TIMEOUT_MS), launch.secrets);
  };
  const before = lastRun.get(opts.entryPoint) ?? Promise.resolve();
  const mine = before.then(run, run);
  lastRun.set(opts.entryPoint, mine);
  try {
    return await mine;
  } finally {
    if (lastRun.get(opts.entryPoint) === mine) lastRun.delete(opts.entryPoint);
  }
}
