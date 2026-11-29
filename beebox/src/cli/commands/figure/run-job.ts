/**
 * Run one prepared figure job in a child process (`bbx figure run-one`) under
 * a timeout, a V8 heap cap and a memory watchdog over the box's cgroup.
 *
 * Plan: plan:canvas-loop-memory, Tracks 1 and 3.
 */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promises as fs, readFileSync } from "node:fs";
import * as path from "node:path";
import { PACKAGE_ROOT } from "../../../lib/package-root.js";
import { isRecord } from "../../../shared/is-record.js";
import { headroom, readBoxMemory, type BoxMemory, type BoxMemoryOptions } from "./box-memory.js";
import type { FigureJob, FigureRunResult } from "./run.js";

/** V8 old-space cap for the child, in MB (plan:canvas-loop-memory, Track 3). */
export const FIGURE_HEAP_MB = 384;
/** Refuse to start with less than this much room below the box's `memory.high`. */
const ADMIT_HEADROOM = 512 * 1024 * 1024;
/** Kill the child when the box comes this close to `memory.high`. */
const KILL_HEADROOM = 128 * 1024 * 1024;
const POLL_MS = 100;
const GB = 1024 ** 3;
const gb = (bytes: number): string => (bytes / GB).toFixed(2);

/** Env var carrying the token `run-one` checks against its job file. */
export const JOB_TOKEN_ENV = "BBX_FIGURE_JOB_TOKEN";

/** `figure run` refuses to start when the box has little room below its memory limit; null when it may start. */
export function admissionRefusal(options?: BoxMemoryOptions): string | null {
  const memory = readBoxMemory(options);
  if (memory === "unguarded" || headroom(memory) >= ADMIT_HEADROOM) return null;
  return `not started: the box was near its memory limit (box at ${gb(memory.current)} of ${gb(memory.high)} GB). Close other chats, or try again later.`;
}

/** The job file as written for the child: the job plus its parent's token. */
export type FigureJobFile = FigureJob & { token: string };

/** VmHWM (bytes) of a process, or undefined where /proc has none (macOS). */
function peakBytes(pid: number): number | undefined {
  try {
    const m = /^VmHWM:\s+(\d+) kB$/mu.exec(readFileSync(`/proc/${String(pid)}/status`, "utf8"));
    return m?.[1] === undefined ? undefined : Number(m[1]) * 1024;
  } catch (_e) {
    return undefined;
  }
}

/** Lines the transcript logged at warn level (`**[frame N]** warn:`), for the summary. */
async function transcriptWarnings(transcript: string): Promise<string[]> {
  const text = await fs.readFile(transcript, "utf8").catch(() => "");
  const warning = /^\*\*\[frame (\d+)\]\*\* warn: /u;
  return text.split("\n").flatMap((line) => {
    const m = warning.exec(line);
    return m === null ? [] : [`frame ${m[1] ?? "?"}: ${line.slice(m[0].length)}`];
  });
}

type StopReason = "timeout" | "memory";

/** Run one prepared job in a child `bbx figure run-one`, killed after `timeoutMs` or when the box nears its memory limit. */
export async function runFigureJob(args: { boxRoot: string; cardRel: string; job: FigureJob; timeoutMs: number; memory?: BoxMemoryOptions }): Promise<FigureRunResult> {
  const { cardRel, job } = args;
  const jobDir = path.dirname(job.compiled);
  try {
    const refusal = admissionRefusal(args.memory);
    if (refusal !== null) return { card: cardRel, ok: false, errors: [refusal], warnings: [] };
    const result = await spawnJob(args);
    return readBoxMemory(args.memory) === "unguarded" ? { ...result, notes: ["memory guard off: no cgroup limit"] } : result;
  } finally {
    await fs.rm(jobDir, { recursive: true, force: true });
  }
}

async function spawnJob(args: { boxRoot: string; cardRel: string; job: FigureJob; timeoutMs: number; memory?: BoxMemoryOptions }): Promise<FigureRunResult> {
  const { boxRoot, cardRel, job, timeoutMs } = args;
  const jobFile = path.join(path.dirname(job.compiled), "job.json");
  const token = randomUUID();
  const file: FigureJobFile = { ...job, token };
  await fs.writeFile(jobFile, JSON.stringify(file));
  const startMemory = readBoxMemory(args.memory);
  const startEvents = startMemory === "unguarded" ? 0 : startMemory.highEvents;
  // The last check before the spawn: preparation can take a while.
  const refusal = admissionRefusal(args.memory);
  if (refusal !== null) return { card: cardRel, ok: false, errors: [refusal], warnings: [] };
  let reason: StopReason | undefined;
  let peak: number | undefined;
  let boxAtStop: BoxMemory | undefined;
  const child = await new Promise<{ code: number | null; signal: NodeJS.Signals | null; stdout: string; stderr: string }>((resolve) => {
    const nodeOptions = [process.env["NODE_OPTIONS"], `--max-old-space-size=${String(FIGURE_HEAP_MB)}`].filter((o) => o !== undefined && o !== "").join(" ");
    const proc = spawn(path.join(PACKAGE_ROOT, "bin", "bbx"), ["figure", "run-one", jobFile], {
      cwd: boxRoot,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, [JOB_TOKEN_ENV]: token, NODE_OPTIONS: nodeOptions },
    });
    const stop = (why: StopReason): void => {
      if (reason !== undefined) return;
      reason = why;
      proc.kill("SIGKILL");
    };
    const deadline = setTimeout(() => stop("timeout"), timeoutMs);
    const poll = setInterval(() => {
      if (proc.pid !== undefined) peak = peakBytes(proc.pid) ?? peak;
      const memory = readBoxMemory(args.memory);
      if (memory === "unguarded") return;
      if (headroom(memory) < KILL_HEADROOM || memory.highEvents > startEvents) {
        boxAtStop = memory;
        stop("memory");
      }
    }, POLL_MS);
    const done = (): void => {
      clearTimeout(deadline);
      clearInterval(poll);
    };
    let stdout = "";
    let stderr = "";
    proc.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    proc.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    proc.on("error", (e) => {
      done();
      resolve({ code: 1, signal: null, stdout, stderr: `${stderr}${e.message}` });
    });
    proc.on("close", (code, signal) => {
      done();
      resolve({ code, signal, stdout, stderr });
    });
  });
  if (reason === "memory") {
    const peakText = peak === undefined ? "" : `render peaked at ${gb(peak)} GB; `;
    const boxText = boxAtStop === undefined ? "" : `box at ${gb(boxAtStop.current)} of ${gb(boxAtStop.high)} GB`;
    return { card: cardRel, ok: false, errors: [`stopped: the box was near its memory limit (${peakText}${boxText}). Close other chats, or try again later.`], warnings: [] };
  }
  if (reason === "timeout") {
    return { card: cardRel, ok: false, errors: [`stopped after ${String(timeoutMs / 1000)} s: an endless loop in init, update or draw, or rendering too slow here (each captured frame is rendered; try fewer frames, a larger --every, or --timeout)`], warnings: [] };
  }
  if (child.stderr.includes("JavaScript heap out of memory") || child.code === 134 || child.signal === "SIGABRT") {
    return { card: cardRel, ok: false, errors: [`stopped: the figure needs more than ${String(FIGURE_HEAP_MB)} MB of JavaScript memory`], warnings: [] };
  }
  const last = child.stdout.trim().split("\n").at(-1) ?? "";
  let parsed: unknown;
  try {
    parsed = JSON.parse(last);
  } catch (_e) {
    return { card: cardRel, ok: false, errors: [child.stderr.trim() || `figure run-one exited ${String(child.code)} with no result`], warnings: [] };
  }
  if (!isRecord(parsed)) return { card: cardRel, ok: false, errors: ["figure run-one printed no result"], warnings: [] };
  const errors = Array.isArray(parsed["errors"]) ? parsed["errors"].map(String) : [];
  if (child.code !== 0) errors.push(`figure run-one exited ${String(child.code ?? child.signal)}${child.stderr.trim() === "" ? "" : `: ${child.stderr.trim()}`}`);
  const transcript = typeof parsed["transcript"] === "string" ? parsed["transcript"] : undefined;
  return {
    card: cardRel,
    ok: errors.length === 0,
    ...(transcript === undefined ? {} : { transcript: path.relative(boxRoot, transcript) }),
    ...(typeof parsed["framesRun"] === "number" ? { framesRun: parsed["framesRun"] } : {}),
    ...(typeof parsed["imageCount"] === "number" ? { imageCount: parsed["imageCount"] } : {}),
    errors,
    warnings: [
      ...(Array.isArray(parsed["warnings"]) ? parsed["warnings"].map(String) : []),
      ...(transcript === undefined ? [] : await transcriptWarnings(transcript)),
    ],
  };
}

