// The `stills` export, checked (plan:canvas-loop-tiles, Track 1): each still's
// name, size, scale and draw function. The shared loader (`toTeaModule`)
// calls it, so the browser, a run and a build refuse the same declarations.
import type { StillDecl, StillsDecl } from "../../core/tea.js";

/** Image texels per still unit when a declaration leaves `scale` out. */
export const DEFAULT_STILL_SCALE = 2;

/** The longest side, in texels, of a still's image: each side × scale at most this. */
export const STILL_MAX_TEXELS = 16384;

/** A built still's tiles are this many texels across (edge tiles smaller), plus one texel of overlap toward each right or bottom neighbor. */
export const TILE = 512;

/** A still's name: lowercase letters, digits and dashes, starting with a letter (it names a file). */
export const STILL_NAME = /^[a-z][a-z0-9-]*$/u;

const KEYS = new Set(["width", "height", "scale", "draw"]);

const isPlainObject = (raw: unknown): raw is Record<string, unknown> => {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return false;
  const proto: unknown = Object.getPrototypeOf(raw);
  return proto === Object.prototype || proto === null;
};

/** A still's image size in texels: each side × scale, up to a whole texel. */
export function stillTexels(decl: { width: number; height: number; scale: number }): { width: number; height: number } {
  return { width: Math.ceil(decl.width * decl.scale), height: Math.ceil(decl.height * decl.scale) };
}

/**
 * One level of a still's tiles (plan:canvas-loop-tiles-phase2.subplan): the still
 * drawn at `scale` texels per unit, `scale / 2^k` of the declaration's, into
 * a `width` × `height` raster cut into `cols` × `rows` tiles. `k = 0` is the
 * finest.
 */
export interface StillLevel {
  readonly k: number;
  readonly scale: number;
  readonly width: number;
  readonly height: number;
  readonly cols: number;
  readonly rows: number;
}

/**
 * A still's levels, finest first: each halves the one before, its raster
 * whole texels up from the declared size, down to the first that fits one
 * tile. The level-0 raster is the still's image size (`stillTexels`); a
 * level's raster is also level 0's halved and rounded up, so a manifest's
 * texel size gives the same levels.
 */
export function stillLevels(decl: { width: number; height: number; scale: number }): StillLevel[] {
  const texels = stillTexels(decl);
  const out: StillLevel[] = [];
  for (let k = 0; ; k++) {
    const div = 2 ** k;
    const width = Math.ceil(texels.width / div);
    const height = Math.ceil(texels.height / div);
    out.push({ k, scale: decl.scale / div, width, height, cols: Math.ceil(width / TILE), rows: Math.ceil(height / TILE) });
    if (width <= TILE && height <= TILE) return out;
  }
}

/** Tile (`col`, `row`) of `level` in its raster's texels: 512 across, cut short at the edge, one texel more where a neighbor follows. */
export function tileRect(level: StillLevel, at: { col: number; row: number }): { x: number; y: number; width: number; height: number } {
  const x = at.col * TILE;
  const y = at.row * TILE;
  const overlapX = at.col < level.cols - 1 ? 1 : 0;
  const overlapY = at.row < level.rows - 1 ? 1 : 0;
  return { x, y, width: Math.min(TILE, level.width - x) + overlapX, height: Math.min(TILE, level.height - y) + overlapY };
}

/** Why one declaration is refused, or the declaration with its scale filled in. */
function readStill(name: string, raw: unknown): { still: StillDecl & { scale: number } } | { problem: string } {
  const where = `stills["${name.slice(0, 80)}"]`;
  if (!STILL_NAME.test(name)) return { problem: `${where}: a still's name is lowercase letters, digits and dashes, starting with a letter (it names the image file)` };
  if (!isPlainObject(raw)) return { problem: `${where} must be { width, height, scale?, draw }` };
  const unknown = Object.keys(raw).find((k) => !KEYS.has(k));
  if (unknown !== undefined) return { problem: `${where}: unknown field "${unknown}" (width, height, scale, draw)` };
  const { width, height, draw } = raw;
  const scale = raw["scale"] ?? DEFAULT_STILL_SCALE;
  for (const [field, value] of [["width", width], ["height", height], ["scale", scale]] as const) {
    if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return { problem: `${where}: ${field} must be a finite number > 0, got ${String(value)}` };
  }
  if (typeof width !== "number" || typeof height !== "number" || typeof scale !== "number") return { problem: `${where}: width, height and scale must be numbers` };
  const texels = stillTexels({ width, height, scale });
  if (Math.max(texels.width, texels.height) > STILL_MAX_TEXELS) {
    return { problem: `${where}: its image would be ${texels.width}×${texels.height} texels (width and height × scale ${scale}); each side may be at most ${STILL_MAX_TEXELS}: lower scale or split the still` };
  }
  if (typeof draw !== "function") return { problem: `${where}: draw must be a function draw(v) returning the still's drawing` };
  // eslint-disable-next-line no-restricted-syntax -- parse boundary: a sketch export, checked to be a function above; its parameter types are the sketch's own
  return { still: { width, height, scale, draw: draw as StillDecl["draw"] } };
}

/** The `stills` export checked, each declaration with its scale filled in, or why it is refused. */
export function readStillsExport(raw: unknown): { stills: StillsDecl | undefined } | { problem: string } {
  if (raw === undefined) return { stills: undefined };
  if (!isPlainObject(raw)) return { problem: 'the "stills" export must be an object of names to { width, height, scale?, draw }' };
  const out: [string, StillDecl][] = [];
  for (const [name, value] of Object.entries(raw)) {
    const read = readStill(name, value);
    if ("problem" in read) return read;
    out.push([name, read.still]);
  }
  return { stills: Object.fromEntries(out) };
}
