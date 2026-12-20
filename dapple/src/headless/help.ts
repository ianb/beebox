// `cli --help` and `cli <command> --help`: every command's usage line, what
// it does and its options, in one table. main.ts dispatches only commands
// named here, and test/headless/help.test.ts runs `--help` on each, so a
// command cannot ship without its help.

export interface CommandHelp {
  usage: string;
  summary: string;
  options: readonly (readonly [flag: string, text: string])[];
}

const CLOCK_FLAGS = [
  ["--clock <instant>", "freeze wall time at an ISO instant with Z or a numeric offset (default 2026-01-01T00:00:00Z)"],
  ["--zone <name>", "IANA time zone for wall time (default UTC)"],
  ["--date <YYYY-MM-DD>", "UTC midnight shorthand, used alone"],
] as const;

// pnpm runs the checkout script directly. The installed bin loads it from bin/dapple.js.
export const invocation = process.argv[1]?.replaceAll("\\", "/").endsWith("/headless/cli/main.ts") ? "pnpm cli" : "dapple";
export const pageNote = "Page controls and diagnostics can make the document taller than the viewport. For a fixed-size page, use mountFigure in your own layout (docs/embed-html.md#mountfigure).";

export const COMMANDS = {
  "agent-setup": {
    usage: `${invocation} agent-setup [--apply agents|--apply skill [--copy]]`,
    summary: "Show how to point future agents at the installed drawing docs (for-agents/README.md).",
    options: [
      ["--apply agents|skill", "append the paragraph to AGENTS.md or link the skill in .claude/skills and .agents/skills"],
      ["--copy", "with --apply skill, copy the folder to both locations. Copies will not update with the package."],
    ],
  },
  manifest: {
    usage: `${invocation} manifest <figure-dir> [--check]`,
    summary: "Write the `accepts` declaration and revision to dapple.json, preserving authored fields.",
    options: [["--check", "check generated fields and render every moment on each checked renderer"]],
  },
  svg: {
    usage: `${invocation} svg <figure-dir> [--moment <name>] [--out file.svg]`,
    summary: "Export the initial drawing or a named moment as SVG without opening a GPU.",
    options: [
      ["--moment <name>", "replay a named moment from dapple.json"],
      ["--out <file.svg>", "destination (default <figure-name>.svg in the current directory)"],
      ["--no-typecheck", "skip the figure type check"],
    ],
  },
  run: {
    usage: `${invocation} run <figure-dir> [options]`,
    summary: "Render a figure headless: writes transcript.md (position-tagged log lines with snapshot PNGs inline) and the snapshots to --out. Type-checks the figure first.",
    options: [
      ["--out <dir>", "where to write (default out); emptied first"],
      ["--moment <name>", "replay a named moment from dapple.json"],
      ["--inputs <file.json>", "pointer, mousepath, keys, wheel, pinch, HTML, params, buttons, snapshots, motion and clock changes (USING.md#inputs-file)"],
      ["--ticks <N>", "runs ticks 0 through N−1. Omit for no time, rest on request, or 120 ticks for always"],
      ["--rest-limit <n>", "maximum deliveries per wait for rest (default 36000)"],
      ["--input-ms <n>", "untimed audio spacing between inputs in milliseconds (default 1000)"],
      ["--tick-rate <n>", "ticks per second of simulated time (default 60)"],
      ["--every <n>", "capture every nth tick (default 30, 0 disables periodic capture); logs, inputs and snapshots also capture"],
      ["--seed <n>", "random seed (default 42)"],
      ["--param <name=value>", "a starting param value, before init (repeatable); with --moment it replaces that param of the moment's"],
      ...CLOCK_FLAGS,
      ["--zoom <x,y,w,h[@scale]>", "also write an enlarged crop of that region beside each snapshot (repeatable, whole canvas pixels, scale 1–16, default 3, max side 2400)"],
      ["--ratio <r>", "pixel density (default 1)"],
      ["--timing", "render every drawing and add timing and work counters (docs/perf.md#performance)"],
      ["--tiles", "disable triangle reuse to compare drawing symbols from saved pixels (docs/perf.md#performance)"],
      ["--outline", "draw symbol, clip and debugBox outlines over each snapshot"],
      ["--svg", "also write each snapshot as SVG from the same drawing and list unsupported features (docs/svg.md). Timed runs use tick-NNNN.svg, untimed runs use input-NNNN[-label].svg with an optional slug from the first snapshot label"],
      ["--hits", "draw where a click at each point would land (docs/input-hits.md#seeing-hit-areas)"],
      ["--detail", "report where each snapshot's drawing is spent: shapes drawn by the figure line that drew them (symbols counted per use), with how many are off the canvas or under 1 and 3 device px; then symbols by key (docs/perf.md#seeing-what-you-made)"],
      ["--scene [first]", "write each snapshot's drawing as an outline, each node ending with @file:line of its figure call (first: only the first, docs/perf.md#seeing-what-you-made)"],
      ["--no-scene-lines", "with --scene, leave out the @file:line, so a diff of two outlines shows only changed drawing"],
      ["--note <text>", "with DAPPLE_CHECKPOINTS set, the checkpoint's note"],
      ["--no-typecheck", "skip the type check"],
    ],
  },
  page: {
    usage: `${invocation} page <figure-dir>… [--name n] [--out file.html]`,
    summary: "Build one self-contained HTML page that runs the figures live, with their controls, frames per second and symbol costs. " + pageNote,
    options: [
      ["--out <file.html>", "default dapple-pages/<name>.html under the working directory, or dev/dapple-pages/ in Bee Box"],
      ["--name <n>", "the page's name (letters, digits, - or _)"],
    ],
  },
  sheet: {
    usage: `${invocation} sheet <run-out-dir> [--ticks 0,24,48 | --inputs 0,1,2 | --count N] [--crop x,y,w,h] [--scale S] [--out sheet.png]`,
    summary: "Lay snapshots side by side in one PNG, labeled by tick or untimed input position. See docs/animation-principles.md#review.",
    options: [
      ["--inputs <list>", "untimed input positions, comma-separated (0 is initial)"],
      ["--ticks <list>", "the ticks to show, comma-separated"],
      ["--count <n>", "select evenly spaced positions (default: every snapshot of an untimed run or of a timed run with at most 12, else 8 ticks)"],
      ["--crop <x,y,w,h>", "show the same region of each snapshot in PNG pixels"],
      ["--scale <s>", "scale each cell"],
      ["--out <file.png>", "where to write (default <run-out-dir>/sheet.png)"],
    ],
  },
  zoom: {
    usage: `${invocation} zoom <image.png> <x,y,w,h[@scale]>…`,
    summary: "Write an enlarged, nearest-pixel crop of each region of an image you already have, beside it. Whole PNG pixels, scale 1–16 (default 3), max side 2400.",
    options: [],
  },
  animate: {
    usage: `${invocation} animate <run-out-dir> [--out anim.webp] [--scale N] [--nearest] [--fps N] [--quality 1-100]`,
    summary: "Make a run's snapshots into one looping animated WebP. Render with --ticks <loop length> --every 1 first. For untimed captures give --fps. See docs/pixel-art.md#exporting-an-animation.",
    options: [
      ["--out <file.webp>", "where to write"],
      ["--scale <n>", "enlarge"],
      ["--nearest", "enlarge with hard pixels (whole-number scales)"],
      ["--fps <n>", "playback rate"],
      ["--quality <1-100>", "100 (the default) is lossless"],
    ],
  },
  diff: {
    usage: `${invocation} diff <before.png> <after.png> [--out dir]`,
    summary: "Show what changed between two images: a highlight image, enlarged crops of each changed region, a side-by-side view and pixel counts.",
    options: [["--out <dir>", "where to write (default diff)"]],
  },
  raster: {
    usage: `${invocation} raster <file.svg>… [--ratio r]`,
    summary: "Draw SVG files in headless Chrome, each as a PNG beside it (tick-0030.svg.png), to compare a run's --svg snapshots with its GPU snapshots using dapple diff.",
    options: [["--ratio <r>", "pixel density, as the run's --ratio (default 1)"]],
  },
  checkpoints: {
    usage: `${invocation} checkpoints <dir> [--out page.html] [--title text]`,
    summary: "Turn the checkpoints saved with DAPPLE_CHECKPOINTS into one page with a slider: each render's image, note, changed lines and source.",
    options: [
      ["--out <file.html>", "where to write (default <dir>/index.html)"],
      ["--title <text>", "the page's title"],
    ],
  },
  partmap: {
    usage: `${invocation} partmap <image> <map> --labels <labels.json> [--out dir] [--tolerance n] [--min-area n]`,
    summary: "Read a color-coded part map of an image into piece PNGs, outlines and, if the labels name parents, a rig (docs/references.md).",
    options: [
      ["--labels <file.json>", "which map color is which part (required)"],
      ["--out <dir>", "default <map>-parts beside the map"],
      ["--tolerance <n>", "how far a map color may be from its label's (positive, default 60)"],
      ["--min-area <n>", "drop specks smaller than this, in pixels (zero or more, default 40)"],
    ],
  },
  perf: {
    usage: `${invocation} perf <figure-dir> [options]`,
    summary: "Measure a figure in a real browser (a Chrome of its own; DAPPLE_CHROME names another): frame intervals, input-to-frame times, the runtime's phases and the longest frames. Writes perf.json and summary.txt. See docs/perf.md#measuring-in-a-browser.",
    options: [
      ["--script <steps.json>", "the input script to play as real mouse and wheel events"],
      ["--viewport <WxH>", "CSS pixels (default 1512x945)"],
      ["--dpr <n>", "pixel ratio (default 2)"],
      ["--warmup <ms>", "wait before the script (default 2000)"],
      ["--repeat <n>", "fresh loads to measure (default 3)"],
      ["--out <dir>", "where to write (default perf-out)"],
      ["--trace", "also write a Chrome trace per run and JavaScript time by function"],
      ["--dev", "turn on the live page's cost and same-drawing checks"],
      ["--no-panel", "leave out the param panel"],
      ["--headed", "open a window (its frames follow the display's rate)"],
      ...CLOCK_FLAGS,
      ["--renderer gpu|svg", "WebGPU (default) or live SVG (docs/embed-html.md#mountfigure)"],
    ],
  },
  examples: {
    usage: `${invocation} examples check`,
    summary: "Run every example in src/examples/ from its inputs file, twice; fail on a type or lint error, a warning, an unhandled scripted input, or two runs that differ.",
    options: [],
  },
} as const satisfies Record<string, CommandHelp>;

export type CommandName = keyof typeof COMMANDS;

export function isCommand(name: string | undefined): name is CommandName {
  return name !== undefined && Object.hasOwn(COMMANDS, name);
}

/** Where the figure docs are: the last line of every help text, so any `--help` is a way in. */
const DOCS_LINE = "Figure docs: read docs/start.md whole, then the topic its index names (installed: node_modules/@ianb/dapple/docs/start.md).";

const GUIDES: Partial<Record<CommandName, string>> = {
  "agent-setup": "USING.md#from-another-project",
  manifest: "docs/contract.md#manifest-and-moments",
  svg: "docs/svg.md#export",
  run: "USING.md#run",
  page: "USING.md#live-page",
  sheet: "docs/animation-principles.md#review",
  zoom: "USING.md#zoom",
  animate: "docs/pixel-art.md#exporting-an-animation",
  diff: "USING.md#comparing-images",
  raster: "USING.md#svg-and-raster-comparison",
  checkpoints: "USING.md#checkpoints",
  partmap: "docs/references.md#reading-a-part-map",
  perf: "docs/perf.md#measuring-in-a-browser",
  examples: "USING.md#examples",
};

/** One command's help text. */
export function commandHelp(name: CommandName): string {
  const c: CommandHelp = COMMANDS[name];
  const width = Math.max(0, ...c.options.map(([flag]) => flag.length));
  const options = c.options.map(([flag, text]) => `  ${flag.padEnd(width)}  ${text}`);
  const guide = GUIDES[name];
  const closing = guide ? `See ${guide} (installed: node_modules/@ianb/dapple/${guide}).` : DOCS_LINE;
  return [`usage: ${c.usage}`, "", c.summary, ...(options.length > 0 ? ["", "options:", ...options] : []), "", closing].join("\n");
}

/** `cli --help`: every command with its summary's first sentence. */
export function overviewHelp(): string {
  const names = Object.keys(COMMANDS).filter((n) => isCommand(n));
  const width = Math.max(...names.map((n) => n.length));
  const lines = names.map((n) => `  ${n.padEnd(width)}  ${COMMANDS[n].summary.split(". ")[0]?.replace(/\.$/u, "") ?? ""}`);
  return [`usage: ${invocation} <command> [options]`, "", "commands:", ...lines, "", `${invocation} <command> --help shows a command's options.`, DOCS_LINE].join("\n");
}

/** The help `argv` asks for, or undefined: no command, `help [command]`, or `--help`/`-h` anywhere. */
export function helpRequest(argv: readonly string[]): string | undefined {
  const [first, second] = argv;
  if (first === undefined || first === "--help" || first === "-h") return overviewHelp();
  if (first === "help") return isCommand(second) ? commandHelp(second) : overviewHelp();
  if (!argv.includes("--help") && !argv.includes("-h")) return undefined;
  return isCommand(first) ? commandHelp(first) : overviewHelp();
}

/** For a script outside `cli`: with `--help` or `-h` in its arguments, print `text` and exit 0, before the script does anything. */
export function exitWithHelp(text: string): void {
  const argv = process.argv.slice(2);
  if (!argv.includes("--help") && !argv.includes("-h")) return;
  console.log(text);
  process.exit(0);
}
