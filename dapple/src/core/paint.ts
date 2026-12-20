// The drawing-data types used by DrawTools: styles, effects, light, symbols, text
// options. Everything here is DATA, not calls on a live context: point arrays,
// a tagged path mini-language, and gradient handles, which the scene recorder
// copies at the call.

import type { BrushName } from "./brush/presets.js";
import type { BlendMode, Effects } from "./compose.js";
import type { Brush, BrushOverrides, Gesture, Paper } from "./brush/types.js";

export { BLEND_MODES, compositeOp } from "./compose.js";
export type { BlendMode, Effects, Hatching, Shadow, ShaderEffect, Wash } from "./compose.js";

/** Text and runs choose weight and slant independently. Runs inherit each omitted field. */
export interface FontFaceOptions {
  /** CSS weight from 1 to 1000, "bold" (700) or "normal" (400). Default 400. */
  fontWeight?: "bold" | "normal" | number | undefined;
  fontStyle?: "italic" | "normal" | undefined;
}

/**
 * One piece of a one-line text: a string, or a run that is a subscript, a
 * superscript (0.7 × the call's size, moved 0.22 × size down or 0.38 × size
 * up), or with its own weight or slant. The whole text has one box, one baseline, one fill.
 */
export type TextRun = string | ({ text: string; sub?: boolean; sup?: boolean } & FontFaceOptions);

/**
 * Where `text` writes. Without `w`, `align` places the text about `x`; without
 * `h`, `valign` places it about `y`. With `w`, `x` is the left edge of the box.
 */
export interface TextBox {
  x: number;
  y: number;
  w?: number | undefined;
  h?: number | undefined;
}

/** How `text` lays out and styles one call. Keys left out take the defaults: size 12, sans-serif, normal, black, left, top. */
export interface TextOptions extends FontFaceOptions {
  align?: "left" | "center" | "right" | undefined;
  /** Default "top". "baseline": `y` is the first line's alphabetic baseline. */
  valign?: "top" | "middle" | "bottom" | "baseline" | undefined;
  /** Wrap at word breaks to the box width (default: on when `w` is set). */
  wrap?: boolean | undefined;
  /** Shrink to fit, down to min(4 px, requested size). Overflow is still possible before halo expansion. */
  fit?: boolean | undefined;
  /** Line spacing as a multiple of the size (default 1.25). */
  lineHeight?: number | undefined;
  fontSize?: number | undefined;
  fontFamily?: string | undefined;
  /** Default black. */
  fill?: Paint | undefined;
  /** Slide the text back inside the canvas (4px margin) when it would cross an edge; alignment holds otherwise. */
  keepInside?: boolean | undefined;
  /** A band of this color around the letters, drawn under them, so text reads over lines and busy ground. */
  halo?: Paint | undefined;
  /** The text floats over the drawing on purpose (a tooltip, a hover hint, a dragged label): the overlap check skips it. Drawing is unchanged. */
  overlay?: boolean | undefined;
  blend?: BlendMode | undefined;
  erase?: boolean | undefined;
  /** Names the drawing: pointer messages report the names under the pointer, and warnings and `--scene` outlines show it. Draws nothing; need not be unique. */
  name?: string | undefined;
  /** Canvas pixels (0..64) around this drawing's hit areas, and those of every drawing inside it, that still take a pointer that misses every drawing: a bigger target for a small control. Used only by named drawings. */
  hitPad?: number | undefined;
}

/** What `text` drew: the layout box in logical pixels, the line count, and the size used. */
export interface TextBounds {
  x: number;
  y: number;
  w: number;
  h: number;
  lines: number;
  fontSize: number;
  /** True when the text overflows the box at that size. */
  overflow: boolean;
}

/**
 * A drawing's layout box (`d.bounds`), in the coordinates where it is
 * returned: shape geometry plus half the stroke, text's line boxes, a placed
 * symbol's declared size. `baseline` is the first text's alphabetic baseline
 * y, or null when it holds no text or a rotation or skew moves it.
 */
export interface Bounds {
  x: number;
  y: number;
  w: number;
  h: number;
  baseline: number | null;
}

/**
 * Where `d.row` and `d.column` put their children: in order, `gap` apart,
 * about (x, y) (default 0, 0). In a row, `align` places the whole row about
 * `x` and `valign` lines each child up at `y`; in a column, `align` lines each
 * child up at `x` and `valign` places the whole column about `y`.
 */
export interface FlowOptions {
  readonly x?: number | undefined;
  readonly y?: number | undefined;
  readonly gap?: number | undefined;
  readonly align?: "left" | "center" | "right" | undefined;
  /** "baseline" (rows only): each child's first text baseline on `y`; a child with none by its bottom. */
  readonly valign?: "top" | "middle" | "bottom" | "baseline" | undefined;
  /** Names the drawing: pointer messages report the names under the pointer, and warnings and `--scene` outlines show it. Draws nothing; need not be unique. */
  readonly name?: string | undefined;
  /** Canvas pixels (0..64) around this drawing's hit areas, and those of every drawing inside it, that still take a pointer that misses every drawing: a bigger target for a small control. Used only by named drawings. */
  readonly hitPad?: number | undefined;
}

export type FillRule = "nonzero" | "evenodd";

export interface ClipOptions {
  /** SVG clip-rule, applied to each member before taking their union. */
  readonly clipRule?: FillRule | undefined;
}

/**
 * How one drawing call paints: plain data, held in variables and spread to
 * vary (`{ ...ink, stroke: "red" }`). A key left out means none (no fill, no
 * stroke, no brush) or the default (strokeWidth 1, blend "normal").
 */
export interface Style {
  /** Fade the finished shape once, after fill, stroke and effects, before blend or erase (0..1, default 1). */
  readonly opacity?: number | undefined;
  /** Omitted or "none" leaves the interior unpainted. "transparent" still takes hits. */
  readonly fill?: Paint | undefined;
  /** SVG fill-rule for points and paths. Defaults to nonzero. */
  readonly fillRule?: FillRule | undefined;
  /** Omitted or "none" draws no stroke. */
  readonly stroke?: Paint | undefined;
  /** Stroke width in logical pixels (default 1). */
  readonly strokeWidth?: number | undefined;
  /** Strokes become brushed marks: a preset name, a preset with fields changed (`{ preset: "pencil", opacity: 0.6 }`), or a Brush. */
  readonly brush?: BrushName | BrushPreset | Brush | undefined;
  /** How the hand moves for brushed marks (pressure, wobble, seed). */
  readonly gesture?: Gesture | undefined;
  readonly blend?: BlendMode | undefined;
  /** Remove pixels instead of adding them. */
  readonly erase?: boolean | undefined;
  /** Dash a plain stroke: lengths on, off, on, … in logical pixels (`[6, 4]`). All zeros draw solid. Brushed strokes cannot be dashed. */
  readonly strokeDasharray?: readonly number[] | undefined;
  /** Where the dash pattern starts, as SVG `stroke-dashoffset`: a positive offset moves the pattern back along the path (default 0). Needs `strokeDasharray`. */
  readonly strokeDashoffset?: number | undefined;
  /** How long a miter corner may grow, in stroke widths, before it is cut to a bevel, as SVG `stroke-miterlimit` (default 4). */
  readonly strokeMiterlimit?: number | undefined;
  /** Line ends of a plain stroke, as SVG `stroke-linecap`. */
  readonly strokeLinecap?: "butt" | "round" | "square" | undefined;
  /** Corners of a plain stroke, as SVG `stroke-linejoin`. */
  readonly strokeLinejoin?: "miter" | "round" | "bevel" | undefined;
  /** How the shape takes light (only inside a lit group). */
  readonly material?: Material | undefined;
  /** Effects on this shape alone: the shape draws separately, the effects apply, then the result composites with `blend` or `erase`. */
  readonly effects?: Effects | undefined;
  /** Names the drawing: pointer messages report the names under the pointer, and warnings and `--scene` outlines show it. Draws nothing; need not be unique. */
  readonly name?: string | undefined;
  /** Canvas pixels (0..64) around this drawing's hit areas, and those of every drawing inside it, that still take a pointer that misses every drawing: a bigger target for a small control. Used only by named drawings. */
  readonly hitPad?: number | undefined;
}

/** A brush preset with some fields changed, as plain data. */
export type BrushPreset = { readonly preset: BrushName } & BrushOverrides;

/** Transform fields of a group, composed as matrix, translate, rotate, skew, scale. `pivot` is the point rotate, skew and scale keep in place. */
export interface AtOptions {
  readonly translate?: readonly [number, number] | undefined;
  /** The point, in this container's own coordinates, that `rotate`, `skew` and `scale` turn and stretch about (CSS `transform-origin`); `translate` still moves it. */
  readonly pivot?: readonly [number, number] | undefined;
  /** Clockwise degrees. */
  readonly rotate?: number | undefined;
  readonly scale?: number | readonly [number, number] | undefined;
  /** Shear angles in degrees, `[x, y]`, as CSS `skew()`. */
  readonly skew?: readonly [number, number] | undefined;
  /** `[a, b, c, d, e, f]` as Canvas2D `transform()` and CSS `matrix()`. */
  readonly matrix?: readonly [number, number, number, number, number, number] | undefined;
  /** Names the drawing: pointer messages report the names under the pointer, and warnings and `--scene` outlines show it. Draws nothing; need not be unique. */
  readonly name?: string | undefined;
  /** Canvas pixels (0..64) around this drawing's hit areas, and those of every drawing inside it, that still take a pointer that misses every drawing: a bigger target for a small control. Used only by named drawings. */
  readonly hitPad?: number | undefined;
}

/** A single point, `[x, y]`. The vertex form used by `polygon` and `clip`. */
export type Vec2 = readonly [number, number];

/**
 * One step of a `path`, a tagged tuple so the whole path is a JSON array literal
 * (the discriminant is element 0, so a switch narrows cleanly):
 *
 *   [["M", x, y], ["L", x, y], ["Q", cx, cy, x, y],
 *    ["C", c1x, c1y, c2x, c2y, x, y], ["Z"]]
 */
export type PathCommand =
  | readonly ["M", number, number]
  | readonly ["L", number, number]
  | readonly ["Q", number, number, number, number]
  | readonly ["C", number, number, number, number, number, number]
  | readonly ["Z"];

/** A gradient color stop, `[offset0to1, cssColor]`. */
export type ColorStop = readonly [number, string];

/**
 * A linear gradient handle. Opaque to figure code — you get it from
 * `linearGradient(...)` and use it for a fill, background or stroke.
 * Wet strokes require a plain color.
 */
export interface LinearGradient {
  readonly kind: "linear-gradient";
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly stops: readonly ColorStop[];
}

/** A concentric radial gradient, optionally scaled on the vertical axis. */
export interface RadialGradient {
  readonly kind: "radial-gradient";
  readonly x1: number;
  readonly y1: number;
  readonly r1: number;
  readonly x2: number;
  readonly y2: number;
  readonly r2: number;
  /** Vertical squash about the center (height ÷ width); absent means circular. */
  readonly scaleY?: number;
  readonly stops: readonly ColorStop[];
}

/** A linear gradient from (x1, y1) to (x2, y2). */
export function linearGradient(...args: [number, number, number, number, readonly ColorStop[]]): LinearGradient {
  const [x1, y1, x2, y2, stops] = args;
  return { kind: "linear-gradient", x1, y1, x2, y2, stops };
}

/** One radius for a circle, horizontal and vertical radii for an ellipse. */
export function radialGradient(...args: [x: number, y: number, r: number, stops: readonly ColorStop[]] | [x: number, y: number, rx: number, ry: number, stops: readonly ColorStop[]]): RadialGradient {
  const [x, y, rx] = args;
  const stops = args.length === 4 ? args[3] : args[4];
  const circle: RadialGradient = { kind: "radial-gradient", x1: x, y1: y, r1: 0, x2: x, y2: y, r2: rx, stops };
  if (args.length === 4 || args[3] === rx) return circle;
  const ry = args[3];
  // A collapsed ellipse is a zero-radius gradient. Keep invalid radii visible to the recorder.
  if (rx === 0 && Number.isFinite(ry) && ry >= 0) return circle;
  return { ...circle, scaleY: ry / rx };
}

/** A group transforms its children and composites them together only when needed. */
export interface GroupOptions extends AtOptions, ClipOptions {
  /** Force isolation even at full opacity. False leaves the decision to the other options. */
  readonly isolate?: boolean | undefined;
  readonly opacity?: number | undefined;
  readonly blend?: BlendMode | undefined;
  readonly effects?: Effects | undefined;
  readonly lighting?: Lighting | undefined;
  /** Clip the group's drawing (applied after its effects, as CSS `clip-path`). */
  readonly clip?: ClipShape | readonly ClipShape[] | undefined;
}

// ── Light ────────────────────────────────────────────────────────────

/** How a surface takes light. Without one, a shape in a lit group is flat matte. */
export interface Material {
  /** Rounded edges, in logical pixels: the surface bends away near the outline (0 = flat). */
  readonly bevel?: number;
  /** How far the surface rises from the page, 0..1; with `bevel` it shapes the normals. */
  readonly relief?: number;
  /** Highlights, 0..1. */
  readonly shine?: number;
  /** Glows by itself: lights don't darken it (screens, lamps), 0..1. */
  readonly emissive?: number;
  /**
   * Blocks light, casting a 2D shadow. `true` stands 32 logical pixels above
   * the page; a number is the caster's height (0..1024), so a taller caster
   * casts a longer shadow, and a lower light a longer one still. A pixel on a
   * caster sits at its height: only taller casters shadow it.
   */
  readonly castsShadow?: boolean | number;
  /**
   * `false`: no light's shadow falls on this shape, for a backdrop in a side
   * view (a sky behind a character). It is still lit, and still casts if it has
   * `castsShadow`. Default `true`.
   */
  readonly receivesShadow?: boolean;
}

/** Point and spot lights need a position in the current coordinates. */
export type Light = (
  | { readonly kind: "point" | "spot"; readonly at: Vec2 }
  | { readonly kind: "directional"; readonly at?: Vec2 }
) & {
  /** Height above the drawing plane in logical pixels: higher gives a wider, softer pool and shorter shadows; low lights rake across relief. */
  readonly height?: number;
  readonly color?: string;
  /** Brightness, 0.. (1 is a normal lamp). */
  readonly energy?: number;
  /** Distance where it fades out, logical pixels. */
  readonly reach?: number;
  /** Spot and directional: the direction it points, degrees from +x, clockwise (y down), as `arc`. */
  readonly direction?: number;
  /** Spot: half-angle of the cone, degrees. */
  readonly cone?: number;
};

/** A group with `lighting` lights everything inside it with its lights. */
export interface Lighting {
  /** The light everywhere, before any lamp (default a dim neutral). */
  readonly ambient?: string;
  /** Soft or hard shadows from `castsShadow` shapes. */
  readonly shadows?: "none" | "hard" | "soft";
  /** Brightness of the lit result in stops (default 0): +1 doubles the light, −1 halves it. */
  readonly exposure?: number;
  /**
   * How light maps to color, 0..1 (default 0: lit color clips at white).
   * Toward 1, a film-like curve: shadows go deeper and highlights roll off
   * softly instead of clipping. Middle tones stay about where they were.
   */
  readonly toneCurve?: number;
}

// ── Drawings ─────────────────────────────────────────────────────────

/** The key under which a drawing node keeps the frame that made it; a node from an earlier frame is refused. */
export const MADE_IN: unique symbol = Symbol("dapple frame");

/** What a drawing call returns: one node of this frame's drawing, opaque to the figure. Return it from `draw`, or put it in a container's children. */
export interface DrawingNode {
  readonly [MADE_IN]: object;
}

/** A container's children, or a component's result: a node, a list (nested lists are flattened), or `null`, `undefined` or `false` for nothing. */
export type Drawing = DrawingNode | readonly Drawing[] | null | undefined | false;

/** What `draw` returns: a `Drawing`, but not `undefined`, so a `draw` that forgets to return its drawing is an error. */
export type RootDrawing = DrawingNode | readonly Drawing[] | null | false;

// ── Symbols ─────────────────────────────────────────────────────────

/** A recording, loaded image or block of pixels. Draw it with `d.use`. */
export interface DrawingSymbol {
  readonly symbolBrand: never;
  /** The left and top of its box in its own coordinates: 0 for a sized symbol, where its drawing starts for one that sizes itself. */
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

type Alignment = "Min" | "Mid" | "Max";
export type PreserveAspectRatio = `${"none" | `x${Alignment}Y${Alignment}`}${"" | " meet" | " slice"}`;

/** The viewport for a declared image, in logical pixels. */
export interface ImageBox {
  readonly x?: number | undefined;
  readonly y?: number | undefined;
  readonly width: number;
  readonly height: number;
  /** SVG preserveAspectRatio, default "xMidYMid meet". */
  readonly preserveAspectRatio?: PreserveAspectRatio | undefined;
  readonly name?: string | undefined;
  readonly hitPad?: number | undefined;
}

export interface DrawingSymbolOptions {
  /** With width, height and deps, identifies a version; headless audits may rerun `body` while reusing the cached version. */
  readonly key: string;
  /** Everything the body reads that can change. Omitted: never changes. Testing mode re-records to catch missing deps. */
  readonly deps?: readonly unknown[];
  /**
   * The symbol's layout box (0..width, 0..height); drawing outside it is kept.
   * Leave both out and the symbol sizes itself: its box is the box around
   * everything its drawing paints (strokes, brush marks, effects), and inside
   * its body `d.width`, `d.height`, `d.background` and `keepInside` are errors.
   */
  readonly width?: number;
  readonly height?: number;
  /** The paper its brushed strokes and effects use (part of the version); default the default paper. A symbol never takes the paper of where it is placed. */
  readonly paper?: Paper;
}

export interface UseOptions {
  /** A material for the symbol's shapes that have none (used only inside a lit group). */
  readonly material?: Material | undefined;
  readonly opacity?: number | undefined;
  readonly blend?: BlendMode | undefined;
  readonly erase?: boolean | undefined;
  /** A color the symbol's colors move toward, by the color's alpha (`"oklch(0.85 0.04 240 / 0.4)"`: 40% of the way); the symbol's alpha is kept. Applied as the kept image is laid down, so it costs no new version. */
  readonly tint?: string | undefined;
  /** A color each color channel of the symbol is multiplied by, by the color's alpha (`"#ffb070"`: all the way); darks stay dark and the alpha is kept. Applied before `tint`, and like it costs no new version. */
  readonly multiply?: string | undefined;
  /** Names the drawing: pointer messages report the names under the pointer, and warnings and `--scene` outlines show it. Draws nothing; need not be unique. */
  readonly name?: string | undefined;
  /** Canvas pixels (0..64) around this drawing's hit areas, and those of every drawing inside it, that still take a pointer that misses every drawing: a bigger target for a small control. Used only by named drawings. */
  readonly hitPad?: number | undefined;
}

/** Any gradient handle. */
export type Gradient = LinearGradient | RadialGradient;

/** What `fill`/`stroke`/`background` accept: a CSS color string or a gradient handle. */
export type Paint = string | Gradient;

/** A clip region is a polygon, SVG path data or computed path commands. */
export type ClipShape = readonly Vec2[] | string | readonly PathCommand[];

/** A path has a string or a command letter where a polygon has a coordinate. */
export function isPathShape(shape: ClipShape): shape is string | readonly PathCommand[] {
  return typeof shape === "string" || typeof shape[0]?.[0] === "string";
}
