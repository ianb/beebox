/**
 * dapple's pure helper subpaths (`@ianb/dapple/motion`,
 * `/random`, `/geometry`, `/color`, `/creature`, `/pixel`) for box figures and views.
 * A box has no node_modules holding dapple, so the bundler maps each name
 * itself: to the workspace package's source in a dev checkout or on the
 * server, else to the bundled copy a packed install ships in
 * `dist/dapple/helpers/` (built by scripts/build-cli/build/bundle.ts).
 * The figure check (core/figure-sketch-check.ts) maps the same names, from
 * the same package, so the two cannot disagree.
 */
import type * as esbuild from "esbuild";
import { existsSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { PACKAGE_ROOT } from "../../../lib/package-root.js";

/** Where a packed install keeps the bundled helpers. */
const SHIPPED_HELPERS = path.join(PACKAGE_ROOT, "dist", "dapple", "helpers");

/** The file a helper name means here, or undefined when neither the workspace source nor the shipped copy exists. */
function helperFile(name: string): string | undefined {
  try {
    return createRequire(path.join(PACKAGE_ROOT, "package.json")).resolve(`@ianb/dapple/${name}`);
  } catch (_e) {
    const shipped = path.join(SHIPPED_HELPERS, `${name}.js`);
    return existsSync(shipped) ? shipped : undefined;
  }
}

/**
 * The directories dapple code is loaded from here, real: the workspace
 * package's root (its helpers' source imports more of it) and the shipped
 * helpers' parent. A recorded source under one is named `dapple:<path>`
 * (sources.ts).
 */
export function dappleRoots(): string[] {
  const roots: string[] = [];
  try {
    // `src/exports/core.ts` under the package root.
    roots.push(realpathSync(path.join(path.dirname(createRequire(path.join(PACKAGE_ROOT, "package.json")).resolve("@ianb/dapple")), "..", "..")));
  } catch (_e) {
    // A packed install: no workspace package, only the shipped copy below.
  }
  const shipped = path.dirname(SHIPPED_HELPERS);
  if (existsSync(shipped)) roots.push(realpathSync(shipped));
  return roots;
}

/** The esbuild plugin: each helper name to its file, as a real path so the cache sees it as an input. */
export function dappleHelpersPlugin(helpers: readonly string[]): esbuild.Plugin {
  const names = new Set(helpers.map((h) => `@ianb/dapple/${h}`));
  return {
    name: "dapple-helpers",
    setup(build) {
      build.onResolve({ filter: /^@ianb\/dapple\/[a-z]+$/ }, (args) => {
        if (!names.has(args.path)) return null;
        const file = helperFile(args.path.slice("@ianb/dapple/".length));
        return file === undefined ? { errors: [{ text: `${args.path} is not installed with this engine (no ${SHIPPED_HELPERS})` }] } : { path: file };
      });
    },
  };
}
