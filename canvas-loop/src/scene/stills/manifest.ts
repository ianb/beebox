// What a stills build writes beside its images (plan:canvas-loop-tiles, Track 2):
// `manifest.json`, recording for each declared still either its image (pixel
// size, scale and file name) or why it draws live only. A host reads it back
// with `readStillManifest`, which refuses anything else.
import { STILL_NAME } from "./decl.js";

/** A stills manifest that does not hold: not JSON, another format, or an entry out of shape. */
export class StillManifestError extends Error {
  name = "StillManifestError";
  constructor(options: { detail: string }) {
    super(`canvas-loop: ${options.detail}`);
  }
}

/** One still in a build: its image, or why it has none (it then draws live). */
export type BuiltStill = { built: true; width: number; height: number; scale: number; file: string } | { built: false; why: string };

export interface StillManifest {
  format: 1;
  stills: Record<string, BuiltStill>;
}

/**
 * The build identity a host hashes into a set's fingerprint beside the
 * sketch's own bytes. Bump it by hand when the renderer or the encoder
 * changes what a build writes for the same sketch, so old images stop being
 * used.
 */
export const STILL_BUILD = 1;

/** The manifest's file name in a build's directory. */
export const STILL_MANIFEST = "manifest.json";

/** A built still's image file name in a build's directory. */
export const stillFile = (name: string): string => `${name}.webp`;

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
  const { built, width, height, scale, file } = raw;
  if (built !== true) throw new StillManifestError({ detail: `${where}: built must be true or false` });
  if (!(positive(width) && positive(height) && Number.isInteger(width) && Number.isInteger(height))) throw new StillManifestError({ detail: `${where}: width and height must be whole numbers of pixels` });
  if (!positive(scale)) throw new StillManifestError({ detail: `${where}: scale must be a number > 0` });
  if (file !== stillFile(name)) throw new StillManifestError({ detail: `${where}: file must be "${stillFile(name)}"` });
  return { built: true, width, height, scale, file };
}

/** `text` as a stills manifest, checked: format 1, and each still built (with its image) or live only (with why). */
export function readStillManifest(text: string): StillManifest {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    throw new StillManifestError({ detail: `${STILL_MANIFEST} is not JSON: ${error.message}` });
  }
  if (!isRecord(raw) || raw["format"] !== 1) throw new StillManifestError({ detail: `${STILL_MANIFEST}: format must be 1` });
  const stills = raw["stills"];
  if (!isRecord(stills)) throw new StillManifestError({ detail: `${STILL_MANIFEST}: stills must be an object of still names` });
  return { format: 1, stills: Object.fromEntries(Object.entries(stills).map(([name, entry]) => [name, readBuilt(name, entry)])) };
}
