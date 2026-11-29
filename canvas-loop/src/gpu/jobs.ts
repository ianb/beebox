// The renderer's plan for one frame: a tree of jobs. A job is one layer (the
// canvas, a group, a mask body or artwork, a shape with effects, a placed
// picture) in canvas device pixels; its items draw into it in order.
// Rectangles are integer device pixels with exclusive ends.
import type { BristleBrush, InkBrush, SmearBrush, StampBrush } from "../core/brush/types.js";
import type { Prepared } from "../scene/brush/expand.js";
import type { Rgba } from "../scene/colors.js";
import type { Mat, PictureVersion, ShapeNode } from "../scene/nodes.js";
import type { FxPlan } from "./effects.js";
import type { LightPlan } from "./light.js";
import type { BevelPlan } from "./material.js";
import type { GlyphCell } from "./glyphs.js";
import type { PaintRec } from "./paint.js";
import type { MarkPeak } from "./peaks.js";
import type { Source } from "./work.js";
import type { MeshDraws } from "./mesh-pass.js";

export interface R {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export const EMPTY: R = { x0: 0, y0: 0, x1: 0, y1: 0 };
export const isEmpty = (r: R): boolean => r.x1 <= r.x0 || r.y1 <= r.y0;
export const inter = (a: R, b: R): R => ({ x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) });
export const union = (a: R, b: R): R => (isEmpty(a) ? b : isEmpty(b) ? a : { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });
export const pad = (a: R, p: number): R => ({ x0: a.x0 - p, y0: a.y0 - p, x1: a.x1 + p, y1: a.y1 + p });
export const widthOf = (r: R): number => r.x1 - r.x0;
export const heightOf = (r: R): number => r.y1 - r.y0;

/** The side of a coverage, mark or clip atlas page: the largest texture this renderer asks for. */
export const ATLAS_MAX = 8192;

/**
 * Where a shape, mark or clip is cut before it reaches an atlas: what can be
 * seen plus 2 px, except on an axis where the padding would pass the atlas
 * side (a canvas exactly as wide as the largest texture).
 */
export function cutOf(visible: R): R {
  const p = pad(visible, 2);
  const [x0, x1] = widthOf(p) > ATLAS_MAX ? [visible.x0, visible.x1] : [p.x0, p.x1];
  const [y0, y1] = heightOf(p) > ATLAS_MAX ? [visible.y0, visible.y1] : [p.y0, p.y1];
  return { x0, y0, x1, y1 };
}

/** Where something packed into an atlas page sits. */
export interface Slot {
  readonly page: number;
  readonly x: number;
  readonly y: number;
}

/**
 * Closed rings whose nonzero union is one coverage: a ring point plus (ox, oy)
 * is in device pixels (rings kept between frames are shared, untranslated).
 * `box` bounds them in device pixels. `slot` is set when packed into the atlas.
 */
export interface Piece {
  readonly rings: readonly (readonly number[])[];
  readonly box: R;
  readonly ox: number;
  readonly oy: number;
  /** An axis-aligned rectangle's bounds (x0, y0, x1, y1) in the piece's own pixels: drawn by its overlap with each pixel, with no atlas cell (geometry-cache.ts `rectPiece`). */
  readonly rect?: readonly [number, number, number, number] | undefined;
  slot?: Slot;
}

/** A stamp, ink or bristle stroke the GPU expands (brush-pass.ts) into dabs, capsules or strips: its prepared stroke and brush, and brush space → device pixels (linear part, pixel ratio included). */
export interface GpuSource {
  readonly prepared: Prepared;
  readonly brush: StampBrush | InkBrush | BristleBrush;
  readonly lin: readonly [number, number, number, number];
  readonly ratio: number;
}

/**
 * A stamp, ink or bristle mark, laid in the mark atlas inside `box` from its
 * `gpu` stroke, which the GPU expands; a point plus (ox, oy) is in device
 * pixels.
 */
export interface TexMark {
  readonly box: R;
  readonly ox: number;
  readonly oy: number;
  readonly gpu: GpuSource;
  slot?: Slot;
}

/** The paper a grainy mark bites into (R9): device pixel → paper pixel (the stroke's call coordinates × ratio), and the paper's settings in paper pixels. */
export interface PaperRec {
  readonly toPaper: Mat;
  readonly scale: number;
  readonly lo: number;
  readonly hi: number;
  readonly seed: number;
  /** The row width the paper's per-pixel hash uses (a constant). */
  readonly width: number;
}

/** What a brushed mark applies once, in its draw (brushes probe): grain, then opacity. */
export interface BrushRec {
  readonly grain: number;
  readonly opacity: number;
  readonly paper: PaperRec;
}

/**
 * A smudge or wet stroke: prepared for the GPU's `smears` entry, which writes
 * its dabs (brush-pass.ts `encodeSmear`); brush space → device pixels (`lin`,
 * pixel ratio included, then `tx`, `ty`); `reach`, a box in device pixels that
 * holds every dab centre; its patch size, brush and paint.
 */
export interface SmearRec {
  readonly prepared: Prepared;
  readonly lin: readonly [number, number, number, number];
  readonly tx: number;
  readonly ty: number;
  readonly ratio: number;
  readonly reach: R;
  readonly size: number;
  readonly brush: SmearBrush;
  /** The wet paint, straight alpha (unused for a smudge). */
  readonly paint: Rgba;
  readonly paper: PaperRec;
}

/** One glyph cell: device pixel → texel in its cell (`a` linear, `t` offset), and the cell. */
export interface GlyphQuad {
  readonly box: R;
  readonly a: readonly [number, number, number, number];
  readonly t: readonly [number, number];
  readonly cell: GlyphCell;
}

interface Common {
  readonly box: R;
  readonly mode: number;
  readonly erase: boolean;
  readonly clip: ClipMask | null;
}

/** In a lit group's material layer (R8): the material drawn in place of the paint's colour, straight. */
interface Mat4 {
  readonly mat?: Rgba | undefined;
}

export type Item =
  | (Common & Mat4 & { readonly k: "shape"; readonly piece: Piece; readonly paint: PaintRec })
  /**
   * A layer; `shift` (whole device pixels) moves a picture tile from raster space to the target's. `warp`: a turned
   * picture's canonical layer (turns.ts), sampled bilinearly at `inverse · (target pixel centre − at)` in raster space,
   * where `at` is the placement's snapped translation (whole device pixels, subtracted first so a move by whole pixels
   * samples the same texel positions to the last bit).
   */
  | (Common & Mat4 & { readonly k: "layer"; readonly job: Job; readonly mask: Job | undefined; readonly opacity: number; readonly shift?: readonly [number, number]; readonly warp?: { readonly inverse: readonly [number, number, number, number]; readonly at: readonly [number, number] } | undefined; readonly tint?: Rgba | undefined; readonly multiply?: Rgba | undefined })
  /** A brushed mark; `node` (in colour, not material layers) is the stroke it draws, for testing mode's faint-mark check. */
  | (Common & Mat4 & { readonly k: "mark"; readonly mark: TexMark; readonly tinted: boolean; readonly paint: PaintRec; readonly brush: BrushRec; readonly node?: ShapeNode | undefined; readonly src?: Source | undefined })
  | (Common & { readonly k: "smear"; readonly smear: SmearRec; readonly src?: Source | undefined })
  | (Common & Mat4 & { readonly k: "glyphs"; readonly quads: readonly GlyphQuad[]; readonly paint: PaintRec });

/**
 * A clip region in its job's device pixels, times its parent clip: one shape's
 * coverage from the atlas (`piece`, exact area as a fill), or for a union of
 * shapes their rings (each oriented positive), inside where the summed winding
 * is not zero. Every clip of a frame is drawn once, inside its own `box`, on a
 * shared clip page per nesting depth (clip-pages.ts): `slot` and `page`.
 */
export interface ClipMask {
  readonly rings: readonly (readonly number[])[];
  readonly piece: Piece | undefined;
  readonly parent: ClipMask | null;
  readonly depth: number;
  readonly box: R;
  slot?: Slot;
  page?: GPUTexture | undefined;
  /** A clip drawn from its rings: the drawing it is charged to (work.ts `clipEdges`). */
  src?: Source | undefined;
}

/** A lit group's material layers (material.ts): normals and shine; emissive and casters; and, where needed, non-receiving. */
export type Mats = readonly [Job, Job] | readonly [Job, Job, Job];

export interface Job {
  readonly name: string;
  rect: R;
  readonly items: Item[];
  readonly clips: ClipMask[];
  readonly fx: FxPlan | undefined;
  /** Where the job's drawing can be seen (device px; the canvas, or a picture's tile): a wash reads its layer as continuous past it. */
  readonly seen?: R | undefined;
  /** A lit group (R8): shaded from its material layers before its effects (the third only where a shape receives no shadow). */
  light?: { readonly plan: LightPlan; readonly mats: Mats } | undefined;
  /** A bevelled shape in material layer 0: its coverage becomes rim normals. */
  bevel?: BevelPlan | undefined;
  /** The finished layer once encoded; texel (0, 0) is device pixel (rect.x0, rect.y0). Set when lowered for a kept picture tile. */
  tex?: GPUTexture | undefined;
  /** A kept picture tile reused this frame: its marks' strengths relative to the tile, measured when it was drawn (testing mode, peaks.ts). */
  keptPeaks?: readonly MarkPeak[] | undefined;
  /** The picture key a tile or canonical layer draws, drawn now or kept (work.ts composited pixels). */
  picture?: string | undefined;
  /** A picture tile to keep once drawn (rasters.ts), in raster space. */
  keep?: { readonly version: PictureVersion; readonly key: string } | undefined;
  /** The group or shape whose effects or lighting this layer draws, for the work counters (work.ts). */
  src?: Source | undefined;
  /** Spike: a layer drawn from kept meshes (mesh-pass.ts) instead of items. */
  readonly mesh?: MeshDraws | undefined;
}

/** Every job below `j` (children first, each once: a picture tile may be placed twice), so a job's sources are encoded before it. */
export function postOrder(j: Job, out: Job[]): Job[] {
  visit(j, { out, seen: new Set() });
  return out;
}

function visit(j: Job, a: { out: Job[]; seen: Set<Job> }): void {
  if (a.seen.has(j)) return;
  a.seen.add(j);
  for (const it of j.items) {
    if (it.k !== "layer") continue;
    // A mesh batch is drawn inside the job that holds it (draws.ts), not as a layer of its own.
    if (!isEmpty(it.job.rect) && it.job.tex === undefined && it.job.mesh === undefined) visit(it.job, a);
    if (it.mask !== undefined && !isEmpty(it.mask.rect)) visit(it.mask, a);
  }
  for (const m of j.light?.mats ?? []) if (!isEmpty(m.rect)) visit(m, a);
  a.out.push(j);
}

/** What a frame's items and clips need packed: coverage pieces, marks for the mark atlas, glyph cells, clips. */
/** The items of `job` that encoding draws: those whose box meets its layer (an eraser past a group's ink is not). */
export const drawnItems = (job: Job): Item[] => job.items.filter((it) => !isEmpty(inter(it.box, job.rect)));

export function packablesOf(jobs: readonly Job[]): { pieces: Piece[]; marks: TexMark[]; cells: GlyphCell[]; clips: ClipMask[] } {
  const pieces = new Set<Piece>();
  const marks: TexMark[] = [];
  const cells = new Set<GlyphCell>();
  const clips: ClipMask[] = [];
  for (const j of jobs) {
    for (const c of j.clips) {
      clips.push(c);
      if (c.piece?.rect === undefined && c.piece !== undefined) pieces.add(c.piece);
    }
    // Only what encoding draws is packed, so the atlases lay no marks the frame then drops.
    for (const it of drawnItems(j)) {
      if (it.k === "shape") {
        if (it.piece.rect === undefined) pieces.add(it.piece);
      }
      else if (it.k === "mark") marks.push(it.mark);
      else if (it.k === "glyphs") for (const q of it.quads) cells.add(q.cell);
    }
  }
  return { pieces: [...pieces], marks, cells: [...cells], clips };
}
