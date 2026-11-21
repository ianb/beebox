/**
 * canvas-loop's pure helper subpaths (`@ianbicking/canvas-loop/motion`,
 * `/random`, `/geometry`, `/color`, `/creature`) for box figures and views.
 * A box has no node_modules holding canvas-loop, so the bundler maps each name
 * itself: to the workspace package's source in a dev checkout or on the
 * server, else to the bundled copy a packed install ships in
 * `dist/canvas-loop/helpers/` (built by scripts/build-cli/build/bundle.ts).
 * The figure check (core/figure-sketch-check.ts) maps the same names, from
 * the same package, so the two cannot disagree.
 */
import type * as esbuild from "esbuild";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { PACKAGE_ROOT } from "../../../lib/package-root.js";

/** Where a packed install keeps the bundled helpers. */
export const SHIPPED_HELPERS = path.join(PACKAGE_ROOT, "dist", "canvas-loop", "helpers");

/** The file a helper name means here, or undefined when neither the workspace source nor the shipped copy exists. */
export function helperFile(name: string): string | undefined {
  try {
    return createRequire(path.join(PACKAGE_ROOT, "package.json")).resolve(`@ianbicking/canvas-loop/${name}`);
  } catch (_e) {
    const shipped = path.join(SHIPPED_HELPERS, `${name}.js`);
    return existsSync(shipped) ? shipped : undefined;
  }
}

/** The esbuild plugin: each helper name to its file, as a real path so the cache sees it as an input. */
export function canvasLoopHelpersPlugin(helpers: readonly string[]): esbuild.Plugin {
  const names = new Set(helpers.map((h) => `@ianbicking/canvas-loop/${h}`));
  return {
    name: "canvas-loop-helpers",
    setup(build) {
      build.onResolve({ filter: /^@ianbicking\/canvas-loop\/[a-z]+$/ }, (args) => {
        if (!names.has(args.path)) return null;
        const file = helperFile(args.path.slice("@ianbicking/canvas-loop/".length));
        return file === undefined ? { errors: [{ text: `${args.path} is not installed with this engine (no ${SHIPPED_HELPERS})` }] } : { path: file };
      });
    },
  };
}
