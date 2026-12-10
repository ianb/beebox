// The options of one headless run (`teaRun`): what the CLI, `examples check`,
// Bee Box's `bbx figure run` and the tests pass.
import type { GpuHandle } from "../../device/open.js";
import type { Zoom } from "../recorder/zoom.js";
import type { TeaScriptEvent } from "../tea-events.js";
// Type-only: the loader owns LoadedTeaModule (see tea-load.ts for why it
// lives there and not here).
import type { LoadedTeaModule } from "../tea-load.js";

export interface TeaRunOptions {
  module: LoadedTeaModule;
  sketchPath: string;
  outDir: string;
  frames: number;
  seed: number;
  /** `u.today`, `"YYYY-MM-DD"` (`--date`, or the events file's `today` line: `runToday`). Default `DEFAULT_TODAY`. */
  today?: string;
  fps: number;
  every: number;
  /** Capture only snapshot frames (and every `every`-th), or the last frame when there is no snapshot: `RecorderDeps.snapshotsOnly`. */
  snapshotsOnly?: boolean;
  /** Regions to write as enlarged crops beside every captured frame (`--zoom`). */
  zooms?: readonly Zoom[];
  /** Add a timing summary line to the transcript (`--timing`); the scene renderer adds its counts per captured frame. */
  timing?: boolean;
  /** Every picture through kept tiles, never meshes (`--tiles`), to compare the paths. */
  tiles?: boolean;
  /** Outline debug boxes, controls, clips and placed pictures over each frame (`--outline`). */
  outline?: boolean;
  /** Draw what a click at each integer point would hit over each captured frame, with a line of each name's area (`--hits`). */
  hits?: boolean;
  events: readonly TeaScriptEvent[];
  eventsPath: string | undefined;
  /** Start params other than the declared defaults (checked against the declaration). */
  initialParams?: Readonly<Record<string, number | boolean | string>>;
  /** Scene renderer: device pixels per canvas pixel (`--ratio`, default 1). */
  ratio?: number;
  /** Scene renderer: write each captured frame's scene outline (true), only the first one's ("first"), or none (`--scene`). */
  scene?: boolean | "first";
  /** With `scene`, end each node's line with `@file:line`, where the sketch made it (default true; `--no-scene-lines` turns it off). */
  sceneLines?: boolean;
  /** Scene renderer, tests: open the GPU device another way. Default: the process's one device. */
  openGpu?: () => Promise<GpuHandle | undefined>;
  /** A slow run's progress (`frame 120/700, 30 s`), given every `PROGRESS_EVERY_MS` once the run has taken that long; the CLI writes it to stderr. */
  progress?: (line: string) => void;
}
