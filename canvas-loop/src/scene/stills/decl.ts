// The `stills` export, checked (plan:canvas-loop-tiles, Track 1): each still's
// name, size, scale and draw function. The shared loader (`toTeaModule`)
// calls it, so the browser, a run and a build refuse the same declarations.
import type { StillDecl, StillsDecl } from "../../core/tea.js";

/** Image texels per still unit when a declaration leaves `scale` out. */
export const DEFAULT_STILL_SCALE = 2;

/** The longest side, in texels, of a still's image: each side × scale at most this. */
export const STILL_MAX_TEXELS = 8192;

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
