/** Where a trick recipe lives in a box. See plan:web-data-sources (Track C). */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { boxCodePaths, getBoxShape } from "../../lib/box-shape.js";
import { errnoCode } from "../../shared/error-guards.js";

/** The trick's directory and entry point, or null when the box has no trick of that name. */
export async function trickEntryPoint(boxRoot: string, recipe: string): Promise<{ tricksDir: string; entryPoint: string } | null> {
  const tricksDir = boxCodePaths(await getBoxShape(boxRoot)).tricksDir;
  const entryPoint = path.join(tricksDir, "scripts", recipe, "index.ts");
  try {
    await fs.access(entryPoint);
    return { tricksDir, entryPoint };
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return null;
    throw e;
  }
}
