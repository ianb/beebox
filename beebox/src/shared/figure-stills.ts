/**
 * The still metadata the figure route appends to a compiled canvas-loop
 * figure module when a stills set is published for exactly that compile's
 * bytes (plan:canvas-loop-tiles, Track 3; `core/figure-stills-cache.ts`).
 * The page reads it from the imported module; a module without it has no
 * images for its code and draws its stills live.
 */
import { isRecord } from "./is-record.js";

/** The module's string export name: `export { … as "bbx:stills" }`. A sketch export cannot share it. */
export const FIGURE_STILLS_EXPORT = "bbx:stills";

/**
 * Still name → box-relative tile directory, `_tmp/figure-stills/<fingerprint>/<still>/`
 * (ending in `/`; tiles `<k>/<col>-<row>.webp` beneath it), for each still the set built. A still the build left live-only is absent;
 * a published set where every still is live-only is `{}`.
 */
export type FigureStillPaths = Readonly<Record<string, string>>;

/** `value` (an imported module's `"bbx:stills"` export) as still paths, or undefined when it is absent or not an object of strings. */
export function readFigureStillPaths(value: unknown): FigureStillPaths | undefined {
  if (!isRecord(value)) return undefined;
  const out: Record<string, string> = {};
  for (const [name, p] of Object.entries(value)) {
    if (typeof p !== "string") return undefined;
    out[name] = p;
  }
  return out;
}
