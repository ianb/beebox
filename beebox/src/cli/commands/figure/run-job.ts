/**
 * Run one prepared figure job in a child process (`bbx figure run-one`) under
 * a timeout, a V8 heap cap and a memory watchdog over the box's cgroup.
 *
 * Plan: plan:canvas-loop-memory, Tracks 1 and 3.
 */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, promises as fs, readFileSync } from "node:fs";
import * as path from "node:path";
import { PACKAGE_ROOT } from "../../../lib/package-root.js";
import { isRecord } from "../../../shared/is-record.js";
import { headroom, readBoxMemory, type BoxMemory, type BoxMemoryOptions } from "./box-memory.js";
import { publishOut } from "./out-path.js";
import type { FigureJob, FigureRunResult, FigureSnapshot } from "./run.js";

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
const gb = (bytes: number): string => (bytes / GB).toFixed(2);
const boxState = (m: BoxMemory): string => `${m.limitName.endsWith(".slice") ? "all boxes together" : "box"} using ${gb(m.used)} of ${gb(m.high)} GB, not counting cache${m.stall >= STALL_LIMIT ? `; waiting on memory ${m.stall.toFixed(0)}% of the time` : ""}`;

/** Env var carrying the token `run-one` checks against its job file. */
export const JOB_TOKEN_ENV = "BBX_FIGURE_JOB_TOKEN";

/** `figure run` refuses to start when the box has little room below its memory limit; null when it may start. */
export function admissionRefusal(options?: BoxMemoryOptions, read?: ReturnType<typeof readBoxMemory>): string | null {
  const memory = read ?? readBoxMemory(options);
  if (memory === "unguarded") return null;
  if ("unreadable" in memory) return `not started: could not read the box's memory use: ${memory.unreadable}`;
  if (headroom(memory) >= ADMIT_HEADROOM && memory.stall < STALL_LIMIT) return null;
  return `not started: the box was near its memory limit (${boxState(memory)}). Close other chats, or try again later.`;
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

type StopReason = "timeout" | "memory" | "unreadable" | NodeJS.Signals;

/** Signals `figure run` forwards to its child: the child alone would otherwise outlive a stopped supervisor, with no deadline or memory watch. */
const FORWARDED_SIGNALS = ["SIGTERM", "SIGINT", "SIGHUP"] as const;

/** V8's fatal heap diagnostic, as printed before it aborts the process. */
const V8_HEAP_FATAL = /FATAL ERROR:[^\n]*(?:heap out of memory|Reached heap limit)/u;

/**
 * Run one prepared job in a child `bbx figure run-one`, killed after `timeoutMs` or when the box nears its memory limit.
 * The child writes into `<job dir>/out`; once it has run (whatever its outcome), that directory replaces the card's
 * stable `job.outDir` by rename, if it wrote a transcript. A refused run, or one stopped before its transcript, leaves the previous output alone.
 * With `--out` (`job.staging`), the child writes into the staging sibling, which is renamed onto the reserved empty
 * `job.outDir`, or removed with it when the run wrote no transcript (`publishOut`).
 */
export async function runFigureJob(args: { boxRoot: string; cardRel: string; job: FigureJob; timeoutMs: number; memory?: BoxMemoryOptions; cancelled?: () => boolean }): Promise<FigureRunResult> {
  const { cardRel, job } = args;
  const jobDir = path.dirname(job.compiled);
  const staging = path.join(job.staging ?? jobDir, "out");
  // With `--out`, the reserved target is published or removed once, whatever happens to the run.
  let outcome: { error?: string; note?: string } | undefined;
  const settleOut = async (): Promise<{ error?: string; note?: string }> => (outcome ??= job.staging === undefined ? {} : await publishOut(args.boxRoot, { staging: job.staging, target: job.outDir }));
  try {
    const refusal = admissionRefusal(args.memory);
    if (refusal !== null) return { card: cardRel, ok: false, errors: [refusal], warnings: [] };
    const { result, ran, guardOff } = await spawnJob({ ...args, staging });
    const notes: string[] = guardOff ? ["memory guard off: no cgroup limit"] : [];
    if (job.staging !== undefined) {
      const { error, note } = await settleOut();
      if (note !== undefined) notes.push(note);
      // Unpublished: the transcript and images are still in staging, which the error names.
      const { transcript: _t, snapshots: _s, ...rest } = result;
      if (error !== undefined) return { ...rest, ok: false, errors: [...result.errors, error], ...(notes.length > 0 ? { notes } : {}) };
    } else if (ran) {
      // A run stopped before it wrote its transcript must not replace a complete previous output: its partial staging is discarded with the job directory.
      if (existsSync(path.join(staging, "transcript.md"))) await publishOutput(staging, job.outDir);
      else if (existsSync(staging)) notes.push("partial output discarded: the run wrote no transcript, so the previous output is unchanged");
    }
    const publishedPath = (file: string): string => path.relative(args.boxRoot, path.join(job.outDir, file));
    const published = result.transcript === undefined ? {} : { transcript: publishedPath(path.relative(staging, path.resolve(args.boxRoot, result.transcript))) };
    // The child names each image by its file in staging: list it where it was published.
    const snapshots = result.snapshots === undefined ? {} : { snapshots: result.snapshots.map((s) => ({ ...s, file: publishedPath(s.file) })) };
    return { ...result, ...published, ...snapshots, ...(notes.length > 0 ? { notes } : {}) };
  } finally {
    try {
      await settleOut();
    } finally {
      await fs.rm(jobDir, { recursive: true, force: true });
    }
  }
}

/** Replace `stable` with `staging` (remove, then rename: the last run to finish owns the path). A run that wrote nothing leaves `stable` as it was. */
async function publishOutput(staging: string, stable: string): Promise<void> {
  if (!existsSync(staging)) return;
  for (let attempt = 0; ; attempt++) {
    await fs.rm(stable, { recursive: true, force: true });
    try {
      await fs.rename(staging, stable);
      return;
    } catch (error) {
      // Another run published between the remove and the rename.
      const code = isRecord(error) ? error["code"] : undefined;
      if (attempt >= 3 || (code !== "ENOTEMPTY" && code !== "EEXIST")) throw error;
    }
  }
}

interface SpawnOutcome {
  result: FigureRunResult;
  /** The child was started, so `staging` may hold output. */
  ran: boolean;
  /** No cgroup limit applied at the start or at any poll. */
  guardOff: boolean;
}

async function spawnJob(args: { boxRoot: string; cardRel: string; job: FigureJob; timeoutMs: number; memory?: BoxMemoryOptions; cancelled?: () => boolean; staging: string }): Promise<SpawnOutcome> {
  const { boxRoot, cardRel, job, timeoutMs, staging } = args;
  const refused = (errors: string[]): SpawnOutcome => ({ result: { card: cardRel, ok: false, errors, warnings: [] }, ran: false, guardOff: false });
  const jobFile = path.join(path.dirname(job.compiled), "job.json");
  const token = randomUUID();
  const file: FigureJobFile = { ...job, outDir: staging, token };
  await fs.writeFile(jobFile, JSON.stringify(file));
  // The last check before the spawn (preparation can take a while).
  const startMemory = readBoxMemory(args.memory);
  const refusal = admissionRefusal(args.memory, startMemory);
  if (refusal !== null) return refused([refusal]);
  // A termination signal that arrived while this card was preparing: start no render.
  if (args.cancelled?.() === true) return refused(["not started: figure run was asked to stop"]);
  let guardOff = startMemory === "unguarded";
  let unreadable: string | undefined;
  let reason: StopReason | undefined;
  let peak: number | undefined;
  let boxAtStop: BoxMemory | undefined;
  const child = await new Promise<{ code: number | null; signal: NodeJS.Signals | null; stdout: string; stderr: string }>((resolve) => {
    // The child inherits the parent environment untouched except for the job token and the heap cap; these are
    // process-handshake variables, not configuration, so they do not go through lib/env.ts.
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
  // Stopped by the parent: the child printed no peak, so the last Linux sample stands in.
  const sampled = peak === undefined ? {} : { peak: { bytes: peak, source: "sampled" as const } };
  const finish = (errors: string[]): SpawnOutcome => ({ result: { card: cardRel, ok: false, errors, warnings: [], ...sampled }, ran: true, guardOff });
  if (reason === "unreadable") return finish([`stopped: could not read the box's memory use: ${unreadable ?? "unknown"}`]);
  if (reason === "SIGTERM" || reason === "SIGINT" || reason === "SIGHUP") return finish([`stopped: figure run received ${reason}`]);
  if (reason === "memory") {
    const peakText = peak === undefined ? "" : `render peaked at ${gb(peak)} GB; `;
    const boxText = boxAtStop === undefined ? "" : boxState(boxAtStop);
    return finish([`stopped: the box was near its memory limit (${peakText}${boxText}). Close other chats, or try again later.`]);
  }
  if (reason === "timeout") {
    return finish([`stopped after ${String(timeoutMs / 1000)} s: an endless loop in init, update or draw, or rendering too slow here (each captured frame is rendered; try fewer frames, fewer snapshots, or --timeout)`]);
  }
  if ((child.code !== 0 || child.signal !== null) && V8_HEAP_FATAL.test(child.stderr)) {
    return finish([`stopped: the figure needs more than ${String(FIGURE_HEAP_MB)} MB of JavaScript memory`]);
  }
  const result = await childResult({ boxRoot, cardRel, child });
  return { result: result.peak === undefined ? { ...result, ...sampled } : result, ran: true, guardOff };
}

interface ChildExit {
  code: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
}

/** The result a child that ended on its own printed, with its exit status and stderr kept in any error. */
async function childResult(args: { boxRoot: string; cardRel: string; child: ChildExit }): Promise<FigureRunResult> {
  const { boxRoot, cardRel, child } = args;
  const fail = (error: string): FigureRunResult => ({ card: cardRel, ok: false, errors: [error], warnings: [] });
  const last = child.stdout.trim().split("\n").at(-1) ?? "";
  let parsed: unknown;
  try {
    parsed = JSON.parse(last);
  } catch (_e) {
    return fail(`figure run-one exited ${String(child.code ?? child.signal)} with no result${child.stderr.trim() === "" ? "" : `: ${child.stderr.trim()}`}`);
  }
  if (!isRecord(parsed)) return fail("figure run-one printed no result");
  const errors = Array.isArray(parsed["errors"]) ? parsed["errors"].map(String) : [];
  if (child.code !== 0) errors.push(`figure run-one exited ${String(child.code ?? child.signal)}${child.stderr.trim() === "" ? "" : `: ${child.stderr.trim()}`}`);
  const transcript = typeof parsed["transcript"] === "string" ? parsed["transcript"] : undefined;
  return {
    card: cardRel,
    ok: errors.length === 0,
    ...(transcript === undefined ? {} : { transcript: path.relative(boxRoot, transcript) }),
    ...(typeof parsed["framesRun"] === "number" ? { framesRun: parsed["framesRun"] } : {}),
    ...(typeof parsed["imageCount"] === "number" ? { imageCount: parsed["imageCount"] } : {}),
    ...(Array.isArray(parsed["captures"]) ? { snapshots: parsed["captures"].flatMap(toSnapshot) } : {}),
    ...(typeof parsed["peakBytes"] === "number" ? { peak: { bytes: parsed["peakBytes"], source: "child" as const } } : {}),
    errors,
    warnings: [
      ...(Array.isArray(parsed["warnings"]) ? parsed["warnings"].map(String) : []),
      ...(transcript === undefined ? [] : await transcriptWarnings(transcript)),
    ],
  };
}

/** One of the child's `captures`, its `file` still relative to staging; a malformed one is dropped. */
function toSnapshot(value: unknown): FigureSnapshot[] {
  if (!isRecord(value)) return [];
  const { frame, labels, file, unchanged, fallback } = value;
  if (typeof frame !== "number" || typeof file !== "string" || typeof unchanged !== "boolean" || !Array.isArray(labels)) return [];
  return [{ frame, labels: labels.map(String), file, unchanged, ...(fallback === true ? { fallback } : {}) }];
}
