/**
 * Server-side compiler for agent-generated view .tsx files.
 *
 * Uses esbuild to bundle each view into an ES module with React and
 * `react-dom` externalized via shims that delegate to `window.__bbxReact` and
 * `window.__bbxReactDOM`.
 * Caches compiled output keyed by the mtime and size of every bundled file.
 * `@/…` imports resolve from the box root (see box-imports.ts).
 */

import type * as esbuild from "esbuild";
import React from "react";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { createHash } from "node:crypto";
import { glob } from "glob";
import type { ViewMeta } from "../../../core/views/types.js";
import { getBoxShape, boxCodePaths, type BoxShape } from "../../../lib/box-shape.js";
import { importViewMetadata } from "./meta-import.js";
import { claimOfBrokenView, forgetMissingClaims, rememberClaim } from "./claim.js";
import { bundleInputs, inputsUnchanged, type BundleInput } from "./box-imports.js";
import { boxPlugins } from "./box-plugins.js";
import { boxPackageHost, type ViewHostContext } from "../node-view-runtime.js";
import { errorMessage } from "../../../shared/error-guards.js";

/**
 * Where the compiled view will run:
 * - "browser" (default) — React and `react-dom` externalized to the
 *   `window.__bbxReact`/`window.__bbxReactDOM` shims, as the running app's
 *   frontend dynamically imports it.
 * - "node" — React and `react-dom` externalized to the bare specifiers so a Node
 *   renderer (`bbx view check`) resolves the real React from node_modules and
 *   shares one instance with `react-dom/server`. Emits an inline
 *   source map and a box-relative source name so render-time stack traces map
 *   back to the `.tsx`.
 */
export type ViewCompileTarget = "browser" | "node";

interface CacheEntry {
  mtime: number;
  // File size joins mtime in the freshness check: an editor that rewrites a file
  // within the same clock tick leaves mtimeMs unchanged, so mtime alone would
  // serve stale output (including a stale figureError after the fix that cleared
  // it). Size is a free stat field and catches most same-tick length-changing
  // edits.
  size: number;
  output: string;
  map: string | undefined;
  /** Every on-disk file the bundle inlined; an edit to any of them is a miss. */
  inputs: BundleInput[];
}

/** Cached metadata, keyed by the view file's own path, invalidated by a
 * content hash rather than mtime — a touch that doesn't change the source
 * (e.g. a git checkout) shouldn't force a re-import. */
interface MetaCacheEntry {
  hash: string;
  meta: Omit<ViewMeta, "lastModified">;
  /** The bundle's on-disk inputs: metadata can come from an imported file. */
  inputs: BundleInput[];
}

class EmptyEsbuildOutputError extends Error {
  readonly viewPath: string;
  constructor(viewPath: string) {
    super(`esbuild produced no output for ${viewPath}`);
    this.name = "EmptyEsbuildOutputError";
    this.viewPath = viewPath;
  }
}

const cache = new Map<string, CacheEntry>();
const metaCache = new Map<string, MetaCacheEntry>();

/**
 * The public export names of a host module, read from the engine's own copy
 * (the frontend ships the same version). A hand list went stale: it lacked
 * `useSyncExternalStore`, `useLayoutEffect`, `useId` and
 * `useImperativeHandle`, so a bundled dependency (React Flow's zustand) found
 * `undefined` where the hook should be. `__SECRET_INTERNALS…` is not public.
 */
function hostExportNames(hostModule: object): string[] {
  return Object.keys(hostModule).filter((name) => name !== "default" && !name.startsWith("__"));
}

/**
 * A browser module that reads the host's copy from `window.<global>`: the
 * whole object as the default export (a plugin view bundle reaches React only
 * that way; see `hostModuleShim` in `src/scripts/build-cli/build/plugins.ts`)
 * plus one named export per public name.
 */
function hostGlobalShim(global: string, names: string[]): string {
  return [
    `const Host = window.${global};`,
    "export default Host;",
    ...names.map((name) => `export const ${name} = Host.${name};`),
    "",
  ].join("\n");
}

const REACT_SHIM = hostGlobalShim("__bbxReact", hostExportNames(React));

let reactDomShims: Promise<{ reactDom: string; reactDomClient: string }> | undefined;

/**
 * The `react-dom` shims, built on the first compile that needs them: every
 * `bbx` verb loads this module, and `react-dom` costs about 15 ms to import.
 * Under React 18 the `react-dom` object carries `createRoot`/`hydrateRoot`
 * too, so one host global serves both specifiers.
 */
function loadReactDomShims(): Promise<{ reactDom: string; reactDomClient: string }> {
  reactDomShims ??= Promise.all([import("react-dom"), import("react-dom/client")]).then(([dom, client]) => ({
    reactDom: hostGlobalShim("__bbxReactDOM", hostExportNames(dom.default)),
    reactDomClient: hostGlobalShim("__bbxReactDOM", hostExportNames(client.default)),
  }));
  return reactDomShims;
}

const JSX_RUNTIME_SHIM = `const React = window.__bbxReact;
function jsx(type, props, key) {
  const { children, ...rest } = props;
  if (key !== undefined) rest.key = key;
  if (children === undefined) return React.createElement(type, rest);
  return Array.isArray(children)
    ? React.createElement(type, rest, ...children)
    : React.createElement(type, rest, children);
}
export { jsx };
export const jsxs = jsx;
export const jsxDEV = jsx;
export const Fragment = React.Fragment;
export default { jsx, jsxs, jsxDEV, Fragment };`;

/**
 * Browser shims for the host modules a view shares with the running app:
 * `react` and its JSX runtimes read `window.__bbxReact`, `react-dom` and
 * `react-dom/client` read `window.__bbxReactDOM` (AgentViewRenderer installs
 * both before any view loads). A view that bundles a plugin view
 * (`beebox/plugins/<name>/view`) brings React Flow's portals, which need the
 * host's `react-dom`, not a second copy.
 */
const reactExternalPlugin: esbuild.Plugin = {
  name: "react-external",
  setup(build) {
    build.onResolve({ filter: /^react(-dom)?(\/.*)?$/ }, (args) => ({
      path: args.path,
      namespace: "react-shim",
    }));
    build.onLoad({ filter: /.*/, namespace: "react-shim" }, async (args) => {
      switch (args.path) {
        case "react":
          return { contents: REACT_SHIM, loader: "js" };
        case "react/jsx-runtime":
        case "react/jsx-dev-runtime":
          // Translate the automatic-runtime calling convention to createElement:
          // jsx/jsxs/jsxDEV pass children *inside* props and `key` as a separate
          // arg, while createElement reads children from its rest params and `key`
          // from config. Aliasing them directly (the old shim) passed a static
          // children array as a single child — triggering React's spurious
          // "unique key" dev warning for every multi-child view — and dropped
          // `key`. Spreading the children array as positional args restores both.
          return { contents: JSX_RUNTIME_SHIM, loader: "js" };
        case "react-dom":
          return { contents: (await loadReactDomShims()).reactDom, loader: "js" };
        case "react-dom/client":
          return { contents: (await loadReactDomShims()).reactDomClient, loader: "js" };
        default:
          return {
            errors: [{ text: `${args.path} is not available to a view; views import react, react/jsx-runtime, react-dom and react-dom/client` }],
          };
      }
    });
  },
};

/**
 * Browser shim for the public `beebox/view-widgets` specifier: resolve it
 * to the host's `window.__bbxViewWidgets` registry, mirroring the React shim.
 * The host (ViewRenderer) installs that global before any view loads. Node
 * builds externalize the bare specifier instead (resolved via the package
 * `exports` map — see compileView and `bbx view check`).
 */
const viewWidgetsExternalPlugin: esbuild.Plugin = {
  name: "view-widgets-external",
  setup(build) {
    build.onResolve({ filter: /^beebox\/view-widgets$/ }, (args) => ({
      path: args.path,
      namespace: "view-widgets-shim",
    }));
    build.onLoad({ filter: /.*/, namespace: "view-widgets-shim" }, () => ({
      contents: `const W = window.__bbxViewWidgets;
export const CardLink = W.CardLink;
export const CardRef = W.CardRef;
export const Markdown = W.Markdown;
export const readSourceRecords = W.readSourceRecords;`,
      loader: "js",
    }));
  },
};

function slugFromFilename(filename: string): string {
  return path.basename(filename, ".tsx");
}

/** With `withMap`, options for a source map beside the output, with paths relative to the view's directory. */
function sourceMapOptions(viewPath: string, withMap: boolean): Pick<esbuild.BuildOptions, "sourcemap" | "outfile"> {
  if (!withMap) return {};
  return { sourcemap: "external", outfile: viewPath.replace(/\.tsx$/, ".js") };
}

/** The bundle, and its source map when the build made one. */
function splitOutput(files: readonly esbuild.OutputFile[], viewPath: string): { output: string; map: string | undefined } {
  const map = files.find((file) => file.path.endsWith(".map"));
  const output = files.find((file) => file !== map);
  if (output === undefined) throw new EmptyEsbuildOutputError(viewPath);
  return { output: output.text, map: map?.text };
}

/**
 * Bundle a single view file with esbuild. Returns the compiled output or
 * throws — no metadata involved, so callers that only need JS (serving
 * `module.js`, the edit-time lint check, a figure sketch) don't pay for a
 * metadata import they don't use. `target` selects React resolution (browser
 * shim vs bare Node specifiers) — see {@link ViewCompileTarget}; defaults to
 * "browser". `outfile`, for a node build the caller writes to disk and
 * imports (a figure entry), is where it will be written: the inline source
 * map's paths are made relative to it and name the entry by its own file, so
 * a stack maps to the real source. `sourceMap` also returns the browser
 * build's source map, with paths relative to the view's directory; it does not
 * change `output`.
 */
export async function bundleView(
  viewPath: string,
  opts?: { target?: ViewCompileTarget; external?: string[]; cache?: boolean; outfile?: string; images?: boolean; sourceMap?: boolean }
): Promise<{ output: string; inputs: BundleInput[]; map?: string | undefined }> {
  const target = opts?.target ?? "browser";
  // The mtime+size cache is a freshness heuristic, not a guarantee: it misses a
  // same-length rewrite within one clock tick. It covers imported files too:
  // the entry records every on-disk input from esbuild's metafile. Callers that
  // must always reflect current disk state pass `cache: false`; a figure
  // sketch is cheap enough to redo per request, and that is strictly correct.
  const withMap = opts?.sourceMap === true;
  const useCache = opts?.cache ?? true;
  // Extra bare specifiers to leave unbundled. Figure sketches receive their
  // runtime library (p5/three/d3) as an argument from the harness; marking
  // those external means a stray `import p5` fails loudly at load instead of
  // esbuild trying (and failing) to resolve it from the attach dir.
  const extraExternal = opts?.external ?? [];
  const stat = await fs.stat(viewPath);
  const mtime = stat.mtimeMs;
  const size = stat.size;

  // Key the cache by target too: the browser and node builds of the same file
  // produce incompatible output (window shim vs bare imports), so sharing one
  // slot would let one target's compile poison the other's. Externals and the
  // outfile (it sets the source map's paths) go in the key as well, so the same
  // file compiled with and without them never collides.
  // The viewPath is always the final `:`-delimited segment — invalidateView
  // relies on that to sweep every key referencing a path.
  const images = opts?.images === true;
  const cacheKey = `${target}:${extraExternal.join(",")}:${opts?.outfile ?? ""}:${String(images)}:${String(withMap)}:${viewPath}`;
  if (useCache) {
    const cached = cache.get(cacheKey);
    if (cached && cached.mtime === mtime && cached.size === size && (await inputsUnchanged(cached.inputs))) {
      return { output: cached.output, inputs: cached.inputs, map: cached.map };
    }
  }

  const source = await fs.readFile(viewPath, "utf-8");

  // Node target: externalize React to bare specifiers and emit an inline source
  // map named by the box-relative path (views/<slug>.tsx), so a render-time
  // throw maps to the real source line. Browser target: the window-shim plugin.
  const reactConfig: Pick<esbuild.BuildOptions, "plugins" | "external" | "sourcemap"> =
    target === "node"
      ? {
          external: [
            "react",
            "react/jsx-runtime",
            "react/jsx-dev-runtime",
            // A box ships `react-dom` beside `react` (src/core/box/package.ts);
            // a plugin view's React Flow portals import it.
            "react-dom",
            "react-dom/client",
            // Resolved from a real box package's node_modules (box-package host)
            // or the engine's own (engine-hosted, via a temp symlink) — see
            // node-view-runtime.ts.
            "beebox/view-widgets",
            ...extraExternal,
          ],
          sourcemap: "inline",
        }
      : { plugins: [reactExternalPlugin, viewWidgetsExternalPlugin], external: extraExternal };
  const sourcefile = target === "node" && opts?.outfile === undefined ? path.join("views", path.basename(viewPath)) : path.basename(viewPath);

  const boxCodePlugins = await boxPlugins(viewPath, images);
  const { build } = await import("esbuild");
  const workingDir = process.cwd();
  const result = await build({
    stdin: {
      contents: source,
      loader: "tsx",
      resolveDir: path.dirname(viewPath),
      sourcefile,
    },
    bundle: true,
    format: "esm",
    target: "es2020",
    jsx: "automatic",
    write: false,
    ...(opts?.outfile === undefined ? {} : { outfile: opts.outfile }),
    ...reactConfig,
    ...sourceMapOptions(viewPath, withMap),
    plugins: [...boxCodePlugins, ...(reactConfig.plugins ?? [])],
    metafile: true,
    absWorkingDir: workingDir,
    // Surfacing compile errors is the caller's job (the route returns an
    // ErrorView module; the CLI prints the message); esbuild's own stderr
    // printout is redundant noise here.
    logLevel: "silent",
  });

  const { output, map } = splitOutput(result.outputFiles, viewPath);
  const inputs = await bundleInputs(result.metafile, workingDir);
  if (useCache) cache.set(cacheKey, { mtime, size, output, map, inputs });
  return { output, inputs, map };
}

/**
 * Get a view's metadata: name, description, dependencies, modes, layout,
 * rendersCardTypes. Compiles the view for the node target and imports the
 * real module in a subprocess (see `view-meta-import.ts`) rather than
 * regexing source text, so metadata reflects what the view actually exports
 * (computed values, not just string literals). Cached by a hash of the
 * view's source content, so repeated calls (e.g. `listViews` on every
 * `views.list` tRPC request) don't recompile/reimport an unchanged view.
 *
 * Never throws: a view that fails to compile or import degrades to a
 * filename + "Failed to compile" marker (see `listViews`) rather than
 * vanishing from the listing; one with an invalid metadata export (e.g. an
 * unknown `layout`) degrades the same way, with a marker naming the export.
 * Such a view keeps its claim on its card types (`claim.ts`), so its error shows
 * where the view was. Only an import that times out loses the claim: opening
 * that view could freeze the page.
 */
export async function getViewMeta(viewPath: string, opts?: { viewHost?: ViewHostContext }): Promise<ViewMeta> {
  // No host given means no box package hosts this compile — the engine does.
  const viewHost: ViewHostContext = opts?.viewHost ?? { kind: "engine-hosted" };
  const slug = slugFromFilename(viewPath);
  const fallback: Omit<ViewMeta, "lastModified"> = {
    name: slug,
    slug,
    description: "Failed to compile",
    dependencies: [],
    modes: ["page"],
    layout: "inset",
    rendersCardTypes: [],
    checkStates: [],
  };

  let mtimeIso: string;
  let source: string;
  try {
    const stat = await fs.stat(viewPath);
    mtimeIso = stat.mtime.toISOString();
    source = await fs.readFile(viewPath, "utf-8");
  } catch (_e) {
    // The file vanished (a race with glob/delete) or was never readable —
    // nothing to hash or compile; degrade without touching the cache.
    return { ...fallback, lastModified: new Date().toISOString() };
  }

  const hash = createHash("sha256").update(source).digest("hex");
  const cached = metaCache.get(viewPath);
  if (cached && cached.hash === hash && (await inputsUnchanged(cached.inputs))) {
    return { ...cached.meta, lastModified: mtimeIso };
  }

  let meta: Omit<ViewMeta, "lastModified">;
  let bundled: { output: string; inputs: BundleInput[] };
  try {
    bundled = await bundleView(viewPath, { target: "node" });
  } catch (e) {
    // Not cached: a failed build names no inputs, so the cache could not see a
    // fix in an imported file. The browser build names the view by its real
    // path; this one names it `views/<file>`.
    const loadError = (await lintViewFile(viewPath)) ?? errorMessage(e);
    return { ...fallback, ...claimOfBrokenView(viewPath, source), loadError, lastModified: mtimeIso };
  }
  try {
    const result = await importViewMetadata(bundled.output, viewHost);
    if (result === null) meta = fallback;
    else if ("threw" in result) meta = { ...fallback, ...claimOfBrokenView(viewPath, source), loadError: result.threw };
    else if ("invalid" in result) meta = { ...fallback, ...claimOfBrokenView(viewPath, source), description: `Invalid metadata export ${result.invalid}`, metadataError: `${result.invalid}` };
    else {
      const imported = result.meta;
      meta = {
        name: imported.name ?? slug,
        slug,
        description: imported.description ?? "",
        dependencies: imported.dependencies ?? [],
        modes: imported.modes ?? ["page"],
        layout: imported.layout ?? "inset",
        rendersCardTypes: imported.rendersCardTypes ?? [],
        checkStates: imported.checkStates ?? [],
      };
      rememberClaim(viewPath, meta);
    }
  } catch (_e) {
    // The import child could not be set up (a temp-directory failure): the
    // view itself is not known to be broken.
    meta = fallback;
  }

  metaCache.set(viewPath, { hash, meta, inputs: bundled.inputs });
  return { ...meta, lastModified: mtimeIso };
}

/**
 * Compile a single view file for serving/rendering and get its metadata.
 * Returns { output, meta } or throws if bundling for `target` fails —
 * callers that only need metadata (not the bundled output) should call
 * {@link getViewMeta} directly instead, which never throws.
 */
export async function compileView(
  viewPath: string,
  opts?: { target?: ViewCompileTarget; external?: string[]; viewHost?: ViewHostContext }
): Promise<{ output: string; meta: ViewMeta }> {
  const bundleOpts: { target?: ViewCompileTarget; external?: string[] } = {};
  if (opts?.target !== undefined) bundleOpts.target = opts.target;
  if (opts?.external !== undefined) bundleOpts.external = opts.external;
  const { output } = await bundleView(viewPath, bundleOpts);

  const metaOpts: { viewHost?: ViewHostContext } = {};
  if (opts?.viewHost !== undefined) metaOpts.viewHost = opts.viewHost;
  const meta = await getViewMeta(viewPath, metaOpts);

  return { output, meta };
}

/**
 * Edit-time compile check for the validation hooks: returns null if the view
 * compiles, or a human-readable error message otherwise. Compile only — no
 * execution, no type-check (the deeper signal is `bbx view check`), and no
 * metadata import (a syntax-checking hook shouldn't pay for a subprocess
 * import). Shared by the shell `bbx validate --hook` and the in-process
 * `cardValidatorHook` so both surface the same error. Uses the default
 * browser target — the exact compile the running app does.
 */
export async function lintViewFile(viewPath: string): Promise<string | null> {
  try {
    await bundleView(viewPath);
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/**
 * Resolve a box's views directory for its shape: `boxRoot/src/views`.
 * Delegates to `boxCodePaths`, the one place that predicate is defined
 * (`src/lib/box-shape.ts`).
 */
export async function resolveViewsDir(boxRoot: string): Promise<{ viewsDir: string; boxShape: BoxShape }> {
  const boxShape = await getBoxShape(boxRoot);
  return { viewsDir: boxCodePaths(boxShape).viewsDir, boxShape };
}

/**
 * List all views in a box, resolving the views directory from the box's
 * shape (`boxRoot/src/views`).
 *
 * A view that fails to compile or fails to import (including a subprocess
 * timeout — see `view-meta-import.ts`) still appears here, degraded to a
 * filename + "Failed to compile" marker (via `getViewMeta`, which never
 * throws) — never silently vanishes from the listing.
 */
export async function listViews(boxRoot: string): Promise<ViewMeta[]> {
  const { viewsDir, boxShape } = await resolveViewsDir(boxRoot);
  try {
    await fs.access(viewsDir);
  } catch (_e) {
    // fs.access throwing means the box has no views dir — a box with no
    // views is normal, so return an empty list. The error carries no
    // actionable info beyond "directory absent".
    return [];
  }

  const viewHost = boxPackageHost(boxShape);
  const files = await glob("*.tsx", { cwd: viewsDir });
  forgetMissingClaims(viewsDir, files);
  const metas: ViewMeta[] = [];
  for (const file of files) {
    const viewPath = path.join(viewsDir, file);
    metas.push(await getViewMeta(viewPath, { viewHost }));
  }
  return metas;
}

/**
 * Invalidate cache for a specific view file (every compile target AND every
 * externals combination — the figure route keys on `browser:p5,three,d3:<path>`,
 * which a fixed `browser::`/`node::` pair would miss) plus its metadata. The
 * viewPath is always the final `:`-delimited segment of a compile key, so sweep
 * every key ending in `:<viewPath>` rather than enumerating known prefixes.
 */
export function invalidateView(viewPath: string): void {
  const suffix = `:${viewPath}`;
  for (const key of cache.keys()) {
    if (key.endsWith(suffix)) cache.delete(key);
  }
  metaCache.delete(viewPath);
}
