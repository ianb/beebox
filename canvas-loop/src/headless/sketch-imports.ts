// Where the package names a sketch may import live, for sketches outside this
// package (canvas-loop-pieces and other exhibits), which cannot find
// `@ianbicking/canvas-loop` by walking up to a node_modules. Types-only
// imports never needed this at run time; the pure `/motion` helpers do. The
// type check (sketch-types.ts), the CLI's loader (`registerSketchImports`)
// and the page bundler (browser/bundle.ts) all map the names here.
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

/** Each importable name and its source file, relative to the package root (without `.ts`, as a `paths` entry names it). */
export const SKETCH_IMPORT_PATHS: Readonly<Record<string, string>> = {
  "@ianbicking/canvas-loop": "src/exports/core",
  "@ianbicking/canvas-loop/motion": "src/exports/motion",
};

/** Each importable name and the source file it means in this checkout. */
export const SKETCH_IMPORTS: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(SKETCH_IMPORT_PATHS).map(([name, rel]) => [name, fileURLToPath(new URL(`../../${rel}.ts`, import.meta.url))]),
);

/** Whether this process has the hook: registering twice would stack two. */
let registered = false;

/** Make Node resolve the sketch-facing names wherever the sketch file lives. Call before importing a sketch; later calls do nothing. */
export function registerSketchImports(): void {
  if (registered) return;
  registered = true;
  registerHooks({
    // eslint-disable-next-line max-params -- Node's resolve hook signature
    resolve: (specifier, context, next) => {
      const path = Object.hasOwn(SKETCH_IMPORTS, specifier) ? SKETCH_IMPORTS[specifier] : undefined;
      return path === undefined ? next(specifier, context) : { url: pathToFileURL(path).href, shortCircuit: true };
    },
  });
}
