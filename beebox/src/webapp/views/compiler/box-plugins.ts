/**
 * The esbuild plugins box code is bundled with: `@/` imports from the box
 * root, dapple's helper subpaths, and with `images` (a figure, for the route
 * and `bbx figure run`) image files as their bytes, relative or by `@/`,
 * checked to lie inside the box. Other views get no image loader, so esbuild
 * refuses the import there.
 */
import type * as esbuild from "esbuild";
import * as path from "node:path";
import { findBoxRoot } from "../../../lib/paths/core.js";
import { boxRootImportsPlugin } from "./box-imports.js";
import { dappleHelpersPlugin } from "./dapple-helpers.js";

export async function boxPlugins(viewPath: string, images: boolean): Promise<esbuild.Plugin[]> {
  const boxRoot = await findBoxRoot(path.dirname(viewPath));
  const { HELPERS, imageBytesPlugin } = await import("@ianb/dapple/sketch-check");
  const imagePlugin = images && boxRoot !== null ? [imageBytesPlugin(boxRoot)] : [];
  return [boxRootImportsPlugin(boxRoot), dappleHelpersPlugin(HELPERS), ...imagePlugin];
}
