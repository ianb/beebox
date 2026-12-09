import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { loadImage, Canvas } from "@napi-rs/canvas";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { CliError } from "../errors.js";
import { checkExamples } from "../examples-check.js";
import type { ExampleCheckResult } from "../examples-check.js";
import type { RunResult } from "../recorder/frame-recorder.js";
import { toTeaModule } from "../tea-load.js";
import { parseTeaScript, runToday } from "../events-file.js";
import { undeclaredKeyEvents } from "../keys-decl.js";
import { teaRun } from "../tea-runtime/runner.js";
import { cropName, encodeZoomPng, parseZoom } from "../recorder/zoom.js";
import { dateOption, sceneArgs } from "./args.js";
import { reportRun } from "./report.js";
import { statsLine, writeDiff } from "../diff.js";
import { CHECKPOINT_ENV, saveCheckpoint } from "../checkpoint/save.js";
import { checkpointPage } from "../checkpoint/page.js";
import { checkSketchTypes, formatSketchTypeError } from "../sketch-types.js";
import { registerSketchImports } from "../sketch-imports.js";
import type { SketchTypeError } from "../sketch-types.js";

function intOption(params: { value: string | undefined; fallback: number; name: string }): number {
  const { value, fallback, name } = params;
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed)) {
    throw new CliError({ detail: `--${name} must be an integer, got "${value}"` });
  }
  return parsed;
}

function ratioOption(value: string | undefined): number {
  if (value === undefined) return 1;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) throw new CliError({ detail: `--ratio must be a positive number, got "${value}"` });
  return parsed;
}

function sceneOption(value: string | undefined): boolean | "first" {
  if (value === undefined) return false;
  if (value === "first") return "first";
  if (value === "all") return true;
  throw new CliError({ detail: `--scene takes no value or "first", got "${value}"` });
}

function readEventsJson(path: string): unknown {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (e) {
    void e;
    throw new CliError({ detail: `cannot read events file: ${path}` });
  }
  try {
    return JSON.parse(text);
  } catch (e) {
    void e;
    throw new CliError({ detail: `events file is not valid JSON: ${path}` });
  }
}

function reportExamplesResult(result: ExampleCheckResult): void {
  for (const entry of result.entries) {
    console.log(`${entry.ok ? "PASS" : "FAIL"}  ${entry.name} — ${entry.detail}`);
  }
  if (!result.ok) process.exitCode = 1;
}

/**
 * A sketch that fails its type check does not run: its errors go to stderr and
 * to the transcript, in an emptied `--out` as a run would leave it, and the
 * exit code is 1.
 */
function reportTypeErrors(errors: readonly SketchTypeError[], at: { sketchArg: string; outDir: string }): void {
  const lines = errors.map((e) => formatSketchTypeError(e, process.cwd()));
  for (const line of lines) console.error(line);
  rmSync(at.outDir, { recursive: true, force: true });
  mkdirSync(at.outDir, { recursive: true });
  const transcript = join(at.outDir, "transcript.md");
  const count = errors.length === 1 ? "1 type error" : `${errors.length} type errors`;
  writeFileSync(transcript, [
    `# ${at.sketchArg}: not run, ${count}`,
    "",
    "`cli run` type-checks the sketch, the files it imports, and its exports against the sketch contract before it runs. Fix these errors, or pass `--no-typecheck` to run it anyway.",
    "",
    "```",
    ...lines,
    "```",
    "",
  ].join("\n"));
  console.log(`${transcript} — not run, ${count}`);
  process.exitCode = 1;
}

/** `cli zoom <frame.png> <spec>...`: write enlarged crops of an existing frame beside it. */
async function zoomFile(args: readonly string[]): Promise<void> {
  const [file, ...specs] = args;
  if (file === undefined || specs.length === 0) {
    throw new CliError({ detail: "usage: cli zoom <frame.png> <x,y,w,h[@scale]>..." });
  }
  const image = await loadImage(resolve(file));
  const canvas = new Canvas(image.width, image.height);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(image, 0, 0);
  const pixels = ctx.getImageData(0, 0, image.width, image.height);
  for (const spec of specs) {
    const zoom = parseZoom(spec);
    const out = join(dirname(resolve(file)), cropName(basename(file), zoom));
    writeFileSync(out, encodeZoomPng(pixels, { zoom, ratio: 1 }));
    console.log(out);
  }
}

/** `cli animate <dir>`: the run's frames as one animated WebP (docs/pixel-art.md). */
async function animateDir(...args: [dir: string | undefined, values: { out?: string; scale?: string; nearest?: boolean; fps?: string; quality?: string }]): Promise<void> {
  const [dir, values] = args;
  if (dir === undefined) throw new CliError({ detail: "usage: cli animate <run-out-dir> [--out anim.webp] [--scale N] [--nearest] [--fps N] [--quality 1-100]" });
  const num = (v: string | undefined, name: string): number | undefined => {
    if (v === undefined) return undefined;
    const n = Number(v);
    if (!Number.isFinite(n)) throw new CliError({ detail: `--${name} must be a number, got "${v}"` });
    return n;
  };
  const { animate } = await import("../animation/animate.js");
  const r = await animate({ dir: resolve(dir), out: resolve(values.out ?? join(dir, "animation.webp")), scale: num(values.scale, "scale"), nearest: values.nearest, fps: num(values.fps, "fps"), quality: num(values.quality, "quality") });
  for (const w of r.warnings) console.error(`warning: ${w}`);
  console.log(`${r.out} — ${r.width}x${r.height}, ${r.frames} frames (${r.shown} distinct), ${(r.bytes / 1e6).toFixed(2)} MB`);
}

/** `cli sheet <dir>`: chosen frames of the run side by side in one PNG (docs/animation-principles.md). */
async function sheetDir(...args: [dir: string | undefined, values: { out?: string; scale?: string; frames?: string; count?: string; crop?: string }]): Promise<void> {
  const [dir, values] = args;
  if (dir === undefined) throw new CliError({ detail: "usage: cli sheet <run-out-dir> [--frames 0,24,48 | --count N] [--crop x,y,w,h] [--scale S] [--out sheet.png]" });
  const { borrowedNote, parseCrop, parseFrameList, sheet } = await import("../animation/sheet.js");
  const r = await sheet({
    dir: resolve(dir),
    out: resolve(values.out ?? join(dir, "sheet.png")),
    frames: values.frames === undefined ? undefined : parseFrameList(values.frames),
    count: values.count === undefined ? undefined : Number(values.count),
    crop: values.crop === undefined ? undefined : parseCrop(values.crop),
    scale: values.scale === undefined ? undefined : Number(values.scale),
  });
  console.log(`${r.out} — ${r.width}x${r.height}, frames ${r.cells.map((c) => (c.capture === c.frame ? c.frame : `${c.frame}←${c.capture}`)).join(" ")}`);
  const note = borrowedNote(r.cells);
  if (note !== undefined) console.log(`note: ${note}`);
}

/** `cli partmap <image> <map> --labels <file>`: a part map read into piece PNGs, outlines and a rig (docs/references.md). */
async function partmapFiles(...args: [positionals: readonly string[], values: { labels?: string; out?: string; tolerance?: string; "min-area"?: string }]): Promise<void> {
  const [[image, map], values] = [args[0], args[1]];
  if (image === undefined || map === undefined || values.labels === undefined) {
    throw new CliError({ detail: "usage: cli partmap <image> <map> --labels <labels.json> [--out dir] [--tolerance n] [--min-area n]" });
  }
  const { partmap, summary } = await import("../partmap/cut-pieces.js");
  const result = await partmap({
    image,
    map,
    labels: values.labels,
    out: values.out,
    tolerance: values.tolerance === undefined ? undefined : Number(values.tolerance),
    minArea: values["min-area"] === undefined ? undefined : Number(values["min-area"]),
  });
  for (const line of summary(result)) console.log(line);
}

/** The commands that work on image files a run wrote (`zoom`, `animate`, `sheet`, `partmap`); false for any other command. */
async function imageCommand(...args: [command: string | undefined, parsed: { positionals: string[]; values: Parameters<typeof animateDir>[1] & Parameters<typeof sheetDir>[1] & Parameters<typeof partmapFiles>[1] }]): Promise<boolean> {
  const [command, parsed] = args;
  if (command === "zoom") await zoomFile(parsed.positionals.slice(1));
  else if (command === "animate") await animateDir(parsed.positionals[1], parsed.values);
  else if (command === "sheet") await sheetDir(parsed.positionals[1], parsed.values);
  else if (command === "partmap") await partmapFiles(parsed.positionals.slice(1), parsed.values);
  else return false;
  return true;
}

async function main(): Promise<void> {
  if (process.argv[2] === "perf") {
    const { perfCli } = await import("../perf/args.js");
    await perfCli(process.argv.slice(3));
    return;
  }
  const parsed = parseArgs({
    args: sceneArgs(process.argv.slice(2)),
    allowPositionals: true,
    options: {
      frames: { type: "string" },
      events: { type: "string" },
      out: { type: "string" },
      seed: { type: "string" },
      date: { type: "string" },
      fps: { type: "string" },
      every: { type: "string" },
      scale: { type: "string" },
      nearest: { type: "boolean" },
      quality: { type: "string" },
      count: { type: "string" },
      crop: { type: "string" },
      labels: { type: "string" },
      tolerance: { type: "string" },
      "min-area": { type: "string" },
      zoom: { type: "string", multiple: true },
      timing: { type: "boolean" },
      tiles: { type: "boolean" },
      outline: { type: "boolean" },
      hits: { type: "boolean" },
      ratio: { type: "string" },
      scene: { type: "string" },
      note: { type: "string" },
      title: { type: "string" },
      name: { type: "string" },
      "no-typecheck": { type: "boolean" },
    },
  });
  const command = parsed.positionals[0];
  if (command === "examples") {
    const sub = parsed.positionals[1];
    if (sub !== "check") {
      throw new CliError({ detail: `unknown examples subcommand "${sub ?? ""}"; usage: cli examples check` });
    }
    reportExamplesResult(await checkExamples());
    return;
  }
  if (command === "diff") {
    const [before, after] = parsed.positionals.slice(1);
    if (before === undefined || after === undefined) {
      throw new CliError({ detail: "usage: cli diff <before.png> <after.png> [--out dir]" });
    }
    const outDir = resolve(parsed.values.out ?? "diff");
    const { stats } = await writeDiff(resolve(before), { after: resolve(after), outDir });
    console.log(`${outDir} — ${statsLine(stats)}`);
    return;
  }
  if (command === "checkpoints") {
    const dir = parsed.positionals[1];
    if (dir === undefined) throw new CliError({ detail: "usage: cli checkpoints <dir> [--out page.html] [--title text]" });
    const out = resolve(parsed.values.out ?? join(dir, "index.html"));
    writeFileSync(out, await checkpointPage(resolve(dir), parsed.values.title ?? "How this drawing was made"));
    console.log(out);
    return;
  }
  if (command === "page") {
    const { buildLivePage } = await import("../../browser/page-build.js");
    const built = await buildLivePage({ sketches: parsed.positionals.slice(1), name: parsed.values.name, out: parsed.values.out });
    console.log(built.url === undefined ? built.file : `${built.file}\n${built.url}`);
    return;
  }
  if (await imageCommand(command, parsed)) return;
  const sketchArg = parsed.positionals[1];
  if (command !== "run") {
    throw new CliError({
      detail: `unknown command "${command ?? ""}"; usage: cli run <sketch.ts> [--frames N] [--every N] [--seed N] [--date YYYY-MM-DD] [--fps N] [--events file] [--out dir] [--zoom x,y,w,h[@scale]] [--timing] [--tiles] [--outline] [--hits] [--ratio R] [--scene [first]] [--note text] [--no-typecheck] | cli zoom <frame.png> <x,y,w,h[@scale]>... | cli animate <run-out-dir> [--out anim.webp] [--scale N] [--nearest] [--fps N] [--quality 1-100] | cli sheet <run-out-dir> [--frames 0,24,48 | --count N] [--crop x,y,w,h] [--scale S] [--out sheet.png] | cli partmap <image> <map> --labels <labels.json> [--out dir] [--tolerance n] [--min-area n] | cli diff <before.png> <after.png> | cli examples check | cli page <sketch.ts>… [--name n] [--out file.html] | cli perf <sketch.ts> [--script steps.json] [--repeat N] [--trace] [--dev]`,
    });
  }
  if (sketchArg === undefined) {
    throw new CliError({ detail: "missing <sketch.ts> argument" });
  }
  const values = parsed.values;
  const frames = intOption({ value: values.frames, fallback: 120, name: "frames" });
  const seed = intOption({ value: values.seed, fallback: 42, name: "seed" });
  const date = dateOption(values.date);
  const fps = intOption({ value: values.fps, fallback: 60, name: "fps" });
  const every = intOption({ value: values.every, fallback: 30, name: "every" });
  const outDir = resolve(values.out ?? "out");
  const eventsPath = values.events;
  const zooms = (values.zoom ?? []).map((spec) => parseZoom(spec));
  const common = { sketchPath: sketchArg, outDir, frames, seed, fps, every, eventsPath, zooms, timing: values.timing === true, tiles: values.tiles === true, outline: values.outline === true, hits: values.hits === true, ratio: ratioOption(values.ratio), scene: sceneOption(values.scene) };

  const sketchPath = resolve(sketchArg);
  if (values["no-typecheck"] !== true) {
    const typeErrors = await checkSketchTypes([sketchPath]);
    if (typeErrors.length > 0) {
      reportTypeErrors(typeErrors, { sketchArg, outDir });
      return;
    }
  }
  registerSketchImports();
  const imported: Record<string, unknown> = await import(pathToFileURL(sketchPath).href);

  const module = toTeaModule(imported);
  const { events, today: recorded } = eventsPath === undefined ? { events: [], today: undefined } : parseTeaScript(readEventsJson(resolve(eventsPath)), module.params);
  const today = runToday({ date, recorded });
  for (const warning of undeclaredKeyEvents(events, module.keys)) console.error(`warning: ${warning}`);
  // The run captures the console for its transcript; progress goes straight to stderr.
  const progress = (line: string): void => void process.stderr.write(`${line}\n`);
  finishRun(await teaRun({ module, events, today, progress, ...common }), { sketchPath, eventsPath, outDir, note: values.note });
}

/** Report the run, and save a checkpoint when DAPPLE_CHECKPOINTS names a directory. */
function finishRun(result: RunResult, made: { sketchPath: string; eventsPath: string | undefined; outDir: string; note: string | undefined }): void {
  if (reportRun(result, { out: (line) => console.log(line), err: (line) => console.error(line) }) === 1) process.exitCode = 1;
  const dir = process.env[CHECKPOINT_ENV];
  if (dir === undefined || dir === "") return;
  const events = made.eventsPath === undefined ? undefined : resolve(made.eventsPath);
  const saved = saveCheckpoint(resolve(dir), { ...made, eventsPath: events, args: process.argv.slice(2), errors: [...result.errors, ...result.errorLines] });
  console.log(`checkpoint ${saved}`);
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
