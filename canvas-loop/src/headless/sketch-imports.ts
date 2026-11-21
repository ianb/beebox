// Where the package names a sketch may import live, for sketches outside this
// package (canvas-loop-pieces and other exhibits), which cannot find
// `@ianbicking/canvas-loop` by walking up to a node_modules. Types-only
// imports never needed this at run time; the pure `/motion` helpers do. The
// type check (sketch-types.ts), the CLI's loader (`registerSketchImports`)
// and the page bundler (browser/bundle.ts) all map the names here.
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

/** Each importable name and the source file it means. */
export const SKETCH_IMPORTS: Readonly<Record<string, string>> = {
  "@ianbicking/canvas-loop": fileURLToPath(new URL("../exports/core.ts", import.meta.url)),
  "@ianbicking/canvas-loop/motion": fileURLToPath(new URL("../exports/motion.ts", import.meta.url)),
};

/** Make Node resolve the sketch-facing names wherever the sketch file lives. Call before importing a sketch. */
export function registerSketchImports(): void {
  registerHooks({
    // eslint-disable-next-line max-params -- Node's resolve hook signature
    resolve: (specifier, context, next) => {
      const path = Object.hasOwn(SKETCH_IMPORTS, specifier) ? SKETCH_IMPORTS[specifier] : undefined;
      return path === undefined ? next(specifier, context) : { url: pathToFileURL(path).href, shortCircuit: true };
    },
  });
}
