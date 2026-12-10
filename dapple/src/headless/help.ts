// `cli --help` and `cli <command> --help`: every command's usage line, what
// it does and its options, in one table. main.ts dispatches only commands
// named here, and test/headless/help.test.ts runs `--help` on each, so a
// command cannot ship without its help.

export interface CommandHelp {
  usage: string;
  summary: string;
  options: readonly (readonly [flag: string, text: string])[];
}

export const COMMANDS = {
  run: {
    usage: "cli run <sketch.ts> [options]",
    summary: "Render a sketch headless: writes transcript.md (frame-tagged log lines with frame PNGs inline) and the frames to --out. Type-checks the sketch first.",
    options: [
      ["--out <dir>", "where to write (default out); emptied first"],
      ["--events <file.json>", "scripted input: pointer, keys, wheel, params, triggers, snapshots"],
      ["--frames <n>", "frames to run (default 120)"],
      ["--fps <n>", "frames per second of sketch time (default 60)"],
      ["--every <n>", "capture every nth frame (default 30); logs, events and snapshots also capture"],
      ["--seed <n>", "random seed (default 42)"],
      ["--date <YYYY-MM-DD>", "the date the sketch sees as u.today (default 2026-01-01)"],
      ["--zoom <x,y,w,h[@scale]>", "also write an enlarged crop of that region beside each frame (repeatable)"],
      ["--ratio <r>", "pixel density (default 1)"],
      ["--timing", "render every frame and add timing and work counters to the transcript"],
      ["--tiles", "draw pictures through kept raster tiles instead of GPU geometry, to compare"],
      ["--outline", "draw picture, clip and debugBox outlines over each frame"],
      ["--hits", "draw where a click at each point would land"],
      ["--scene [first]", "write each captured frame's drawing as an outline, each node ending with @file:line of its sketch call (first: only the first)"],
      ["--no-scene-lines", "with --scene, leave out the @file:line, so a diff of two outlines shows only changed drawing"],
      ["--note <text>", "with DAPPLE_CHECKPOINTS set, the checkpoint's note"],
      ["--no-typecheck", "skip the type check"],
    ],
  },
  page: {
    usage: "cli page <sketch.ts>… [--name n] [--out file.html]",
    summary: "Build one self-contained HTML page that runs the sketches live, with their controls, frames per second and picture costs.",
    options: [
      ["--out <file.html>", "where to write the page"],
      ["--name <n>", "the page's name (letters, digits, - or _)"],
    ],
  },
  sheet: {
    usage: "cli sheet <run-out-dir> [--frames 0,24,48 | --count N] [--crop x,y,w,h] [--scale S] [--out sheet.png]",
    summary: "Lay chosen frames of a run side by side in one PNG, each labeled with its frame number, to judge motion from one image.",
    options: [
      ["--frames <list>", "the frames to show, comma-separated"],
      ["--count <n>", "that many frames, evenly spaced (default 8)"],
      ["--crop <x,y,w,h>", "show the same region of each frame"],
      ["--scale <s>", "scale each cell"],
      ["--out <file.png>", "where to write (default <run-out-dir>/sheet.png)"],
    ],
  },
  zoom: {
    usage: "cli zoom <frame.png> <x,y,w,h[@scale]>…",
    summary: "Write an enlarged, nearest-pixel crop of each region of a frame you already have, beside it.",
    options: [],
  },
  animate: {
    usage: "cli animate <run-out-dir> [--out anim.webp] [--scale N] [--nearest] [--fps N] [--quality 1-100]",
    summary: "Make a run's frames into one looping animated WebP. Render with --frames <loop length> --every 1 first.",
    options: [
      ["--out <file.webp>", "where to write"],
      ["--scale <n>", "enlarge"],
      ["--nearest", "enlarge with hard pixels (whole-number scales)"],
      ["--fps <n>", "playback rate"],
      ["--quality <1-100>", "100 (the default) is lossless"],
    ],
  },
  diff: {
    usage: "cli diff <before.png> <after.png> [--out dir]",
    summary: "Show what changed between two frames: a highlight image, enlarged crops of each changed region, a side-by-side view and pixel counts.",
    options: [["--out <dir>", "where to write (default diff)"]],
  },
  checkpoints: {
    usage: "cli checkpoints <dir> [--out page.html] [--title text]",
    summary: "Turn the checkpoints saved with DAPPLE_CHECKPOINTS into one page with a slider: each render's picture, note, changed lines and source.",
    options: [
      ["--out <file.html>", "where to write (default <dir>/index.html)"],
      ["--title <text>", "the page's title"],
    ],
  },
  partmap: {
    usage: "cli partmap <image> <map> --labels <labels.json> [--out dir] [--tolerance n] [--min-area n]",
    summary: "Read a color-coded part map of an image into piece PNGs, outlines and, if the labels name parents, a rig (docs/references.md).",
    options: [
      ["--labels <file.json>", "which map color is which part (required)"],
      ["--out <dir>", "where to write"],
      ["--tolerance <n>", "how far a map color may be from its label's"],
      ["--min-area <n>", "drop specks smaller than this, in pixels"],
    ],
  },
  perf: {
    usage: "cli perf <sketch.ts> [options]",
    summary: "Measure a sketch in a real browser (a Chrome of its own; DAPPLE_CHROME names another): frame intervals, input-to-frame times, the runtime's phases and the longest frames. Writes perf.json and summary.txt.",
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
      ["--date <YYYY-MM-DD>", "the date the sketch sees as u.today"],
    ],
  },
  examples: {
    usage: "cli examples check",
    summary: "Run every example in src/examples/ from its events file, twice; fail on a type or lint error, a warning, an unhandled scripted input, or two runs that differ.",
    options: [],
  },
} as const satisfies Record<string, CommandHelp>;

export type CommandName = keyof typeof COMMANDS;

export function isCommand(name: string | undefined): name is CommandName {
  return name !== undefined && Object.hasOwn(COMMANDS, name);
}

/** One command's help text. */
export function commandHelp(name: CommandName): string {
  const c: CommandHelp = COMMANDS[name];
  const width = Math.max(0, ...c.options.map(([flag]) => flag.length));
  const options = c.options.map(([flag, text]) => `  ${flag.padEnd(width)}  ${text}`);
  return [`usage: ${c.usage}`, "", c.summary, ...(options.length > 0 ? ["", "options:", ...options] : [])].join("\n");
}

/** `cli --help`: every command with its summary's first sentence. */
export function overviewHelp(): string {
  const names = Object.keys(COMMANDS).filter((n) => isCommand(n));
  const width = Math.max(...names.map((n) => n.length));
  const lines = names.map((n) => `  ${n.padEnd(width)}  ${COMMANDS[n].summary.split(". ")[0]?.replace(/\.$/u, "") ?? ""}`);
  return ["usage: cli <command> [options]", "", "commands:", ...lines, "", "cli <command> --help shows a command's options."].join("\n");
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
