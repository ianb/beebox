// Bundling browser code into one self-contained HTML page: esbuild bundles an
// entry to an ES module (the scene code reads import.meta.url, so a module
// script), and `htmlPage` wraps it with inline CSS. The playground build
// (build.ts) and the live page (`cli page`, page-build.ts) share it.
import { build } from "esbuild";
import type { OnResolveArgs, Plugin } from "esbuild";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { SKETCH_IMPORT_PATTERN } from "../core/helper-modules.js";
import { SKETCH_IMPORTS } from "../headless/sketch-imports.js";
import { imageBytesPlugin } from "../headless/image-file.js";

// The repo writes NodeNext `.js` import specifiers that point at `.ts` sources;
// esbuild resolves real files, so remap each relative `.js` to its `.ts`.
const tsResolve: Plugin = {
  name: "ts-from-js-specifier",
  setup(pluginBuild) {
    pluginBuild.onResolve({ filter: /\.js$/ }, (args: OnResolveArgs) => {
      if (!args.path.startsWith(".")) return null;
      const tsPath = resolve(args.resolveDir, args.path).replace(/\.js$/u, ".ts");
      return existsSync(tsPath) ? { path: tsPath } : null;
    });
  },
};

// A figure outside this package names `@ianb/dapple` and its
// helper subpaths without a node_modules to find them in.
const sketchImports: Plugin = {
  name: "sketch-imports",
  setup(pluginBuild) {
    // eslint-disable-next-line security/detect-non-literal-regexp -- built from helper-modules.ts's fixed list, not from input
    pluginBuild.onResolve({ filter: new RegExp(SKETCH_IMPORT_PATTERN) }, (args: OnResolveArgs) => {
      const path = Object.hasOwn(SKETCH_IMPORTS, args.path) ? SKETCH_IMPORTS[args.path] : undefined;
      return path === undefined ? null : { path };
    });
  },
};

/** The entry and everything it imports, as one minified module. Manifests request CommonJS for uncached execution. */
export async function bundleEntry(entry: string, options?: { commonJS?: boolean; names?: boolean; dependencies?: (paths: string[]) => void }): Promise<string> {
  const result = await build({
    entryPoints: [entry],
    bundle: true,
    format: options?.commonJS ? "cjs" : "esm",
    platform: "browser",
    target: ["es2022"],
    // `names` keeps identifiers, so a profile or a long-animation-frame attribution names functions.
    ...(options?.names === true ? { minifyWhitespace: true, minifySyntax: true } : { minify: true }),
    write: false,
    metafile: options?.dependencies !== undefined,
    // An image a figure imports (`./photo.png`) is inlined as its bytes, checked to lie beside the figure.
    plugins: [sketchImports, tsResolve, imageBytesPlugin(undefined)],
    logLevel: "warning",
  });
  if (result.metafile) options?.dependencies?.(Object.keys(result.metafile.inputs));
  const output = result.outputFiles[0];
  if (output === undefined) throw new BundleError({ detail: `esbuild produced no output for ${entry}` });
  return output.text;
}

/** One HTML document holding `css` and the bundled `js` inline. */
export function htmlPage(page: { title: string; css: string; js: string }): string {
  // Neutralize any `</script>` that could close the inline block early.
  const safe = page.js.replace(/<\/script>/giu, "<\\/script>");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${page.title.replace(/[<&]/gu, (c) => (c === "<" ? "&lt;" : "&amp;"))}</title>
<style>${page.css}</style>
</head>
<body>
<div id="app"></div>
<script type="module">${safe}</script>
</body>
</html>
`;
}

export class BundleError extends Error {
  name = "BundleError";
  constructor(options: { detail: string }) {
    super(`bundle: ${options.detail}`);
  }
}
