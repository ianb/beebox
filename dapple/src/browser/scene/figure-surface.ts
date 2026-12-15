// What a running figure needs of its surface, whichever draws it: the GPU
// scene surface (surface.ts) or the SVG one (svg-surface.ts, history/2026-12-12-svg-plan.md
// stage 3). The runtime draws through `DrawSurface`; the figure's start,
// sleep and the pages that report on it use the rest.
import type { DrawSurface, SurfaceLog } from "../runtime/engine.js";
import type { SymbolCost } from "../../scene/symbol-costs.js";

/** `failed`: a frame threw; the canvas keeps its last frame until teardown. */
export type SurfaceState = "awake" | "asleep" | "lost" | "failed" | "destroyed";

export interface FigureSurface extends DrawSurface {
  /** The runtime's log sink and its tick now; set once the runtime exists. */
  bind(...a: [log: SurfaceLog, tick?: () => number]): this;
  /** Resolves once a frame is on screen, or the surface ends first. */
  readonly drawn: Promise<void>;
  readonly state: SurfaceState;
  /** Frames put on screen. */
  readonly presents: number;
  /** Device pixels per logical pixel the figure is drawn at. */
  readonly ratio: number;
  /** What the surface holds between frames (bytes and counts), for perf reports. */
  readonly held: unknown;
  /** What new symbol versions cost, by key, since the last call. */
  symbolCosts(): SymbolCost[];
  /** The device was lost; the figure shows `message` until it wakes. */
  onLost: (message: string) => void;
  sleep(): Promise<void>;
  wake(): Promise<void>;
  resize(ratio: number): Promise<void>;
  /** Resolves when every step queued so far has finished. */
  settled(): Promise<void>;
  fail(): Promise<void>;
  destroy(): Promise<void>;
}
