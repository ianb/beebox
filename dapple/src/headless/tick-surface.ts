// The seam a headless run draws through, implemented by the scene surface
// (headless/scene/surface.ts): what the runner asks of a tick.
import type { Scene } from "../scene/nodes.js";
import type { HtmlPlaced } from "../scene/html/nodes.js";
import type { Markdown } from "../scene/html/markdown.js";
import type { Pixels } from "./recorder/capture.js";
import type { UtilText } from "./tea-util.js";

/** One snapshot: its pixels (unpremultiplied RGBA) and what the transcript shows under its image. */
export interface Capture {
  readonly pixels: Pixels;
  /** Log lines after the image (`--timing`'s per-tick counts). */
  readonly lines: readonly string[];
  /** The tick's scene outline (`--scene`), or undefined. */
  readonly block: string | undefined;
  /** Cost warnings: the tick's work over budget (gpu/budget.ts). */
  readonly warnings: readonly string[];
  /** `--svg`: the tick as an SVG document, its element count, and what SVG could not draw. */
  readonly svg?: { readonly text: string; readonly elements: number; readonly unsupported: readonly string[] };
}

export interface TickSurface {
  /** Text measured as `draw` lays it out, for the run's `UpdateTools`. */
  readonly text: UtilText;
  /** The GPU adapter, for the transcript header. */
  readonly adapter: string | undefined;
  /** Run one tick's `draw` against this surface's DrawTools; its logs, warnings and snapshots go to the host. Synchronous. */
  draw(paint: (d: unknown) => unknown): void;
  /** The last `draw`, of tick `tick` from `model` and `params` (`sounded` when the tick's model started a sound), judged for a drawing rebuilt unchanged (scene/same-drawing/watch.ts): its warnings. */
  sameDrawing(drawn: { tick: number; model: unknown; params: unknown; sounded: boolean }): readonly string[];
  /** The scene the last `draw` recorded, which pointer messages are hit-tested against; undefined before the first. */
  hitScene(): Scene | undefined;
  /** The `popup` and `buttons` nodes the last `draw` returned, which `html` lines act on. */
  htmlNodes(): readonly HtmlPlaced[];
  /** A popup's Markdown, read as the transcript shows it. */
  readMarkdown(source: string): Markdown;
  /** Compile the shader effects the last drawing uses, on every recorded tick, captured or not; warnings go to the host. Throws on a compile error. */
  prepare(): Promise<void>;
  /** The last drawing (tick `tick`), rendered. */
  capture(tick: number, budgeted?: boolean): Promise<Capture | undefined>;
  /** `--timing`: the last drawing rendered without reading it back, for its times and work; its cost warnings. */
  measure(tick: number, budgeted?: boolean): Promise<readonly string[]>;
  /** After the last tick: end-of-run warnings and summaries go to the host. */
  finish(): void;
  /** Free what the surface holds. */
  close(): void;
}
