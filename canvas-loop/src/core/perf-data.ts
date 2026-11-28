// What `cli perf` measures in a browser figure, as plain data: the runtime's
// perf probe (browser/runtime/perf-probe.ts) and the perf page
// (browser/perf-page.ts) fill it, the tool (headless/perf/) reads it over the
// DevTools protocol. Times are the page's `performance.now()` milliseconds.

/** A picture key recorded (its body ran) or lowered (its tiles drawn) in a frame. */
export interface PerfPicture {
  readonly key: string;
  readonly ms: number;
  readonly tiles?: number;
}

/** One animation-frame callback of the runtime loop. */
export interface PerfLoop {
  /** The rAF timestamp, and the callback's own length. */
  readonly at: number;
  readonly ms: number;
  /** Phase milliseconds in this callback, by name (`update:tick`, `freeze`, `draw.record`, …), and how many times each ran. */
  readonly spans: Readonly<Record<string, number>>;
  readonly calls: Readonly<Record<string, number>>;
  /** Picture versions recorded in this callback's draws. */
  readonly recorded: readonly PerfPicture[];
  /** The draw this callback made, if any (matches a `PerfPresent.draw`). */
  readonly draw: number | undefined;
}

/** One frame the surface put on screen (asynchronous, on the GPU queue). */
export interface PerfPresent {
  readonly draw: number;
  /** A draw put on screen again without a `draw` call (waking, a resize). */
  readonly again: boolean;
  readonly start: number;
  /** When the renderer finished presenting the frame (submitted, its GPU errors checked), and when the GPU queue finished. */
  readonly submitted: number;
  gpuDone: number | undefined;
  readonly spans: Record<string, number>;
  /** Picture tiles lowered afresh, by key. */
  readonly lowered: readonly PerfPicture[];
  readonly tilesDrawn: number;
  readonly tileHits: number;
}

/**
 * The inputs one frame folded: their types, the DOM timestamps of the first
 * and last input event since the fold before (the fold time when the page
 * heard none, e.g. a param set from script), and when the frame that showed
 * them was submitted.
 */
export interface PerfInput {
  readonly types: readonly string[];
  readonly first: number;
  readonly last: number;
  readonly folded: number;
  draw: number | undefined;
  submitted: number | undefined;
}

/** Everything the probe holds; `take` empties it. */
export interface PerfTake {
  readonly loops: readonly PerfLoop[];
  readonly presents: readonly PerfPresent[];
  readonly inputs: readonly PerfInput[];
}

/** A long animation frame, as the browser reports it (the fields `cli perf` reads). */
export interface PerfLongFrame {
  readonly startTime: number;
  readonly duration: number;
  readonly blockingDuration: number;
  readonly renderStart: number;
  readonly styleAndLayoutStart: number;
  readonly scripts: readonly { readonly invoker: string; readonly invokerType: string; readonly sourceFunctionName: string; readonly sourceURL: string; readonly sourceCharPosition: number; readonly startTime: number; readonly duration: number; readonly forcedStyleAndLayoutDuration: number }[];
}

/** One measured run of the perf page, from `begin` to `end`. */
export interface PerfRun {
  readonly begin: number;
  readonly end: number;
  /** Animation-frame timestamps, every frame (the page's own rAF loop). */
  readonly rafs: readonly number[];
  readonly longFrames: readonly PerfLongFrame[];
  readonly phases: readonly { readonly label: string; readonly start: number }[];
  readonly probe: PerfTake;
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
  /** What the renderer keeps between frames at the end (bytes and counts), and the backing store's ratio. */
  readonly held: unknown;
  readonly ratio: number;
}
