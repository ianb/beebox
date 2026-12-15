/**
 * Run one prepared figure job in a child process (`bbx figure run-one`) under
 * a timeout, a V8 heap cap and a memory watchdog over the box's cgroup.
 *
 * Plan: plan:dapple-memory, Tracks 1 and 3.
 */
import { randomUUID } from "node:crypto";
import { existsSync, promises as fs } from "node:fs";
import * as path from "node:path";
import { isRecord } from "../../../shared/is-record.js";
import type { BoxMemoryOptions } from "./box-memory.js";
import { admissionRefusal, spawnGuarded, stopError } from "./guarded-child.js";
import { settleManifest } from "./manifest.js";
import { holdsFiles, publishOut } from "./out-path.js";
import type { FigureJob, FigureRunResult, FigureSnapshot } from "./run.js";

export { admissionRefusal, JOB_TOKEN_ENV } from "./guarded-child.js";

/** The job file as written for the child: the job plus its parent's token. */
export type FigureJobFile = FigureJob & { token: string };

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
    const { result: spawned, ran, guardOff, facts } = await spawnJob({ ...args, staging });
    const notes: string[] = guardOff ? ["memory guard off: no cgroup limit"] : [];
    // A run that failed in setup leaves only dapple's stub transcript ("error in setup"), with no transcript in its
    // result: discard it, so it does not replace the previous output (or fill a reserved `--out` folder).
    if (ran && spawned.transcript === undefined && existsSync(path.join(staging, "transcript.md"))) {
      await fs.rm(staging, { recursive: true, force: true });
      notes.push("the run failed in setup, so the previous output is unchanged");
    }
    const manifest = facts === undefined ? {} : await settleManifest({ entry: path.resolve(args.boxRoot, job.sketchPath), cardRel, facts, write: job.manifest });
    if (manifest.note !== undefined) notes.push(manifest.note);
    const result = withManifest(spawned, manifest);
    if (job.staging !== undefined) {
      const { error, note } = await settleOut();
      if (note !== undefined) notes.push(note);
      // Unpublished: the transcript and images are still in staging, which the error names.
      const { transcript: _t, snapshots: _s, ...rest } = result;
      if (error !== undefined) return { ...rest, ok: false, errors: [...result.errors, error], ...(notes.length > 0 ? { notes } : {}) };
    } else if (ran) {
      // A run stopped before it wrote its transcript must not replace a complete previous output: its partial staging is discarded with the job directory.
      if (existsSync(path.join(staging, "transcript.md"))) await publishOutput(staging, job.outDir);
      // dapple creates its output folder before the first image: an empty one is no output.
      else if (await holdsFiles(staging)) notes.push("partial output discarded: the run wrote no transcript, so the previous output is unchanged");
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
export async function publishOutput(staging: string, stable: string): Promise<void> {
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

/** A run's result with the manifest's error (which fails the run) or warning added. */
function withManifest(result: FigureRunResult, outcome: { error?: string; warning?: string }): FigureRunResult {
  const { error, warning } = outcome;
  return {
    ...result,
    ...(error === undefined ? {} : { ok: false, errors: [...result.errors, error] }),
    ...(warning === undefined ? {} : { warnings: [...result.warnings, warning] }),
  };
}

interface SpawnOutcome {
  result: FigureRunResult;
  /** The generated fields of the figure's manifest, as the child computed them from the module. */
  facts?: unknown;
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
  // The last check before the spawn (preparation can take a while); then a termination signal that arrived while this card was preparing starts no render.
  const child = await spawnGuarded({ boxRoot, verb: "run-one", jobFile, token, timeoutMs, ...(args.memory === undefined ? {} : { memory: args.memory }), cancelled: () => args.cancelled?.() === true });
  if ("refused" in child) return refused([child.refused]);
  const { guardOff } = child;
  // Stopped by the parent: the child printed no peak, so the last Linux sample stands in.
  const sampled = child.sampled === undefined ? {} : { peak: { bytes: child.sampled, source: "sampled" as const } };
  const stopped = stopError(child, { verb: "figure run", timeout: `stopped after ${String(timeoutMs / 1000)} s: an endless loop in init, update or draw, or rendering too slow here (each captured image is rendered; try fewer ticks, fewer snapshots, or --timeout)` });
  if (stopped !== undefined) return { result: { card: cardRel, ok: false, errors: [stopped], warnings: [], ...sampled }, ran: true, guardOff };
  const { facts, ...result } = childResult({ boxRoot, cardRel, child });
  return { result: result.peak === undefined ? { ...result, ...sampled } : result, ran: true, guardOff, ...(facts === undefined ? {} : { facts }) };
}

interface ChildExit {
  code: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
}

/** The result a child that ended on its own printed, with its exit status and stderr kept in any error, and the manifest facts it computed. */
function childResult(args: { boxRoot: string; cardRel: string; child: ChildExit }): FigureRunResult & { facts?: unknown } {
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
    ...(typeof parsed["ticksRun"] === "number" ? { ticksRun: parsed["ticksRun"] } : {}),
    ...(typeof parsed["inputsRun"] === "number" ? { inputsRun: parsed["inputsRun"] } : {}),
    ...(typeof parsed["imageCount"] === "number" ? { imageCount: parsed["imageCount"] } : {}),
    ...(Array.isArray(parsed["captures"]) ? { snapshots: parsed["captures"].flatMap(toSnapshot) } : {}),
    ...(typeof parsed["peakBytes"] === "number" ? { peak: { bytes: parsed["peakBytes"], source: "child" as const } } : {}),
    errors,
    warnings: Array.isArray(parsed["warnings"]) ? parsed["warnings"].map(String) : [],
    ...(parsed["facts"] === undefined ? {} : { facts: parsed["facts"] }),
  };
}

/** One of the child's `captures`, its `file` still relative to staging; a malformed one is dropped. */
function toSnapshot(value: unknown): FigureSnapshot[] {
  if (!isRecord(value)) return [];
  const { tick, labels, file, unchanged, fallback } = value;
  if (typeof tick !== "number" || typeof file !== "string" || typeof unchanged !== "boolean" || !Array.isArray(labels)) return [];
  return [{ tick, labels: labels.map(String), file, unchanged, ...(fallback === true ? { fallback } : {}) }];
}
