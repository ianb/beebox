/**
 * `bbx figure`: commands for figure cards. `run` renders dapple figures
 * headlessly (see run.ts); `run-one` is its internal child.
 */
import { Command } from "commander";
import { requireBoxRoot } from "../../../lib/paths/core.js";
import { errorMessage } from "../../../shared/error-guards.js";
import { figureDiff } from "./diff.js";
import { pointResult, readFigureState, replayTimeout } from "./state-file.js";
import { admissionRefusal, checkDate, checkSharedCode, FigureRunError, listDappleFigures, prepareFigureJob, runFigureJob, type FigureRunResult, type FigureSnapshot, type SharedTypeErrors } from "./run.js";

const DEFAULT_TIMEOUT_MS = 60_000;
/** Options `--at` refuses: its file holds what they would set. */
const AT_EXCLUDES = ["inputs", "ticks", "date", "every"] as const;

/**
 * Run `runCard` over each target in order. A SIGTERM, SIGINT or SIGHUP cancels
 * the command: the card in progress is stopped by its own signal handler (in
 * `runFigureJob`) or, if it is still preparing, does not start its render;
 * no later card starts, and the signal is returned.
 */
export async function runCardsUntilSignal(targets: string[], runCard: (card: string, cancelled: () => boolean) => Promise<FigureRunResult>): Promise<{ results: FigureRunResult[]; signal?: NodeJS.Signals }> {
  let received: NodeJS.Signals | undefined;
  const handlers = (["SIGTERM", "SIGINT", "SIGHUP"] as const).map((signal) => {
    const handler = (): void => {
      received ??= signal;
    };
    process.on(signal, handler);
    return { signal, handler };
  });
  const results: FigureRunResult[] = [];
  try {
    for (const card of targets) {
      if (received !== undefined) break;
      results.push(await runCard(card, () => received !== undefined));
    }
  } finally {
    for (const { signal, handler } of handlers) process.off(signal, handler);
  }
  return { results, ...(received === undefined ? {} : { signal: received }) };
}

/** A positive whole number from `--<flag>`, or an error naming the flag. */
function count(flag: string, value: string): number {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 1) throw new FigureRunError({ detail: `--${flag} takes a whole number of at least 1 (got ${JSON.stringify(value)})` });
  return n;
}

/** `k=v` pairs from repeated `--params`. */
function collectParam(value: string, previous: Record<string, string>): Record<string, string> {
  const eq = value.indexOf("=");
  if (eq <= 0) throw new FigureRunError({ detail: `--params takes name=value (got ${JSON.stringify(value)})` });
  return { ...previous, [value.slice(0, eq)]: value.slice(eq + 1) };
}

/**
 * `--scene` alone is every capture; `--scene first` only the first.
 * Commander gives an optional option value the next word, so a word other than
 * "first" after `--scene` is a card path.
 */
function sceneOption(value: string | true | undefined, cards: string[]): { scene: boolean | "first"; cards: string[] } {
  if (value === undefined) return { scene: false, cards };
  if (value === true) return { scene: true, cards };
  if (value === "first") return { scene: "first", cards };
  return { scene: true, cards: [value, ...cards] };
}

/**
 * The run's captures, one line each: its tick (`unit` "input" for a figure with no time, whose captures are input
 * positions), labels as written, and the image path (`report`).
 */
export function snapshotLines(snapshots: readonly FigureSnapshot[], unit: "tick" | "input"): string[] {
  if (snapshots.length === 0) return ["no image captured"];
  const what = (s: FigureSnapshot): string => (s.fallback === true ? "(last image; no snapshot ran)" : s.labels.length === 0 ? "(no label)" : s.labels.map((l) => JSON.stringify(l)).join(", "));
  const at = (s: FigureSnapshot): string => `${unit} ${String(s.tick)}`;
  const atWidth = Math.max(...snapshots.map((s) => at(s).length));
  const whatWidth = Math.max(...snapshots.map((s) => what(s).length));
  return snapshots.map((s) => {
    const since = s.unchanged ? snapshots.find((o) => o.file === s.file && !o.unchanged) : undefined;
    const note = since === undefined ? (s.unchanged ? " (unchanged)" : "") : ` (unchanged since ${at(since)})`;
    return `${at(s).padEnd(atWidth)}  ${what(s).padEnd(whatWidth)}  ${s.file}${note}`;
  });
}

/** What the run went through: inputs for a figure with no time, else ticks. */
function runLength(result: FigureRunResult): string | undefined {
  if (result.inputsRun !== undefined) return `${String(result.inputsRun)} inputs`;
  return result.ticksRun === undefined ? undefined : `${String(result.ticksRun)} ticks`;
}

/** The summary's figures after the card: ticks or inputs and images, elapsed time, the render child's peak. */
function counts(result: FigureRunResult): string {
  const length = runLength(result);
  const parts = [
    ...(length === undefined ? [] : [`${length}, ${String(result.imageCount ?? 0)} images`]),
    ...(result.elapsedSeconds === undefined ? [] : [`${result.elapsedSeconds.toFixed(1)} s elapsed`]),
    ...(result.peak === undefined ? [] : [`render child peak RSS ${(result.peak.bytes / 1024 ** 3).toFixed(2)} GB${result.peak.source === "sampled" ? " (sampled)" : ""}`]),
  ];
  return parts.length === 0 ? "" : ` — ${parts.join(", ")}`;
}

function report(result: FigureRunResult): void {
  const write = result.ok ? (s: string): boolean => process.stdout.write(s) : (s: string): boolean => process.stderr.write(s);
  write(`${result.ok ? "✓" : "✗"} ${result.card}${counts(result)}\n`);
  if (result.transcript !== undefined) write(`    transcript: ${result.transcript}\n`);
  if (result.transcript !== undefined) for (const line of snapshotLines(result.snapshots ?? [], result.inputsRun === undefined ? "tick" : "input")) write(`    ${line}\n`);
  // A type check's error has one line per compiler error: indent them under it.
  for (const error of result.errors) write(`    error: ${error.replaceAll("\n", "\n      ")}\n`);
  for (const warning of result.warnings) write(`    warning: ${warning}\n`);
  for (const note of result.notes ?? []) write(`    note: ${note}\n`);
}

/**
 * Each shared file's type errors once, with the figures that import it, in
 * first-seen order. Each figure is its own program, so one file can get
 * different errors per figure: the distinct lines are merged.
 */
export function sharedTypeErrors(results: readonly FigureRunResult[]): Array<SharedTypeErrors[number] & { figures: string[] }> {
  const byFile = new Map<string, { file: string; lines: string[]; figures: string[] }>();
  for (const result of results) {
    for (const { file, lines } of result.shared ?? []) {
      const seen = byFile.get(file);
      if (seen === undefined) byFile.set(file, { file, lines: [...lines], figures: [result.card] });
      else {
        seen.figures.push(result.card);
        for (const line of lines) if (!seen.lines.includes(line)) seen.lines.push(line);
      }
    }
  }
  return [...byFile.values()];
}

function reportShared(shared: ReturnType<typeof sharedTypeErrors>): void {
  if (shared.length === 0) return;
  process.stderr.write("Type errors in files the figures import (each stops every figure that imports it):\n");
  for (const { file, lines, figures } of shared) {
    process.stderr.write(`  ${file} — imported by ${String(figures.length)} failing figure(s)\n`);
    for (const line of lines) process.stderr.write(`    ${line.replaceAll("\n", "\n      ")}\n`);
  }
}

/** `--lib`: type-check `src/lib/` on its own and run no figure. */
async function runLibCheck(boxRoot: string, json: boolean): Promise<boolean> {
  const { files, errors } = await checkSharedCode(boxRoot);
  if (json) process.stdout.write(`${JSON.stringify({ ok: errors.length === 0, files, errors })}\n`);
  else {
    for (const error of errors) process.stderr.write(`${error}\n`);
    process.stdout.write(`src/lib: ${String(files)} file(s), ${String(errors.length)} type error(s)\n`);
  }
  return errors.length === 0;
}

const figureRunCommand = new Command("run")
  .description("Render dapple figures headlessly: a transcript (logs, input verdicts, warnings) and an image of each snapshot (one identical to the capture before it reuses that PNG) under _tmp/figure-run/ (or --out). With no card, every dapple figure in the box; exit non-zero on any error")
  .argument("[cards...]", "Figure card paths (box-relative)")
  .option("--at <file>", "Render the state a person selected a point in (the render attribute of a <user-selection>), with the point ringed. The file names the card")
  .option("--inputs <file>", "Inputs file (attach/… or a box path); default: inputs.json beside the entry, if present")
  .option("--ticks <n>", "Ticks to run, for a figure with time (default: dapple's, by the figure's accepts.time)")
  .option("--every <n>", "Also capture every Nth tick (default: off)")
  .option("--capture-inputs", "Also capture the first and last images, and each input, param change and log line (default: only snapshots)")
  .option("--out <dir>", "Keep this run's output in a new folder under _tmp/ (box-relative, e.g. _tmp/cmp/legend-before); refused if it exists. One card only")
  .option("--manifest", "Write the generated fields of dapple.json beside the entry (accepts, size, images, …) from this run's figure; keep its other fields. One card only")
  .option("--date <YYYY-MM-DD>", "The date the figure reads as u.clock.date, for an inputs file with no clock-start line (default: 2026-01-01)")
  .option("--params <name=value>", "Start a declared param at this value (repeatable)", collectParam, {})
  .option("--scene [first]", "Write each capture's drawing as an outline into the transcript (first: only the first capture's)")
  .option("--timeout <ms>", `Stop a run after this long (default: ${String(DEFAULT_TIMEOUT_MS)}, or longer for a long --at replay)`)
  .option("--lib", "Only type-check the box's shared code (the .ts files under src/lib/) as figure imports are checked; run no figure")
  .option("--json", "Emit { ok, figures: [...], shared: [...] }")
  .action(async (cards: string[], options: { at?: string; inputs?: string; ticks?: string; date?: string; every?: string; captureInputs?: boolean; out?: string; manifest?: boolean; params: Record<string, string>; scene?: string | true; timeout?: string; lib?: boolean; json?: boolean }) => {
    try {
      const boxRoot = await requireBoxRoot();
      if (options.lib === true) {
        if (cards.length > 0) throw new FigureRunError({ detail: "--lib takes no card" });
        process.exitCode = (await runLibCheck(boxRoot, options.json === true)) ? 0 : 1;
        return;
      }
      if (options.date !== undefined) checkDate(options.date);
      const { scene, cards: named } = sceneOption(options.scene, cards);
      if (options.at !== undefined && (named.length > 0 || Object.keys(options.params).length > 0 || AT_EXCLUDES.some((name) => options[name] !== undefined))) {
        throw new FigureRunError({ detail: "--at takes the card, inputs, ticks, date and params from its file: give it no card and none of --inputs, --ticks, --date, --every, --params" });
      }
      const state = options.at === undefined ? undefined : await readFigureState(boxRoot, options.at);
      const cardsGiven = state === undefined ? named : [state.card.replace(/^\/+/u, "")];
      const targets = cardsGiven.length > 0 ? cardsGiven : await listDappleFigures(boxRoot);
      if (options.inputs !== undefined && targets.length !== 1) throw new FigureRunError({ detail: "--inputs needs exactly one card" });
      if (options.out !== undefined && targets.length !== 1) throw new FigureRunError({ detail: "--out needs exactly one card" });
      if (options.manifest === true && targets.length !== 1) throw new FigureRunError({ detail: "--manifest needs exactly one card" });
      const timeoutMs = Number(options.timeout) > 0 ? Number(options.timeout) : replayTimeout(state, DEFAULT_TIMEOUT_MS);
      const { results, signal } = await runCardsUntilSignal(targets, async (card, cancelled) => {
        const started = performance.now();
        const elapsed = (): { elapsedSeconds: number } => ({ elapsedSeconds: (performance.now() - started) / 1000 });
        try {
          // Before preparation: preparing clears the card's last output, which a refused run keeps.
          const refusal = admissionRefusal();
          if (refusal !== null) throw new FigureRunError({ detail: refusal });
          const { cardRel, job } = await prepareFigureJob({
            boxRoot,
            card,
            ...(options.inputs === undefined ? {} : { inputs: options.inputs }),
            ...(options.ticks === undefined ? {} : { ticks: count("ticks", options.ticks) }),
            ...(options.every === undefined ? {} : { every: count("every", options.every) }),
            ...(options.date === undefined ? {} : { date: options.date }),
            ...(options.captureInputs === true ? { captureInputs: true } : {}),
            ...(options.out === undefined ? {} : { out: options.out }),
            ...(options.manifest === true ? { manifest: true } : {}),
            scene,
            params: options.params,
            ...(state === undefined ? {} : { state }),
          });
          const result = { ...(await runFigureJob({ boxRoot, cardRel, job, timeoutMs, cancelled })), ...elapsed() };
          return state === undefined ? result : pointResult(result, state);
        } catch (error) {
          const shared = error instanceof FigureRunError && error.shared.length > 0 ? { shared: error.shared } : {};
          return { card, ok: false, errors: [errorMessage(error)], warnings: [], ...shared, ...elapsed() };
        }
      });
      const ok = signal === undefined && results.every((r) => r.ok);
      const shared = sharedTypeErrors(results);
      if (options.json === true) process.stdout.write(`${JSON.stringify({ ok, figures: results.map(({ shared: _s, ...r }) => r), shared })}\n`);
      else {
        for (const result of results) report(result);
        reportShared(shared);
        process.stdout.write(`${String(results.length)} figure(s), ${String(results.filter((r) => !r.ok).length)} failing\n`);
      }
      process.exitCode = ok ? 0 : 1;
    } catch (error) {
      process.stderr.write(`Error: ${errorMessage(error)}\n`);
      process.exitCode = 1;
    } finally {
      await (await import("esbuild")).stop();
    }
  });

const figureRunOneCommand = new Command("run-one")
  .description("Internal: run one prepared figure job for `figure run`")
  .argument("<job>", "Job file written by `figure run`")
  .action(async (jobFile: string) => {
    const { runFigureOne } = await import("./run-one.js");
    await runFigureOne(jobFile);
  });

const figureDiffCommand = new Command("diff")
  .description("Compare two kept runs (bbx figure run --out) snapshot by snapshot, matched by label: each pair is pixel-identical or gets diff views (side by side, highlight, crops of each change) under _tmp/figure-diff/, replaced by each diff. Exit non-zero when no label matches")
  .argument("<before>", "The earlier run's --out folder, box-relative (e.g. _tmp/cmp/legend-before)")
  .argument("<after>", "The later run's --out folder")
  .option("--json", "Print the result as JSON")
  .action(async (...[before, after, options]: [string, string, { json?: boolean }]) => {
    try {
      const result = await figureDiff({ boxRoot: await requireBoxRoot(), before, after });
      const ok = result.pairs.length > 0;
      if (options.json === true) process.stdout.write(`${JSON.stringify({ ok, ...result })}\n`);
      else {
        const same = result.pairs.filter((p) => p.kind === "identical").length;
        process.stdout.write(`${ok ? "✓" : "✗"} ${String(result.pairs.length)} snapshot(s) matched by label: ${String(same)} pixel-identical, ${String(result.pairs.length - same)} changed\n`);
        const width = Math.max(0, ...result.pairs.map((p) => JSON.stringify(p.label).length));
        for (const p of result.pairs) process.stdout.write(`    ${JSON.stringify(p.label).padEnd(width)}  ${p.kind === "identical" ? "pixel-identical" : `${p.line}  ${p.views}/`}\n`);
        for (const u of result.unmatched) process.stdout.write(`    not compared: ${u}\n`);
        if (!ok) process.stdout.write("no snapshot label is in both runs: the comparison is incomplete\n");
      }
      process.exitCode = ok ? 0 : 1;
    } catch (error) {
      process.stderr.write(`Error: ${errorMessage(error)}\n`);
      process.exitCode = 1;
    }
  });

export const figureCommand = new Command("figure")
  .description("Figure cards: render dapple figures headlessly, and compare two runs")
  .addCommand(figureRunCommand)
  .addCommand(figureDiffCommand)
  .addCommand(figureRunOneCommand, { hidden: true });
