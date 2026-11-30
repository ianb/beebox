// What a stills build writes beside its tiles (plan:canvas-loop-tiles, Track 2;
// format 2, plan:canvas-loop-tiles-phase2.subplan): `manifest.json`, recording for
// each declared still either its tiles (level-0 texel size, scale, tile size,
// level count and directory) or why it draws live only. A host reads it back
// with `readStillManifest`, which refuses anything else.
import { STILL_NAME, TILE, stillLevels } from "./decl.js";

/** A stills manifest that does not hold: not JSON, another format, or an entry out of shape. */
export class StillManifestError extends Error {
  name = "StillManifestError";
  constructor(options: { detail: string }) {
    super(`canvas-loop: ${options.detail}`);
  }
}

/**
 * One still in a build: its tiles, or why it has none (it then draws live).
 * `width` × `height` is level 0's raster; the tiles are
 * `<dir>/<k>/<col>-<row>.webp` (`stillTileFile`) for each of `levels` levels.
 */
export type BuiltStill = { built: true; width: number; height: number; scale: number; tile: number; levels: number; dir: string } | { built: false; why: string };

export interface StillManifest {
  format: 2;
  stills: Record<string, BuiltStill>;
}

/**
 * The build identity a host hashes into a set's fingerprint beside the
 * sketch's own bytes. Bump it by hand when the renderer or the encoder
 * changes what a build writes for the same sketch, so old images stop being
 * used.
 */
export const STILL_BUILD = 2;

/** The manifest's file name in a build's directory. */
export const STILL_MANIFEST = "manifest.json";

/** A built still's tile file, relative to the still's directory. */
export const stillTileFile = (at: { k: number; col: number; row: number }): string => `${String(at.k)}/${String(at.col)}-${String(at.row)}.webp`;

/** Every tile file of a built still, relative to the still's directory, coarsest level last. */
export function stillTileFiles(still: { width: number; height: number; scale: number }): string[] {
  // Level 0's raster as the declaration: one texel per unit gives the same rasters.
  return stillLevels({ width: still.width, height: still.height, scale: 1 }).flatMap((level) =>
    Array.from({ length: level.cols * level.rows }, (_, i) => stillTileFile({ k: level.k, col: i % level.cols, row: Math.floor(i / level.cols) })),
  );
}

const isRecord = (raw: unknown): raw is Record<string, unknown> => typeof raw === "object" && raw !== null && !Array.isArray(raw);
const positive = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x > 0;

function readBuilt(name: string, raw: unknown): BuiltStill {
  const where = `${STILL_MANIFEST}: stills["${name.slice(0, 80)}"]`;
  if (!STILL_NAME.test(name)) throw new StillManifestError({ detail: `${where}: not a still name` });
  if (!isRecord(raw)) throw new StillManifestError({ detail: `${where} must be an object` });
  if (raw["built"] === false) {
    const why = raw["why"];
    if (typeof why !== "string" || why === "") throw new StillManifestError({ detail: `${where}: a still that is not built says why` });
    return { built: false, why };
  }
  const { built, width, height, scale, tile, levels, dir } = raw;
  if (built !== true) throw new StillManifestError({ detail: `${where}: built must be true or false` });
  if (!(positive(width) && positive(height) && Number.isInteger(width) && Number.isInteger(height))) throw new StillManifestError({ detail: `${where}: width and height must be whole numbers of texels` });
  if (!positive(scale)) throw new StillManifestError({ detail: `${where}: scale must be a number > 0` });
  if (tile !== TILE) throw new StillManifestError({ detail: `${where}: tile must be ${String(TILE)}` });
  const expected = stillLevels({ width, height, scale: 1 }).length;
  if (levels !== expected) throw new StillManifestError({ detail: `${where}: levels must be ${String(expected)} for ${String(width)}×${String(height)} texels` });
  if (dir !== name) throw new StillManifestError({ detail: `${where}: dir must be "${name}"` });
  return { built: true, width, height, scale, tile, levels: expected, dir };
}

/** `text` as a stills manifest, checked: format 2, and each still built (with its tiles) or live only (with why). */
export function readStillManifest(text: string): StillManifest {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    throw new StillManifestError({ detail: `${STILL_MANIFEST} is not JSON: ${error.message}` });
  }
  if (!isRecord(raw) || raw["format"] !== 2) throw new StillManifestError({ detail: `${STILL_MANIFEST}: format must be 2` });
  const stills = raw["stills"];
  if (!isRecord(stills)) throw new StillManifestError({ detail: `${STILL_MANIFEST}: stills must be an object of still names` });
  return { format: 2, stills: Object.fromEntries(Object.entries(stills).map(([name, entry]) => [name, readBuilt(name, entry)])) };
}
