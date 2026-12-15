import type { ClockOptions } from "./live-clock.js";
import type { Wake } from "../../core/tea.js";
// The browser runtime's data types: what it is built from and what it reports.
import type { ControlBox, ParamsDecl, ParamValues, Voice } from "../../core/tea.js";
import type { TextMeasure } from "../../core/text/measure.js";
import type { TeaScriptInput } from "../../headless/tea-inputs.js";
import type { Scene } from "../../scene/nodes.js";
import type { PlaygroundModule } from "../sketch-types.js";

import type { ParamOverrides } from "../param-validate.js";

export type { ParamOverrides };

/** A tick-tagged log line surfaced to the transcript panel. */
export interface RuntimeLog {
  tick: number;
  message: string;
  /** A warning (the default sink writes it with `console.warn`); a plain log line when absent. */
  level?: "warn";
  /** A key given to a warning raised on every draw: only its first line reaches the sink. */
  once?: string;
}

/** Where a surface's log line belongs: the simulation tick it came from (default: the current one), and a warning's level. */
export interface LogAt {
  readonly tick?: number;
  readonly level?: "warn";
  /** A key: the runtime gives a line with the same key once. */
  readonly once?: string;
}

/** The runtime's tick-tagged log, as a surface writes to it. */
export type SurfaceLog = (...a: [args: readonly unknown[], at?: LogAt]) => void;

/**
 * A streamed event carries the same engagement verdict the headless transcript
 * shows, as structured data rather than a rendered string: `handled` (the names
 * `u.handled(...)` acknowledged) and `changed` (did `update` return a new model
 * reference). Both are present on interaction events (mouse/key/button), absent
 * on `param` (a param change is definitionally applied — no separate verdict).
 * A mouse entry also carries `targets`, the named drawings under the pointer
 * (`msg.targets`). A param change or a handled input also carries `summary`
 * when the figure exports `summary(model)` (core/activity.ts).
 * Hosts render the verdict however they like; the on-disk inputs file
 * (`inputsJSON`) stays the clean `TeaScriptInput` shape.
 */
export type EmittedEvent = TeaScriptInput & { handled?: readonly string[]; changed?: boolean; targets?: readonly string[]; summary?: Record<string, unknown> };

/** What one `draw` gave: where `d.control` placed param inputs, and the scene it recorded. */
export interface Drawn {
  readonly placements: ReadonlyMap<string, ControlBox>;
  readonly scene: Scene;
}

/**
 * What draws a frame for the runtime: the scene surface records the frame and
 * draws it on the GPU.
 */
export interface DrawSurface {
  /** The text measuring `u.textWidth` and `u.textBounds` answer with. */
  readonly textMeasure: TextMeasure;
  /** Fonts changed (a web font loaded): measure text afresh. */
  forgetTextWidths(): void;
  /** Call the figure's `draw` once and put its scene on screen; `sounded` when a fold since the last draw started a sound. */
  draw(...a: [model: unknown, params: ParamValues<ParamsDecl>, sounded?: boolean, budgeted?: boolean]): Drawn;
  /** Call the figure's `draw` once for its scene only: nothing is shown, and its logs and warnings are dropped. */
  recordScene(model: unknown, params: ParamValues<ParamsDecl>): Scene;
}

/** The surface, made once the runtime exists; `log` is the runtime's tick-tagged log, `tick` the simulation tick now. */
export interface SurfaceDeps {
  surface: (...a: [log: SurfaceLog, tick: () => number]) => DrawSurface;
}

export type RuntimeDeps = SurfaceDeps & ClockOptions & {
  module: PlaygroundModule;
  seed: number;
  /** Fixed for the run, visible only with accepts.motion. */
  reducedMotion?: boolean;
  onWakeChange?: (wake: Wake) => void;
  /** Completed count after a batch of ticks, or zero on restart. */
  onCompletedTicks: (completedTicks: number) => void;
  /** A voice whose tick has come (default: the runtime's own `SoundPlayer` plays it). */
  onVoice?: (voice: Voice) => void;
  onLog: (entry: RuntimeLog) => void;
  /** Partial override of declared param defaults — the initial values init() sees. */
  initialParams?: ParamOverrides;
  /** Streams every recorded input entry (the `{tick, type, …}` inputs-file line, plus the engagement verdict) as it is dispatched. */
  onEvent?: (entry: EmittedEvent) => void;
  /**
   * Called once if a frame (update/draw) throws: the loop stops and the error
   * surfaces here instead of throwing uncaught on every subsequent rAF tick.
   * Default when omitted: `console.error` (still exactly once).
   */
  onError?: (error: unknown) => void;
  /** After each draw: where `d.control` placed param inputs this frame. */
  onPlace?: (placements: ReadonlyMap<string, ControlBox>) => void;
  /** A development page: the session's first voice the budget drops is a warning. */
  costWarnings?: boolean;
}
