/**
 * The bytes a bundle was compiled from, recorded while esbuild loads them:
 * the entry string `bundleView` reads, each other code file through a
 * recording `onLoad` that reads it once and hands those same bytes to
 * esbuild, and each image through canvas-loop's image plugin's `loaded`
 * callback. A file edited during the build is therefore hashed as esbuild
 * got it, never as a stat taken afterwards finds it. Ids are logical and
 * target-independent, so the browser compile (the figure route) and the
 * Node compile (`bbx figure stills`) of one sketch record the same list.
 *
 * Plan: plan:canvas-loop-tiles, Track 3.
 */
import type * as esbuild from "esbuild";
import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { PACKAGE_ROOT } from "../../../lib/package-root.js";
import { findBoxRoot } from "../../../lib/paths/core.js";
import { boxRootImportsPlugin } from "./box-imports.js";
import { canvasLoopHelpersPlugin, canvasLoopRoots } from "./canvas-loop-helpers.js";

/** One file a bundle read: its logical id and the SHA-256 of the bytes esbuild got. */
export interface BundleSource {
  id: string;
  sha256: string;
}

/** esbuild's own default loader for each extension a box bundle can load as code or data. */
const LOADERS: Readonly<Record<string, esbuild.Loader>> = {
  ".ts": "ts", ".mts": "ts", ".cts": "ts", ".tsx": "tsx",
  ".js": "js", ".mjs": "js", ".cjs": "js", ".jsx": "jsx",
  ".json": "json", ".css": "css", ".txt": "text",
};

function loaderFor(file: string): esbuild.Loader | undefined {
  if (file.endsWith(".module.css")) return "local-css";
  return LOADERS[path.extname(file)];
}

/** Where ids are taken from: the box (box-relative), canvas-loop's source or shipped helpers (`canvas-loop:`), the engine (`engine:`). */
export interface SourceRoots {
  /** The box root, real, or null for a view outside a box. */
  box: string | null;
  /** canvas-loop's package roots, real. */
  canvasLoop: readonly string[];
  /** The engine package root, real. */
  engine: string;
}

const under = (root: string, file: string): string | undefined => {
  const rel = path.relative(root, file);
  return rel === "" || rel.startsWith("..") || path.isAbsolute(rel) ? undefined : rel.split(path.sep).join("/");
};

/** The logical id of a real file path: box-relative, `canvas-loop:<path>`, `engine:<path>`, or the absolute path. */
export function sourceId(file: string, roots: SourceRoots): string {
  const inBox = roots.box === null ? undefined : under(roots.box, file);
  if (inBox !== undefined) return inBox;
  for (const root of roots.canvasLoop) {
    const rel = under(root, file);
    if (rel !== undefined) return `canvas-loop:${rel}`;
  }
  const inEngine = under(roots.engine, file);
  return inEngine === undefined ? file : `engine:${inEngine}`;
}

export const sha256 = (bytes: string | Uint8Array): string => createHash("sha256").update(bytes).digest("hex");

/** A recorder for one build: `plugin` goes last in the plugin list (after any image plugin), `record` takes the entry and image bytes. */
export interface SourceRecorder {
  plugin: esbuild.Plugin;
  record: (file: string, bytes: string | Uint8Array) => void;
  /** What was recorded, sorted by id. */
  sources: () => BundleSource[];
}

export function sourceRecorder(roots: SourceRoots): SourceRecorder {
  const byId = new Map<string, string>();
  const record = (file: string, bytes: string | Uint8Array): void => {
    byId.set(sourceId(file, roots), sha256(bytes));
  };
  const plugin: esbuild.Plugin = {
    name: "record-sources",
    setup(build) {
      build.onLoad({ filter: /.*/, namespace: "file" }, async (args) => {
        const loader = loaderFor(args.path);
        // No default loader for this extension: esbuild refuses the file with its own message, and nothing is built.
        if (loader === undefined) return null;
        const bytes = await fs.readFile(args.path);
        record(args.path, bytes);
        return { contents: bytes, loader };
      });
    },
  };
  return { plugin, record, sources: () => [...byId].map(([id, hash]) => ({ id, sha256: hash })).toSorted((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) };
}

/**
 * The plugins box code is bundled with: `@/` imports from the box root,
 * canvas-loop's helper subpaths, and with `images` (a figure, for the route
 * and `bbx figure run`) image files as their bytes, relative or by `@/`,
 * checked to lie inside the box. Other views get no image loader, so esbuild
 * refuses the import there. Last, the recorder of every file's bytes
 * (`sourceRecorder`), which the image plugin also reports to.
 */
export async function boxPlugins(viewPath: string, images: boolean): Promise<{ plugins: esbuild.Plugin[]; recorder: SourceRecorder }> {
  const boxRoot = await findBoxRoot(path.dirname(viewPath));
  const { HELPERS, imageBytesPlugin } = await import("@ianbicking/canvas-loop/sketch-check");
  const recorder = sourceRecorder({ box: boxRoot === null ? null : await fs.realpath(boxRoot), canvasLoop: canvasLoopRoots(), engine: await fs.realpath(PACKAGE_ROOT) });
  const imagePlugin = images && boxRoot !== null ? [imageBytesPlugin(boxRoot, { loaded: ({ path: file, bytes }) => recorder.record(file, bytes) })] : [];
  return { plugins: [boxRootImportsPlugin(boxRoot), canvasLoopHelpersPlugin(HELPERS), ...imagePlugin, recorder.plugin], recorder };
}
