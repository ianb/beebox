/**
 * `bbx figure stills <card> [--check]`: build the tiles of a canvas-loop
 * figure's stills into the box's cache, `_tmp/figure-stills/<fingerprint>/`
 * (`core/figure-stills-cache.ts`). The entry is type-checked and compiled
 * as `bbx figure run` does; the fingerprint is of the bytes that compile
 * read. A published set is never rebuilt. Otherwise canvas-loop's
 * `buildStills` runs in a guarded child (stills-one.ts) into a private
 * `staging-<uuid>/`, which one rename publishes. `--check` builds nothing:
 * it prints the fingerprint and each declared still's state.
 *
 * Plan: plan:canvas-loop-tiles, Track 3.
 */
import { Command } from "commander";
import { randomUUID } from "node:crypto";
import { readStillManifest, STILL_MANIFEST, stillTileFiles, type BuiltStill } from "@ianbicking/canvas-loop";
import { existsSync, promises as fs } from "node:fs";
import * as path from "node:path";
import { publishStills, STILLS_CACHE, StillsCacheError, readPublishedStills, stillsFingerprint, stillsSetPath } from "../../../core/figure-stills-cache.js";
import { requireBoxRoot } from "../../../lib/paths/core.js";
import { errnoCode, errorMessage } from "../../../shared/error-guards.js";
import { isRecord } from "../../../shared/is-record.js";
import { bundleView } from "../../../webapp/views/compiler/compile.js";
import type { BoxMemoryOptions } from "./box-memory.js";
import { gb, spawnGuarded, stopError } from "./guarded-child.js";
import { boxTmpProblem } from "./out-path.js";
import { boxFile, checkEntryTypes, FigureRunError, readFigureCard } from "./run.js";
import type { StillsChildResult, StillsJob } from "./stills-one.js";

/** What `bbx figure stills` prints for one card. */
export interface FigureStillsResult {
  card: string;
  ok: boolean;
  fingerprint?: string;
  /** One line per still, then a summary. */
  lines: string[];
  errors: string[];
  notes: string[];
}

/** Compile the card's entry for Node to `outfile` (not written): the text and the sources it read. */
async function compileEntry(boxRoot: string, a: { card: string; outfile: string }): Promise<{ rel: string; output: string; fingerprint: string }> {
  const { rel, frontmatter } = await readFigureCard(boxRoot, a.card);
  const entryRef = frontmatter["entry"];
  if (typeof entryRef !== "string" || entryRef === "") throw new FigureRunError({ detail: `${rel}: no entry` });
  // Canonical, as the module route compiles it: a linked entry resolves its imports beside the real file.
  const entry = await fs.realpath(boxFile({ boxRoot, cardRel: rel, ref: entryRef, what: "entry" }));
  await checkEntryTypes(boxRoot, entry);
  const { output, sources } = await bundleView(entry, { target: "node", cache: false, outfile: a.outfile, images: true }).catch((error: unknown) => {
    throw new FigureRunError({ detail: `compiling ${path.relative(boxRoot, entry)} failed:\n${errorMessage(error)}` });
  });
  return { rel, output, fingerprint: stillsFingerprint(sources) };
}

/**
 * Create `_tmp/figure-stills/` if missing and return it (absolute). The box's
 * `_tmp` is checked first (`boxTmpProblem`), so nothing is created through
 * one that leads outside the box; a cache directory that is a symlink or
 * not a folder is refused.
 */
export async function ensureStillsCache(boxRoot: string): Promise<string> {
  const tmpProblem = await boxTmpProblem(boxRoot);
  if (tmpProblem !== null) throw new StillsCacheError({ detail: tmpProblem });
  const cache = path.join(boxRoot, ...STILLS_CACHE.split("/"));
  await fs.mkdir(cache).catch((error: unknown) => {
    if (errnoCode(error) !== "EEXIST") throw error;
  });
  const stat = await fs.lstat(cache);
  if (stat.isSymbolicLink() || !stat.isDirectory()) throw new StillsCacheError({ detail: `${STILLS_CACHE} is ${stat.isSymbolicLink() ? "a symlink" : "not a folder"}; remove it and build again` });
  return cache;
}

/** The child's last stdout line as its result, or an error naming how it ended. */
function childResult(exit: { code: number | null; signal: NodeJS.Signals | null; stdout: string; stderr: string }): StillsChildResult {
  const last = exit.stdout.trim().split("\n").at(-1) ?? "";
  const stderr = exit.stderr.trim() === "" ? "" : `: ${exit.stderr.trim()}`;
  let parsed: unknown;
  try {
    parsed = JSON.parse(last);
  } catch (_e) {
    return { errors: [`figure stills-one exited ${String(exit.code ?? exit.signal)} with no result${stderr}`] };
  }
  if (!isRecord(parsed) || !Array.isArray(parsed["errors"])) return { errors: ["figure stills-one printed no result"] };
  const { declared, lines, manifest, peakBytes } = parsed;
  const result: StillsChildResult = {
    errors: parsed["errors"].map(String),
    ...(Array.isArray(declared) ? { declared: declared.map(String) } : {}),
    ...(Array.isArray(lines) ? { lines: lines.map(String) } : {}),
    ...(manifest === undefined ? {} : { manifest: readStillManifest(JSON.stringify(manifest)) }),
    ...(typeof peakBytes === "number" ? { peakBytes } : {}),
  };
  return exit.code === 0 ? result : { ...result, errors: [...result.errors, `figure stills-one exited ${String(exit.code ?? exit.signal)}${stderr}`] };
}

/** Run the child on `job` (written into `jobDir`) under the guard. */
async function runChild(a: { boxRoot: string; jobDir: string; job: Omit<StillsJob, "token">; timeoutMs: number; memory?: BoxMemoryOptions }): Promise<{ result: StillsChildResult; notes: string[] }> {
  const token = randomUUID();
  const jobFile = path.join(a.jobDir, "job.json");
  await fs.writeFile(jobFile, JSON.stringify({ ...a.job, token } satisfies StillsJob));
  const exit = await spawnGuarded({ boxRoot: a.boxRoot, verb: "stills-one", jobFile, token, timeoutMs: a.timeoutMs, ...(a.memory === undefined ? {} : { memory: a.memory }) });
  if ("refused" in exit) return { result: { errors: [exit.refused] }, notes: [] };
  const notes = exit.guardOff ? ["memory guard off: no cgroup limit"] : [];
  const stopped = stopError(exit, { verb: "figure stills", timeout: `stopped after ${String(a.timeoutMs / 1000)} s: an endless loop in a still's draw, or a build too slow here (--timeout takes milliseconds: --timeout 3600000 allows an hour)` });
  if (stopped !== undefined) return { result: { errors: [stopped], ...(exit.sampled === undefined ? {} : { peakBytes: exit.sampled }) }, notes };
  return { result: childResult(exit), notes };
}

const plural = (n: number, noun: string): string => `${String(n)} ${noun}${n === 1 ? "" : "s"}`;

/** The `--check` line for one built still: its levels and tiles, or the first tile file missing. */
function builtLine(a: { boxRoot: string; set: string; name: string; still: Extract<BuiltStill, { built: true }> }): { line: string; whole: boolean } {
  const dir = `${a.set}/${a.still.dir}`;
  const files = stillTileFiles(a.still);
  const missing = files.find((file) => !existsSync(path.join(a.boxRoot, dir, file)));
  if (missing !== undefined) return { line: `${a.name}: missing ${dir}/${missing}; remove ${a.set}/ and build again`, whole: false };
  return { line: `${a.name}: built, ${String(a.still.width)}×${String(a.still.height)} texels in ${plural(a.still.levels, "level")}, ${plural(files.length, "tile")} (${dir}/)`, whole: true };
}

/** One line per declared still for `--check`: built (every tile file checked), live only, or not built. */
async function checkLines(a: { boxRoot: string; fingerprint: string; declared: readonly string[] | undefined }): Promise<{ lines: string[]; whole: boolean }> {
  const manifest = await readPublishedStills(a.boxRoot, { fingerprint: a.fingerprint });
  const set = stillsSetPath(a.fingerprint);
  if (manifest === null && existsSync(path.join(a.boxRoot, set))) return { lines: [`${set}/ has no ${STILL_MANIFEST}; remove it and build again`], whole: false };
  if (manifest === null) return { lines: (a.declared ?? []).map((name) => `${name}: not built`), whole: false };
  let whole = true;
  const lines = Object.entries(manifest.stills).map(([name, still]) => {
    if (!still.built) return `${name}: live only: ${still.why}`;
    const checked = builtLine({ boxRoot: a.boxRoot, set, name, still });
    whole &&= checked.whole;
    return checked.line;
  });
  return { lines, whole };
}

/** `bbx figure stills <card>` (or `--check`) for one card. */
export async function figureStills(a: { boxRoot: string; card: string; check: boolean; timeoutMs: number; memory?: BoxMemoryOptions }): Promise<FigureStillsResult> {
  const { boxRoot } = a;
  const cache = await ensureStillsCache(boxRoot);
  const jobDir = path.join(cache, `job-${randomUUID()}`);
  const staging = path.join(cache, `staging-${randomUUID()}`);
  try {
    // A fresh file in the job directory from the start, so housekeeping (which ages it on its own) never sweeps it mid-build.
    await fs.mkdir(jobDir);
    await fs.writeFile(path.join(jobDir, "started"), "");
    const compiled = path.join(jobDir, "entry.mjs");
    const { rel, output, fingerprint } = await compileEntry(boxRoot, { card: a.card, outfile: compiled });
    const base = { card: rel, fingerprint };
    const dir = stillsSetPath(fingerprint);
    const published = await readPublishedStills(boxRoot, { fingerprint });
    if (!a.check && existsSync(path.join(boxRoot, dir))) {
      return { ...base, ok: true, lines: [`already built: ${dir}/`], errors: [], notes: [] };
    }
    await fs.writeFile(compiled, output);
    if (a.check) {
      // With a published set the manifest names every declared still; without one, the child lists them.
      const listed = published === null ? await runChild({ boxRoot, jobDir, job: { compiled }, timeoutMs: a.timeoutMs, ...(a.memory === undefined ? {} : { memory: a.memory }) }) : undefined;
      if (listed !== undefined && listed.result.errors.length > 0) return { ...base, ok: false, lines: [], errors: listed.result.errors, notes: listed.notes };
      const { lines, whole } = await checkLines({ boxRoot, fingerprint, declared: listed?.result.declared });
      if (lines.length === 0) return { ...base, ok: true, lines: [`fingerprint ${fingerprint}`, "the sketch declares no stills"], errors: [], notes: [] };
      return { ...base, ok: whole, lines: [`fingerprint ${fingerprint}`, ...lines], errors: [], notes: listed?.notes ?? [] };
    }
    const started = performance.now();
    const { result, notes } = await runChild({ boxRoot, jobDir, job: { compiled, dir: staging }, timeoutMs: a.timeoutMs, ...(a.memory === undefined ? {} : { memory: a.memory }) });
    const peak = result.peakBytes === undefined ? "" : `, build peak RSS ${gb(result.peakBytes)} GB`;
    const lines = result.lines ?? [];
    if (result.errors.length > 0) return { ...base, ok: false, lines, errors: result.errors, notes };
    if (result.declared?.length === 0 || result.manifest === undefined) return { ...base, ok: false, lines, errors: ["the sketch declares no stills: export const stills = { name: { width, height, draw } }"], notes };
    const { published: won } = await publishStills({ boxRoot, fingerprint, staging });
    const elapsed = `${((performance.now() - started) / 1000).toFixed(1)} s`;
    const summary = won ? `published ${dir}/ in ${elapsed}${peak}` : `already built meanwhile by another build: ${dir}/ kept, this build discarded${peak}`;
    return { ...base, ok: true, lines: [...lines, summary], errors: [], notes };
  } finally {
    await fs.rm(jobDir, { recursive: true, force: true });
    await fs.rm(staging, { recursive: true, force: true });
  }
}

/** Print one card's result: lines to stdout, errors to stderr. */
export function reportStills(result: FigureStillsResult): void {
  const write = result.ok ? (s: string): boolean => process.stdout.write(s) : (s: string): boolean => process.stderr.write(s);
  write(`${result.ok ? "✓" : "✗"} ${result.card}\n`);
  for (const line of result.lines) write(`    ${line}\n`);
  for (const error of result.errors) write(`    error: ${error.replaceAll("\n", "\n      ")}\n`);
  for (const note of result.notes) write(`    note: ${note}\n`);
}

/** 30 min: on the production server (3 CPUs, software GPU) a map's four seasons at scale 8 take about 25. */
const DEFAULT_TIMEOUT_MS = 1_800_000;

export const figureStillsCommand = new Command("stills")
  .description("Build the tiled images of a canvas-loop figure's stills (its `stills` export) into _tmp/figure-stills/<fingerprint>/, keyed by the exact code and image bytes; the browser shows them under the canvas until the code changes. --check builds nothing and reports each still")
  .argument("<card>", "Figure card path (box-relative)")
  .option("--check", "Print the fingerprint and, for each declared still, built, live only (with why) or not built; exit non-zero unless the set is built and whole")
  .option("--timeout <ms>", "Stop the build after this many milliseconds", String(DEFAULT_TIMEOUT_MS))
  .action(async (card: string, options: { check?: boolean; timeout: string }) => {
    try {
      const boxRoot = await requireBoxRoot();
      const timeoutMs = Number(options.timeout) > 0 ? Number(options.timeout) : DEFAULT_TIMEOUT_MS;
      const result = await figureStills({ boxRoot, card, check: options.check === true, timeoutMs }).catch((error: unknown): FigureStillsResult => ({ card, ok: false, lines: [], errors: [errorMessage(error)], notes: [] }));
      reportStills(result);
      process.exitCode = result.ok ? 0 : 1;
    } catch (error) {
      process.stderr.write(`Error: ${errorMessage(error)}\n`);
      process.exitCode = 1;
    } finally {
      await (await import("esbuild")).stop();
    }
  });

export const figureStillsOneCommand = new Command("stills-one")
  .description("Internal: build one prepared stills job for `figure stills`")
  .argument("<job>", "Job file written by `figure stills`")
  .action(async (jobFile: string) => {
    const { runStillsOne } = await import("./stills-one.js");
    await runStillsOne(jobFile);
  });
