import { svgCommand } from "./svg.js";
import { readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { loadImage, Canvas } from "@napi-rs/canvas";
import { pathToFileURL } from "node:url";
import { withRunOutput } from "../run-output.js";
import { CliError } from "../errors.js";
import { checkExamples } from "../examples-check.js";
import type { ExampleCheckResult } from "../examples-check.js";
import type { RunResult } from "../recorder/tick-recorder.js";
import { readManifest, momentRun } from "../moments.js";
import { toTeaModule } from "../tea-load.js";
import { parseTeaScript, clockOptions } from "../inputs-file.js";
import { runPrepared } from "../tea-runtime/runner.js";
import { cropName, encodeZoomPng, parseZoom } from "../recorder/zoom.js";
import { dateOption, paramOptions, parseCommand } from "./args.js";
import { COMMANDS, helpRequest, invocation, isCommand, pageNote } from "../help.js";
import { agentSetup } from "./agent-setup.js";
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

function readInputsJson(path: string): unknown {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (e) {
    void e;
    throw new CliError({ detail: `cannot read inputs file: ${path}` });
  }
  try {
    return JSON.parse(text);
  } catch (e) {
    void e;
    throw new CliError({ detail: `inputs file is not valid JSON: ${path}` });
  }
}

function reportExamplesResult(result: ExampleCheckResult): void {
  for (const entry of result.entries) {
    console.log(`${entry.ok ? "PASS" : "FAIL"}  ${entry.name} — ${entry.detail}`);
  }
  if (!result.ok) process.exitCode = 1;
}

/**
 * A figure that fails its type check does not run: its errors go to stderr and
 * to the transcript, in an emptied `--out` as a run would leave it, and the
 * exit code is 1.
 */
function reportTypeErrors(errors: readonly SketchTypeError[], at: { sketchArg: string; outDir: string }): void {
  const lines = errors.map((e) => formatSketchTypeError(e, process.cwd()));
  for (const line of lines) console.error(line);
  const transcript = join(at.outDir, "transcript.md");
  const count = errors.length === 1 ? "1 type error" : `${errors.length} type errors`;
  writeFileSync(transcript, [
    `# ${at.sketchArg}: not run, ${count}`,
    "",
    "`dapple run` type-checks the figure, the files it imports, and its exports against the figure contract before it runs. Fix these errors, or pass `--no-typecheck` to run it anyway.",
    "",
    "```",
    ...lines,
    "```",
    "",
  ].join("\n"));
  console.log(`${transcript} — not run, ${count}`);
  process.exitCode = 1;
}

/** `cli zoom <image.png> <spec>...`: write enlarged crops of an existing image beside it. */
async function zoomFile(args: readonly string[]): Promise<void> {
  const [file, ...specs] = args;
  if (file === undefined || specs.length === 0) {
    throw new CliError({ detail: `usage: ${COMMANDS.zoom.usage}` });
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

/** `cli animate <dir>`: the run's snapshots as one animated WebP (docs/pixel-art.md). */
async function animateDir(...args: [dir: string | undefined, values: { out?: string; scale?: string; nearest?: boolean; fps?: string; quality?: string }]): Promise<void> {
  const [dir, values] = args;
  if (dir === undefined) throw new CliError({ detail: `usage: ${COMMANDS.animate.usage}` });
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

/** `cli sheet <dir>`: snapshots for chosen ticks side by side in one PNG (docs/animation-principles.md). */
async function sheetDir(...args: [dir: string | undefined, values: { out?: string; scale?: string; ticks?: string; inputs?: string; count?: string; crop?: string }]): Promise<void> {
  const [dir, values] = args;
  if (dir === undefined) throw new CliError({ detail: `usage: ${COMMANDS.sheet.usage}` });
  const { borrowedNote, parseCrop, parseTickList, sheet } = await import("../animation/sheet.js");
  const r = await sheet({
    dir: resolve(dir),
    out: resolve(values.out ?? join(dir, "sheet.png")),
    inputs: values.inputs === undefined ? undefined : parseTickList(values.inputs, true),
    ticks: values.ticks === undefined ? undefined : parseTickList(values.ticks),
    count: values.count === undefined ? undefined : Number(values.count),
    crop: values.crop === undefined ? undefined : parseCrop(values.crop),
    scale: values.scale === undefined ? undefined : Number(values.scale),
  });
  console.log(`${r.out} — ${r.width}x${r.height}, positions ${r.cells.map((c) => (c.capture === c.tick ? c.tick : `${c.tick}←${c.capture}`)).join(" ")}`);
  const note = borrowedNote(r.cells, values.inputs !== undefined);
  if (note !== undefined) console.log(`note: ${note}`);
}

/** `cli partmap <image> <map> --labels <file>`: a part map read into piece PNGs, outlines and a rig (docs/references.md). */
async function partmapFiles(...args: [positionals: readonly string[], values: { labels?: string; out?: string; tolerance?: string; "min-area"?: string }]): Promise<void> {
  const [[image, map], values] = [args[0], args[1]];
  if (image === undefined || map === undefined || values.labels === undefined) {
    throw new CliError({ detail: `usage: ${COMMANDS.partmap.usage}` });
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

/** `cli raster <file.svg>…`: each SVG drawn by headless Chrome as a PNG beside it. */
async function rasterFiles(...[files, ratio]: [files: readonly string[], ratio: string | undefined]): Promise<void> {
  if (files.length === 0) throw new CliError({ detail: `usage: ${COMMANDS.raster.usage}` });
  const { rasterSvgs } = await import("../../svg/raster.js");
  for (const r of await rasterSvgs(files.map((f) => resolve(f)), ratioOption(ratio))) console.log(`${r.file} (${Math.round(r.ms)} ms)`);
}

/** The commands that work on image files a run wrote (`zoom`, `animate`, `sheet`, `partmap`, `raster`); false for any other command. */
async function imageCommand(...args: [command: string | undefined, parsed: { positionals: string[]; values: Parameters<typeof animateDir>[1] & Parameters<typeof sheetDir>[1] & Parameters<typeof partmapFiles>[1] & { ratio?: string } }]): Promise<boolean> {
  const [command, parsed] = args;
  if (command === "zoom") await zoomFile(parsed.positionals.slice(1));
  else if (command === "animate") await animateDir(parsed.positionals[1], parsed.values);
  else if (command === "sheet") await sheetDir(parsed.positionals[1], parsed.values);
  else if (command === "partmap") await partmapFiles(parsed.positionals.slice(1), parsed.values);
  else if (command === "raster") await rasterFiles(parsed.positionals.slice(1), parsed.values.ratio);
  else return false;
  return true;
}

/** Print the help `argv` asks for and return true; refuse a command the help table does not name. */
function answeredHelp(argv: readonly string[]): boolean {
  const help = helpRequest(argv);
  if (help !== undefined) {
    console.log(help);
    return true;
  }
  if (!isCommand(argv[0])) throw new CliError({ detail: `unknown command "${argv[0] ?? ""}"; ${invocation} --help lists the commands` });
  return false;
}

async function main(): Promise<void> {
  if (answeredHelp(process.argv.slice(2))) return;
  if (process.argv[2] === "agent-setup") {
    console.log(agentSetup(process.argv.slice(3)));
    return;
  }
  if (process.argv[2] === "perf") {
    const { perfCli } = await import("../perf/args.js");
    await perfCli(process.argv.slice(3));
    return;
  }
  const parsed = parseCommand();
  const command = parsed.positionals[0];
  if (command === "svg") return svgCommand(parsed, runSketch);
  if (command === "manifest") {
    const sketch = parsed.positionals[1];
    if (!sketch) throw new CliError({ detail: COMMANDS.manifest.usage });
    const { figureManifest } = await import("../manifest.js");
    if (parsed.values.out !== undefined) throw new CliError({ detail: "manifest writes dapple.json in the figure directory" });
    console.log(await figureManifest(resolve(sketch, "figure.ts"), parsed.values));
    return;
  }
  if (command === "examples") {
    const sub = parsed.positionals[1];
    if (sub !== "check") {
      throw new CliError({ detail: `unknown examples subcommand "${sub ?? ""}"; usage: ${COMMANDS.examples.usage}` });
    }
    reportExamplesResult(await checkExamples());
    return;
  }
  if (command === "diff") {
    const [before, after] = parsed.positionals.slice(1);
    if (before === undefined || after === undefined) {
      throw new CliError({ detail: `usage: ${COMMANDS.diff.usage}` });
    }
    const outDir = resolve(parsed.values.out ?? "diff");
    const { stats } = await writeDiff(resolve(before), { after: resolve(after), outDir });
    console.log(`${outDir} — ${statsLine(stats)}`);
    return;
  }
  if (command === "checkpoints") {
    const dir = parsed.positionals[1];
    if (dir === undefined) throw new CliError({ detail: `usage: ${COMMANDS.checkpoints.usage}` });
    const out = resolve(parsed.values.out ?? join(dir, "index.html"));
    writeFileSync(out, await checkpointPage(resolve(dir), parsed.values.title ?? "How this drawing was made"));
    console.log(out);
    return;
  }
  if (command === "page") {
    const { buildLivePage } = await import("../../browser/page-build.js");
    const built = await buildLivePage({ sketches: parsed.positionals.slice(1), name: parsed.values.name, out: parsed.values.out });
    console.error(`Note for ${built.file}: ${pageNote}`);
    console.log(built.url === undefined ? built.file : `${built.file}\n${built.url}`);
    return;
  }
  if (await imageCommand(command, parsed)) return;
  const sketchArg = parsed.positionals[1];
  if (command !== "run") throw new CliError({ detail: `"${String(command)}" is in the help table but has no handler` });
  const outDir = resolve(parsed.values.out ?? "out");
  await withRunOutput({ outDir, sketchPath: sketchArg, inputsPath: parsed.values.inputs }, () => runSketch({ sketchArg, outDir, values: parsed.values }));
}

async function runSketch({ sketchArg, outDir, values, svgFile }: { svgFile?: string; sketchArg: string | undefined; outDir: string; values: ReturnType<typeof parseCommand>["values"] }): Promise<void> {
  if (sketchArg === undefined) {
    throw new CliError({ detail: `missing <figure-dir>; usage: ${COMMANDS.run.usage}` });
  }
  const horizon = values.ticks === undefined ? {} : { ticks: intOption({ value: values.ticks, fallback: 120, name: "ticks" }) };
  const audio = values["input-ms"] === undefined ? {} : { inputMs: intOption({ value: values["input-ms"], fallback: 1000, name: "input-ms" }) };
  const restLimit = intOption({ value: values["rest-limit"], fallback: 36000, name: "rest-limit" });
  const seed = intOption({ value: values.seed, fallback: 42, name: "seed" });
  const date = dateOption(values.date);
  const tickRate = intOption({ value: values["tick-rate"], fallback: 60, name: "tick-rate" });
  const every = intOption({ value: values.every, fallback: 30, name: "every" });
  const inputsPath = values.inputs;
  const zooms = (values.zoom ?? []).map((spec) => parseZoom(spec));
  const common = { sketchPath: sketchArg, outDir, ...horizon, ...audio, restLimit, seed, tickRate, every, inputsPath, zooms, timing: values.timing === true, tiles: values.tiles === true, outline: values.outline === true, svg: values.svg === true, detail: values.detail === true, hits: values.hits === true, ratio: ratioOption(values.ratio), scene: sceneOption(values.scene), sceneLines: values["no-scene-lines"] !== true };

  const sketchPath = resolve(sketchArg, "figure.ts");
  const manifest = readManifest(sketchArg);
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
  if (values.moment !== undefined && [values.inputs, values.ticks, values.date, values.clock, values.zone, values.seed, values["tick-rate"]].some(v => v !== undefined)) {
    throw new CliError({ detail: "--moment supplies the inputs, ticks, clock, seed and tick rate (--param may change its starting params)" });
  }
  const script = parseTeaScript(inputsPath === undefined ? [] : readInputsJson(resolve(inputsPath)), module.params);
  const recipe = values.moment === undefined
    ? { inputs: script.inputs, ...clockOptions({ date, instant: values.clock, zone: values.zone }, script), reducedMotion: script.reducedMotion ?? false, inputsPath }
    : momentRun(sketchArg, { module, manifest, name: values.moment });
  const params = paramOptions(values.param, module.params);
  const initialParams = { ...("initialParams" in recipe ? recipe.initialParams : {}), ...params };
  const options = { module, ...common, ...recipe, ...(Object.keys(initialParams).length > 0 && { initialParams }), svgMetadata: manifest };
  if (svgFile !== undefined) {
    const { renderSvg } = await import("../scene/svg-check.js");
    const result = await renderSvg(options, values.moment === undefined);
    for (const message of result.unsupported) console.warn(message);
    writeFileSync(svgFile, result.text);
    console.log(svgFile);
    return;
  }
  // The run captures the console for its transcript; progress goes straight to stderr.
  const progress = (line: string): void => void process.stderr.write(`${line}\n`);
  finishRun(await runPrepared({ ...options, progress }), { sketchPath, inputsPath: recipe.inputsPath, outDir, note: values.note });
}

/** Report the run, and save a checkpoint when DAPPLE_CHECKPOINTS names a directory. */
function finishRun(result: RunResult, made: { sketchPath: string; inputsPath: string | undefined; outDir: string; note: string | undefined }): void {
  if (reportRun(result, { out: (line) => console.log(line), err: (line) => console.error(line) }) === 1) process.exitCode = 1;
  const dir = process.env[CHECKPOINT_ENV];
  if (dir === undefined || dir === "") return;
  const inputs = made.inputsPath === undefined ? undefined : resolve(made.inputsPath);
  const saved = saveCheckpoint(resolve(dir), { ...made, inputsPath: inputs, args: process.argv.slice(2), errors: [...result.errors, ...result.errorLines] });
  console.log(`checkpoint ${saved}`);
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
