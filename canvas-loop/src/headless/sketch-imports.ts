// Where the package names a sketch may import live, for sketches outside this
// package (canvas-loop-pieces and other exhibits), which cannot find
// `@ianbicking/canvas-loop` by walking up to a node_modules. Types-only
// imports never needed this at run time; the pure `/motion` helpers do. The
// type check (sketch-types.ts), the CLI's loader (`registerSketchImports`)
// and the page bundler (browser/bundle.ts) all map the names here. The
// loader also turns a sketch's relative image import into the file's bytes
// (image-file.ts), checked to lie beside its importer.
import { registerHooks } from "node:module";
import { dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { IMAGE_FILE_PATTERN, SKETCH_IMPORT_PATHS } from "../core/helper-modules.js";
import { checkedImagePath, imageModuleSource, readImageFile } from "./image-file.js";

/** Each importable name and the source file it means in this checkout. */
export const SKETCH_IMPORTS: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(SKETCH_IMPORT_PATHS).map(([name, rel]) => [name, fileURLToPath(new URL(`../../${rel}.ts`, import.meta.url))]),
);

/** Whether this process has the hook: registering twice would stack two. */
let registered = false;

// eslint-disable-next-line security/detect-non-literal-regexp -- built from helper-modules.ts's fixed list, not from input
const IMAGE_FILE = new RegExp(IMAGE_FILE_PATTERN);

/** Each image module the hook resolved, by URL, and the directory it must lie in (its importer's). */
const imageRoots = new Map<string, string>();

/** Make Node resolve the sketch-facing names wherever the sketch file lives. Call before importing a sketch; later calls do nothing. */
export function registerSketchImports(): void {
  if (registered) return;
  registered = true;
  registerHooks({
    // eslint-disable-next-line max-params -- Node's resolve hook signature
    resolve: (specifier, context, next) => {
      const parent = context.parentURL;
      if (specifier.startsWith(".") && IMAGE_FILE.test(specifier) && parent?.startsWith("file:") === true) {
        const url = new URL(specifier, parent).href;
        const root = dirname(fileURLToPath(parent));
        // Checked for every importer, here: Node reuses a loaded module without calling `load` again.
        checkedImagePath({ file: fileURLToPath(url), root });
        imageRoots.set(url, root);
        return { url, shortCircuit: true };
      }
      const path = Object.hasOwn(SKETCH_IMPORTS, specifier) ? SKETCH_IMPORTS[specifier] : undefined;
      return path === undefined ? next(specifier, context) : { url: pathToFileURL(path).href, shortCircuit: true };
    },
    // eslint-disable-next-line max-params -- Node's load hook signature
    load: (url, context, next) => {
      const root = imageRoots.get(url);
      if (root === undefined) return next(url, context);
      return { format: "module", source: imageModuleSource(readImageFile({ file: fileURLToPath(url), root })), shortCircuit: true };
    },
  });
}
