import type { Vec2 } from "../../core/paint.js";
import type { ClockStart } from "../../core/wall-clock.js";
// The options of one headless run (`teaRun`): what the CLI, `examples check`,
// Bee Box's `bbx figure run` and the tests pass.
import type { GpuHandle } from "../../device/open.js";
import type { Zoom } from "../recorder/zoom.js";
import type { ScriptEntry } from "../tea-inputs.js";
// Type-only: the loader owns LoadedTeaModule (see tea-load.ts for why it
// lives there and not here).
import type { LoadedTeaModule } from "../tea-load.js";

export interface TeaRunOptions {
  module: LoadedTeaModule;
  sketchPath: string;
  outDir: string;
  /** Exact simulated horizon. Omit for the mode's default. */
  ticks?: number;
  /** Maximum deliveries per automatic or explicit wait for rest. */
  restLimit?: number;
  /** Spacing for the audio track of an untimed sequence. */
  inputMs?: number;
  seed: number;
  /** `u.clock.date`, `"YYYY-MM-DD"` (`--date`: `runToday`). Default `DEFAULT_TODAY`. */
  today?: string;
  clock?: ClockStart | { instant: string; zone: string };
  /** Fixed for the run, visible only with accepts.motion. */
  reducedMotion?: boolean;
  tickRate: number;
  every: number;
  /** Capture only snapshot ticks (and every `every`-th), or the last tick when there is no snapshot: `RecorderDeps.snapshotsOnly`. */
  snapshotsOnly?: boolean;
  /** Regions to write as enlarged crops beside every snapshot (`--zoom`). */
  zooms?: readonly Zoom[];
  /** Add a timing summary line to the transcript (`--timing`); the scene renderer adds its counts per snapshot. */
  timing?: boolean;
  /** Every symbol through kept tiles, never meshes (`--tiles`), to compare the paths. */
  tiles?: boolean;
  /** Outline debug boxes, controls, clips and placed symbols over each image (`--outline`). */
  outline?: boolean;
  /** Scene renderer: report where each snapshot's drawing is spent, by figure line and symbol (`--detail`). */
  detail?: boolean;
  /** Also write each snapshot as SVG, from the same scene (`--svg`). */
  svg?: boolean;
  svgMetadata?: { title?: string; description?: string };
  /** Mark one point (canvas pixels) over each image with an open ring: the place a host's comment is about. */
  mark?: Vec2;
  /** Draw what a click at each integer point would hit over each snapshot, with a line of each name's area (`--hits`). */
  hits?: boolean;
  inputs: readonly ScriptEntry[];
  inputsPath: string | undefined;
  /** Start params other than the declared defaults (checked against the declaration). */
  initialParams?: Readonly<Record<string, number | boolean | string>>;
  /** Scene renderer: device pixels per canvas pixel (`--ratio`, default 1). */
  ratio?: number;
  /** Scene renderer: write each snapshot's scene outline (true), only the first one's ("first"), or none (`--scene`). */
  scene?: boolean | "first";
  /** With `scene`, end each node's line with `@file:line`, where the figure made it (default true; `--no-scene-lines` turns it off). */
  sceneLines?: boolean;
  /** Scene renderer, tests: open the GPU device another way. Default: the process's one device. */
  openGpu?: () => Promise<GpuHandle | undefined>;
  /** A slow run's progress (`120/700 ticks, 30 s`), given every `PROGRESS_EVERY_MS` once the run has taken that long; the CLI writes it to stderr. */
  progress?: (line: string) => void;
}

export { runClock, validateRun } from "./validate-run.js";
