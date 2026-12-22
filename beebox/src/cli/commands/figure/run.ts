/**
 * `bbx figure run`: render a dapple figure headlessly with dapple's
 * own runner, so a box agent can read what it drew and how it answered
 * scripted input without a browser. The entry is compiled with the view
 * compiler for Node, then run in a child process (`figure run-one`) under a
 * timeout, since authored code can loop forever. Output lands in the box's
 * `_tmp/figure-run/<card path, leading underscores dropped>/out/`
 * (transcript.md and snapshot PNGs).
 *
 * Plan: plan:figure-check.
 */
import { randomUUID } from "node:crypto";
import { existsSync, promises as fs, realpathSync } from "node:fs";
import * as path from "node:path";
import { todayProblem } from "@ianb/dapple";
import { parseFrontmatterObject } from "../../../cards/frontmatter.js";
import { checkFigureHelpers, checkFigureSketch, FigureCheckUnavailableError, type FigureSketchCheck } from "../../../core/figure-sketch-check.js";
import { isTrashedCard } from "../../../lib/paths/core.js";
import { resolveAttachRef } from "../../../shared/attach-path.js";
import { isRecord } from "../../../shared/is-record.js";
import { bundleView } from "../../../webapp/views/compiler/compile.js";
import { readManifest } from "./manifest.js";
import type { FigureStateFile } from "../../../shared/figure-point.js";
import { boxTmpProblem, outPathProblem, reserveOut } from "./out-path.js";

/** What the child runs: everything already resolved to absolute paths. */
export interface FigureJob {
  compiled: string;
  sketchPath: string;
  /** The card's stable output directory, or `--out`'s reserved empty one; `runFigureJob` points the child at a private one and renames it here. */
  outDir: string;
  /** With `--out`: this run's private staging folder beside `outDir`; the child writes its `out/`, published by one rename (`out-path.ts`). */
  staging: string | undefined;
  /** The inputs file: `--inputs`, or `inputs.json` beside the entry when present. */
  inputs: string | undefined;
  /** `--ticks`; undefined leaves the horizon to dapple, which has a default for each kind of time. */
  ticks: number | undefined;
  /** `--date` for `u.clock.date`; without it, dapple's default; an inputs file's `clock-start` refuses it. */
  date: string | undefined;
  every: number;
  /** Capture snapshots only (and every `every`-th tick), or the last image when no snapshot ran; false with `--capture-inputs`. */
  snapshotsOnly: boolean;
  /** Write scene outlines into the transcript: every capture (true), the first ("first"), or none (false). */
  scene: boolean | "first";
  /** `--manifest`: rewrite the generated fields of `dapple.json` beside the entry; otherwise only compare them. */
  manifest: boolean;
  /** Card `params:` defaults (typed) and `--params` values (strings, typed by the child against the module). */
  cardDefaults: Record<string, string | number | boolean>;
  /** Every card `params:` name, valued or not, so the child can name those the module does not declare. */
  cardParams: string[];
  overrides: Record<string, string>;
  /** `--at`: replay this saved state, mark its point and capture it once. The inputs, ticks, date, defaults and overrides above are then unset. */
  state: Pick<FigureStateFile, "point" | "recording"> | undefined;
}

export interface FigureRunResult {
  card: string;
  ok: boolean;
  /** Box-relative transcript path, when the run got that far. */
  transcript?: string;
  /** Ticks run (0 for a figure with no time) and, for a figure with no time, the inputs run. */
  ticksRun?: number;
  inputsRun?: number;
  imageCount?: number;
  /** Each capture with its snapshot labels and box-relative image path, in order. */
  snapshots?: FigureSnapshot[];
  /** The render child's peak resident memory: its own `maxRSS` when it exited, or the parent's Linux `VmHWM` sample when the parent stopped it. */
  peak?: { bytes: number; source: "child" | "sampled" };
  /** Seconds from the start of the card's preparation to the end of publishing. */
  elapsedSeconds?: number;
  errors: string[];
  warnings: string[];
  /** Run notes that are neither errors nor figure warnings, such as "memory guard off: no cgroup limit". */
  notes?: string[];
  /** Type errors in files the entry imports, by file; `figure run` prints each file's once per run. */
  shared?: SharedTypeErrors;
}

/**
 * One capture in a run's list, at a tick (or, for a figure with no time, an input position). `unchanged`: the image
 * is an earlier capture's file; `fallback`: the last image, captured because the script ran no snapshot.
 */
export interface FigureSnapshot {
  tick: number;
  labels: string[];
  file: string;
  unchanged: boolean;
  fallback?: boolean;
}

/** Type errors in files other than a figure's entry, by box-relative file. */
export type SharedTypeErrors = Array<{ file: string; lines: string[] }>;

const RUN_DIR = path.join("_tmp", "figure-run");
/** The standing inputs file of a figure directory, beside the entry. */
const INPUTS_FILE = "inputs.json";

class FigureRunError extends Error {
  /** Type errors in files the entry imports, kept out of the message so a whole-box run prints each once. */
  readonly shared: SharedTypeErrors;
  constructor(options: { detail: string; shared?: SharedTypeErrors }) {
    super(options.detail);
    this.name = "FigureRunError";
    this.shared = options.shared ?? [];
  }
}


/** True when `abs`, with symlinks resolved, is inside the box (also resolved). */
function insideBox(boxRoot: string, abs: string): boolean {
  const rel = path.relative(realpathSync(boxRoot), realpathSync(abs));
  return !rel.startsWith("..") && !path.isAbsolute(rel);
}

/** A box path to `card`, checked: inside the box, a dapple figure card. */
async function readFigureCard(boxRoot: string, card: string): Promise<{ rel: string; frontmatter: Record<string, unknown> }> {
  const abs = path.resolve(boxRoot, card);
  const rel = path.relative(boxRoot, abs);
  if (rel.startsWith("..") || path.isAbsolute(rel)) throw new FigureRunError({ detail: `${card}: not inside this box` });
  if (!existsSync(abs)) throw new FigureRunError({ detail: `${card}: no such card` });
  if (!insideBox(boxRoot, abs)) throw new FigureRunError({ detail: `${card}: links outside this box` });
  if (!rel.endsWith(".figure.card")) throw new FigureRunError({ detail: `${card}: not a figure card (*.figure.card)` });
  const frontmatter = parseFrontmatterObject(await fs.readFile(abs, "utf8"));
  if (frontmatter === null) throw new FigureRunError({ detail: `${rel}: no frontmatter` });
  if (frontmatter["runtime"] !== "dapple") {
    throw new FigureRunError({ detail: `${rel}: runtime is ${JSON.stringify(frontmatter["runtime"])}; only dapple figures run headlessly` });
  }
  return { rel, frontmatter };
}


/** Resolve an `attach/…` ref against the card, or a box path; must exist. */
function boxFile(args: { boxRoot: string; cardRel: string; ref: string; what: string }): string {
  const { boxRoot, cardRel, ref, what } = args;
  const rel = resolveAttachRef(cardRel.split(path.sep).join("/"), ref) ?? ref;
  const abs = path.resolve(boxRoot, rel);
  const inside = path.relative(boxRoot, abs);
  if (inside.startsWith("..") || path.isAbsolute(inside)) throw new FigureRunError({ detail: `${what} ${ref}: not inside this box` });
  if (!existsSync(abs)) throw new FigureRunError({ detail: `${what} ${ref}: no such file (${inside})` });
  if (!insideBox(boxRoot, abs)) throw new FigureRunError({ detail: `${what} ${ref}: links outside this box` });
  return abs;
}

/** The card's `params:` declarations that have a string `name`. */
function cardParamDecls(frontmatter: Record<string, unknown>): Array<Record<string, unknown> & { name: string }> {
  const declared = frontmatter["params"];
  if (!Array.isArray(declared)) return [];
  return declared.filter((item): item is Record<string, unknown> & { name: string } => isRecord(item) && typeof item["name"] === "string");
}

function cardDefaults(frontmatter: Record<string, unknown>): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const item of cardParamDecls(frontmatter)) {
    const value = item["default"];
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") out[item.name] = value;
  }
  return out;
}

/** Type-check the entry against the figure contract (`core/figure-sketch-check.ts`); a failure stops the run. */
async function checkEntryTypes(boxRoot: string, entry: string): Promise<void> {
  let check: FigureSketchCheck;
  try {
    check = await checkFigureSketch(boxRoot, entry);
  } catch (error) {
    if (error instanceof FigureCheckUnavailableError) throw new FigureRunError({ detail: error.message });
    throw error;
  }
  if (check.ok) return;
  const sharedFiles = new Set(check.shared.map((s) => s.file));
  const { own } = check;
  const sharedCount = check.shared.reduce((n, s) => n + s.lines.length, 0);
  const sharedNote = sharedFiles.size === 0 ? "" : `${String(sharedCount)} error(s) in files it imports, listed once after the figures: ${[...sharedFiles].join(", ")}`;
  const rel = path.relative(boxRoot, entry);
  const detail = own.length === 0
    ? `${rel}: the figure does not type-check, so it was not run: ${sharedNote}`
    : `${rel}: the figure does not type-check, so it was not run. Fix these and run again:\n${[...own, ...(sharedNote === "" ? [] : [sharedNote])].join("\n")}`;
  throw new FigureRunError({ detail, shared: check.shared });
}

/** The box's shared code: every `.ts` file under `src/lib/` (absolute), sorted. */
async function sharedCodeFiles(boxRoot: string): Promise<string[]> {
  const lib = path.join(boxRoot, "src", "lib");
  if (!existsSync(lib)) return [];
  const entries = await fs.readdir(lib, { recursive: true, withFileTypes: true });
  return entries
    .filter((e) => e.isFile() && e.name.endsWith(".ts") && !path.relative(lib, e.parentPath).split(path.sep).includes("node_modules"))
    .map((e) => path.join(e.parentPath, e.name))
    .toSorted();
}

/** Type-check the box's shared code (`src/lib/*.ts`) on its own, as a figure's imports are checked: the file count and one line per error. */
export async function checkSharedCode(boxRoot: string): Promise<{ files: number; errors: string[] }> {
  const files = await sharedCodeFiles(boxRoot);
  if (files.length === 0) return { files: 0, errors: [] };
  try {
    return { files: files.length, errors: await checkFigureHelpers(boxRoot, files) };
  } catch (error) {
    if (error instanceof FigureCheckUnavailableError) throw new FigureRunError({ detail: error.message });
    throw error;
  }
}

/** Prepare the run directory and compiled entry for one card (in its own `job-<uuid>` directory, which `runFigureJob` removes). */
export async function prepareFigureJob(args: {
  boxRoot: string;
  card: string;
  inputs?: string;
  ticks?: number;
  /** `--date`, `YYYY-MM-DD`. */
  date?: string;
  every?: number;
  /** `--capture-inputs`: dapple's full capture policy (first and final images, each input, log line and snapshot). */
  captureInputs?: boolean;
  /** `--manifest`: rewrite the manifest's generated fields after the run. */
  manifest?: boolean;
  /** `--out`: a new box-relative folder under `_tmp/` for this run's output, created here and never replaced. */
  out?: string;
  scene?: boolean | "first";
  params: Record<string, string>;
  /** `--at`: the saved state to render, in place of inputs, ticks, date and params. */
  state?: FigureStateFile;
}): Promise<{ cardRel: string; job: FigureJob }> {
  const { boxRoot } = args;
  if (args.date !== undefined) checkDate(args.date);
  const outProblem = args.out === undefined ? null : outPathProblem(args.out);
  if (outProblem !== null) throw new FigureRunError({ detail: outProblem });
  const { rel, frontmatter } = await readFigureCard(boxRoot, args.card);
  const entryRef = frontmatter["entry"];
  if (typeof entryRef !== "string" || entryRef === "") throw new FigureRunError({ detail: `${rel}: no entry` });
  const entry = boxFile({ boxRoot, cardRel: rel, ref: entryRef, what: "entry" });
  await checkEntryTypes(boxRoot, entry);
  // An invalid manifest stops the run before it starts; the comparison waits for the run's facts.
  await readManifest(entry);
  const sibling = path.join(path.dirname(entry), INPUTS_FILE);
  const inputs = args.state !== undefined ? undefined : args.inputs === undefined ? (existsSync(sibling) ? sibling : undefined) : boxFile({ boxRoot, cardRel: rel, ref: args.inputs, what: "inputs file" });
  // Box-area names (`_content`, …) are reserved below the root, even under _tmp: drop the underscore.
  const outName = rel.replace(/\.figure\.card$/u, "").split(path.sep).map((segment) => segment.replace(/^_+/u, ""));
  const runDir = path.join(boxRoot, RUN_DIR, ...outName);
  // Before any folder is made through it: a `_tmp` that links outside the box (or to its root) is refused.
  const tmpProblem = await boxTmpProblem(boxRoot);
  if (tmpProblem !== null) throw new FigureRunError({ detail: tmpProblem });
  await fs.mkdir(runDir, { recursive: true });
  // A run replaces `out` here: refuse a directory that a symlink leads outside the box.
  if (!insideBox(boxRoot, runDir) || (await fs.lstat(runDir)).isSymbolicLink()) throw new FigureRunError({ detail: `${path.relative(boxRoot, runDir)}: links outside this box` });
  // Nothing under runDir is cleared here: a card's run directory can hold other cards' run directories
  // (`map/` and `map/detail/`), and the last output stays until a run replaces it (`runFigureJob`).
  const jobDir = path.join(runDir, `job-${randomUUID()}`);
  await fs.mkdir(jobDir);
  const compiled = path.join(jobDir, "entry.mjs");
  let reserved: { target: string; staging: string } | undefined;
  try {
    // Written at `compiled`: the source map's paths are relative to it, so a warning names the entry's own line.
    const { output } = await bundleView(entry, { target: "node", cache: false, outfile: compiled, images: true }).catch((error: unknown) => {
      throw new FigureRunError({ detail: `compiling ${path.relative(boxRoot, entry)} failed:\n${error instanceof Error ? error.message : String(error)}` });
    });
    await fs.writeFile(compiled, output);
    // Last, so a failed type check or compile reserves nothing.
    if (args.out !== undefined) {
      const out = await reserveOut(boxRoot, args.out);
      if ("problem" in out) throw new FigureRunError({ detail: out.problem });
      reserved = out;
    }
  } catch (error) {
    await fs.rm(jobDir, { recursive: true, force: true });
    throw error;
  }
  return {
    cardRel: rel,
    job: {
      compiled,
      sketchPath: path.relative(boxRoot, entry),
      outDir: reserved?.target ?? path.join(runDir, "out"),
      staging: reserved?.staging,
      inputs,
      ticks: args.ticks,
      date: args.date,
      every: args.every ?? 0,
      snapshotsOnly: args.captureInputs !== true,
      scene: args.scene ?? false,
      manifest: args.manifest === true,
      cardDefaults: args.state === undefined ? cardDefaults(frontmatter) : {},
      cardParams: cardParamDecls(frontmatter).map((p) => p.name),
      overrides: args.params,
      state: args.state === undefined ? undefined : { point: args.state.point, recording: args.state.recording },
    },
  };
}

/** Every dapple figure card in the box (box-relative), skipping `_tmp/`, dot directories and the trash (`isTrashedCard`). */
export async function listDappleFigures(boxRoot: string): Promise<string[]> {
  const found: string[] = [];
  const walk = async (dir: string): Promise<void> => {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".") || entry.name === "_tmp" || entry.name === "node_modules") continue;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(abs);
      else if (entry.name.endsWith(".figure.card")) {
        const rel = path.relative(boxRoot, abs);
        if (isTrashedCard(rel)) continue;
        const frontmatter = parseFrontmatterObject(await fs.readFile(abs, "utf8"));
        if (frontmatter?.["runtime"] === "dapple") found.push(rel);
      }
    }
  };
  await walk(boxRoot);
  return found.toSorted();
}

/** Throw unless `--date` is a `YYYY-MM-DD` calendar date. */
export function checkDate(value: string): void {
  const problem = todayProblem(value);
  if (problem !== undefined) throw new FigureRunError({ detail: `--date: ${problem}` });
}

export { FigureRunError };
export { admissionRefusal, runFigureJob, type FigureJobFile } from "./run-job.js";
