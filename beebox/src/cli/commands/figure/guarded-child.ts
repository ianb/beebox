/**
 * The guarded child of `bbx figure run` and `bbx figure stills`: one
 * `bbx figure <verb> <job file>` process under a timeout, a V8 heap cap and
 * a memory watchdog over the box's cgroup. The parent refuses to start it
 * near the box's memory limit, kills it when the box comes close, and
 * forwards a termination signal to it.
 *
 * Plan: plan:canvas-loop-memory, Tracks 1 and 3; plan:canvas-loop-tiles, Track 3.
 */
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import * as path from "node:path";
import { PACKAGE_ROOT } from "../../../lib/package-root.js";
import { headroom, readBoxMemory, type BoxMemory, type BoxMemoryOptions } from "./box-memory.js";

/** V8 old-space cap for the child, in MB (plan:canvas-loop-memory, Track 3). */
export const FIGURE_HEAP_MB = 384;
/** Refuse to start with less than this much room below the box's `memory.high`. */
const ADMIT_HEADROOM = 512 * 1024 * 1024;
/** Kill the child when the box comes this close to `memory.high`. */
const KILL_HEADROOM = 128 * 1024 * 1024;
/** Refuse to start, or kill the child, when the box's tasks all waited on memory this much of the last 10 s (percent). */
const STALL_LIMIT = 10;
const POLL_MS = 100;
const GB = 1024 ** 3;
export const gb = (bytes: number): string => (bytes / GB).toFixed(2);
const boxState = (m: BoxMemory): string => `${m.limitName.endsWith(".slice") ? "all boxes together" : "box"} using ${gb(m.used)} of ${gb(m.high)} GB, not counting cache${m.stall >= STALL_LIMIT ? `; waiting on memory ${m.stall.toFixed(0)}% of the time` : ""}`;

/** Env var carrying the token the child checks against its job file. */
export const JOB_TOKEN_ENV = "BBX_FIGURE_JOB_TOKEN";

/** The refusal to start a child when the box has little room below its memory limit; null when it may start. */
export function admissionRefusal(options?: BoxMemoryOptions, read?: ReturnType<typeof readBoxMemory>): string | null {
  const memory = read ?? readBoxMemory(options);
  if (memory === "unguarded") return null;
  if ("unreadable" in memory) return `not started: could not read the box's memory use: ${memory.unreadable}`;
  if (headroom(memory) >= ADMIT_HEADROOM && memory.stall < STALL_LIMIT) return null;
  return `not started: the box was near its memory limit (${boxState(memory)}). Close other chats, or try again later.`;
}

/** VmHWM (bytes) of a process, or undefined where /proc has none (macOS). */
function peakBytes(pid: number): number | undefined {
  try {
    const m = /^VmHWM:\s+(\d+) kB$/mu.exec(readFileSync(`/proc/${String(pid)}/status`, "utf8"));
    return m?.[1] === undefined ? undefined : Number(m[1]) * 1024;
  } catch (_e) {
    return undefined;
  }
}

export type StopReason = "timeout" | "memory" | "unreadable" | NodeJS.Signals;

/** Signals the parent forwards to its child: the child alone would otherwise outlive a stopped supervisor, with no deadline or memory watch. */
const FORWARDED_SIGNALS = ["SIGTERM", "SIGINT", "SIGHUP"] as const;

/** V8's fatal heap diagnostic, as printed before it aborts the process. */
const V8_HEAP_FATAL = /FATAL ERROR:[^\n]*(?:heap out of memory|Reached heap limit)/u;

/** How a guarded child ended. */
export interface GuardedExit {
  code: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  /** Why the parent stopped it, if it did. */
  reason: StopReason | undefined;
  /** The last Linux `VmHWM` sample of the child, in bytes. */
  sampled: number | undefined;
  /** No cgroup limit applied at the start or at any poll. */
  guardOff: boolean;
  /** The box's memory when the watchdog stopped the child. */
  boxAtStop: BoxMemory | undefined;
  /** Why the box's memory could not be read, when that stopped the child. */
  unreadable: string | undefined;
}

/**
 * Spawn `bbx figure <verb> <jobFile>` in `boxRoot` with `token` in its
 * environment, or return the refusal when the box is near its memory limit
 * (checked last, just before the spawn) or `cancelled` says the parent was
 * asked to stop.
 */
export async function spawnGuarded(a: { boxRoot: string; verb: string; jobFile: string; token: string; timeoutMs: number; memory?: BoxMemoryOptions; cancelled?: () => boolean }): Promise<GuardedExit | { refused: string }> {
  const startMemory = readBoxMemory(a.memory);
  const refusal = admissionRefusal(a.memory, startMemory);
  if (refusal !== null) return { refused: refusal };
  if (a.cancelled?.() === true) return { refused: `not started: figure ${a.verb.replace(/-one$/u, "")} was asked to stop` };
  let guardOff = startMemory === "unguarded";
  let unreadable: string | undefined;
  let reason: StopReason | undefined;
  let sampled: number | undefined;
  let boxAtStop: BoxMemory | undefined;
  const child = await new Promise<{ code: number | null; signal: NodeJS.Signals | null; stdout: string; stderr: string }>((resolve) => {
    // The child inherits the parent environment untouched except for the job token and the heap cap; these are
    // process-handshake variables, not configuration, so they do not go through lib/env.ts.
    const nodeOptions = [process.env["NODE_OPTIONS"], `--max-old-space-size=${String(FIGURE_HEAP_MB)}`].filter((o) => o !== undefined && o !== "").join(" ");
    const proc = spawn(path.join(PACKAGE_ROOT, "bin", "bbx"), ["figure", a.verb, a.jobFile], {
      cwd: a.boxRoot,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, [JOB_TOKEN_ENV]: a.token, NODE_OPTIONS: nodeOptions },
    });
    const stop = (why: StopReason): void => {
      if (reason !== undefined) return;
      reason = why;
      proc.kill("SIGKILL");
    };
    const deadline = setTimeout(() => stop("timeout"), a.timeoutMs);
    const poll = setInterval(() => {
      if (proc.pid !== undefined) sampled = peakBytes(proc.pid) ?? sampled;
      const memory = readBoxMemory(a.memory);
      if (memory === "unguarded") {
        guardOff = true;
        return;
      }
      if ("unreadable" in memory) {
        unreadable = memory.unreadable;
        stop("unreadable");
        return;
      }
      if (headroom(memory) < KILL_HEADROOM || memory.stall >= STALL_LIMIT) {
        boxAtStop = memory;
        stop("memory");
      }
    }, POLL_MS);
    const forwarders = FORWARDED_SIGNALS.map((signal) => {
      const forward = (): void => {
        stop(signal);
        proc.kill(signal);
      };
      process.on(signal, forward);
      return { signal, forward };
    });
    const done = (): void => {
      clearTimeout(deadline);
      clearInterval(poll);
      for (const { signal, forward } of forwarders) process.off(signal, forward);
    };
    let stdout = "";
    let stderr = "";
    // Decoded as a stream: a character split across two chunks stays whole.
    proc.stdout.setEncoding("utf8");
    proc.stderr.setEncoding("utf8");
    proc.stdout.on("data", (chunk: string) => (stdout += chunk));
    proc.stderr.on("data", (chunk: string) => (stderr += chunk));
    proc.on("error", (e) => {
      done();
      resolve({ code: 1, signal: null, stdout, stderr: `${stderr}${e.message}` });
    });
    proc.on("close", (code, signal) => {
      done();
      resolve({ code, signal, stdout, stderr });
    });
  });
  return { ...child, reason, sampled, guardOff, boxAtStop, unreadable };
}

/**
 * The error for a child the parent stopped, or one V8 aborted for its heap;
 * undefined for a child that ended on its own. `verb` names the command
 * ("figure run"), `timeout` explains a timeout.
 */
export function stopError(exit: GuardedExit, words: { verb: string; timeout: string }): string | undefined {
  const { reason, sampled, boxAtStop } = exit;
  if (reason === "unreadable") return `stopped: could not read the box's memory use: ${exit.unreadable ?? "unknown"}`;
  if (reason === "SIGTERM" || reason === "SIGINT" || reason === "SIGHUP") return `stopped: ${words.verb} received ${reason}`;
  if (reason === "memory") {
    const peakText = sampled === undefined ? "" : `render peaked at ${gb(sampled)} GB; `;
    const boxText = boxAtStop === undefined ? "" : boxState(boxAtStop);
    return `stopped: the box was near its memory limit (${peakText}${boxText}). Close other chats, or try again later.`;
  }
  if (reason === "timeout") return words.timeout;
  if (reason !== undefined) return `stopped: ${reason}`;
  if ((exit.code !== 0 || exit.signal !== null) && V8_HEAP_FATAL.test(exit.stderr)) return `stopped: the figure needs more than ${String(FIGURE_HEAP_MB)} MB of JavaScript memory`;
  return undefined;
}
