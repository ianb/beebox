// An image import becomes the file's bytes (docs/draw-images.md), through one
// checked load step every resolver shares: canonicalize the resolved path,
// check it lies inside the allowed root (whole path segments), open it
// without blocking (a FIFO named photo.png must not hang a server), require a
// regular file, read at most `MAX_IMAGE_FILE_BYTES`, and return the bytes. The Node import hook (sketch-imports.ts) loads them
// as a module; esbuild builds (the page bundler, the dev demo, Bee Box's
// figure compiler) use `imageBytesPlugin`, whose `onLoad` returns them with
// esbuild's `binary` loader. A plain `loader: { ".png": "binary" }` entry is
// not used: it checks nothing.
import { closeSync, constants, existsSync, fstatSync, openSync, readSync, realpathSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import type { Plugin } from "esbuild";
import { IMAGE_FILE_PATTERN, MAX_IMAGE_FILE_BYTES } from "../core/helper-modules.js";

/** An image import that cannot be inlined: missing, outside its root, or too large. */
export class ImageImportError extends Error {
  name = "ImageImportError";
  constructor(options: { file: string; detail: string }) {
    super(`image import ${options.file}: ${options.detail}`);
  }
}

function realOrThrow(file: string): string {
  try {
    return realpathSync(file);
  } catch (error) {
    throw new ImageImportError({ file, detail: `no such file (${error instanceof Error ? error.message : String(error)})` });
  }
}

/** `file`'s canonical path, which must lie inside `root`'s, compared by whole path segments (so `..photo.png` inside the root is inside). */
export function checkedImagePath(a: { file: string; root: string }): string {
  const real = realOrThrow(a.file);
  const rel = relative(realpathSync(a.root), real);
  if (rel === "" || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) throw new ImageImportError({ file: a.file, detail: `it resolves outside ${a.root}` });
  return real;
}

/** The bytes of image `file`: inside `root` once both are canonical (`checkedImagePath`), a regular file, and at most `MAX_IMAGE_FILE_BYTES`. */
export function readImageFile(a: { file: string; root: string }): Uint8Array {
  const real = checkedImagePath(a);
  const fd = openSync(real, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) throw new ImageImportError({ file: a.file, detail: "it is not a regular file" });
    if (stat.size > MAX_IMAGE_FILE_BYTES) throw new ImageImportError({ file: a.file, detail: `it is over the ${MAX_IMAGE_FILE_BYTES / 1_000_000} MB an image file may be` });
    // One byte more than the limit, so an over-limit file is known without reading the rest.
    const buffer = Buffer.alloc(MAX_IMAGE_FILE_BYTES + 1);
    let size = 0;
    for (let n = -1; n !== 0 && size < buffer.length; size += n) n = readSync(fd, buffer, size, buffer.length - size, size);
    if (size > MAX_IMAGE_FILE_BYTES) throw new ImageImportError({ file: a.file, detail: `it is over the ${MAX_IMAGE_FILE_BYTES / 1_000_000} MB an image file may be` });
    return new Uint8Array(buffer.subarray(0, size));
  } finally {
    closeSync(fd);
  }
}

/** An ES module whose default export is `bytes`, for the Node import hook. */
export function imageModuleSource(bytes: Uint8Array): string {
  return `const b = atob(${JSON.stringify(Buffer.from(bytes).toString("base64"))});\nexport default Uint8Array.from(b, (c) => c.charCodeAt(0));\n`;
}

/**
 * The esbuild plugin: a relative image import resolves beside its importer
 * and loads as its checked bytes. The allowed root is `root` when given (a
 * box's root, which `@/` imports resolved by another plugin share), else the
 * importer's directory; without `root`, an image reached any other way is refused.
 * `loaded`, when given, is told each file's path and the bytes handed to
 * esbuild (a host hashes what the build read).
 */
export function imageBytesPlugin(root: string | undefined, opts?: { loaded?: (a: { path: string; bytes: Uint8Array }) => void }): Plugin {
  return {
    name: "canvas-loop-image-bytes",
    setup(build) {
      // eslint-disable-next-line security/detect-non-literal-regexp -- built from helper-modules.ts's fixed list, not from input
      const filter = new RegExp(IMAGE_FILE_PATTERN);
      build.onResolve({ filter }, (args) => {
        if (!args.path.startsWith(".")) return null;
        const file = resolve(args.resolveDir, args.path);
        if (!existsSync(file)) return { errors: [{ text: `"${args.path}": no such image file beside ${args.importer}` }] };
        return { path: file, pluginData: { root: root ?? args.resolveDir } };
      });
      build.onLoad({ filter, namespace: "file" }, (args) => {
        const data: unknown = args.pluginData;
        const given: unknown = typeof data === "object" && data !== null ? Reflect.get(data, "root") : undefined;
        const allowed = typeof given === "string" ? given : root;
        if (allowed === undefined) return { errors: [{ text: `${args.path}: an image is imported only from beside the sketch (import photo from "./photo.png")` }] };
        try {
          const bytes = readImageFile({ file: args.path, root: allowed });
          opts?.loaded?.({ path: args.path, bytes });
          return { contents: bytes, loader: "binary" };
        } catch (error) {
          if (error instanceof ImageImportError) return { errors: [{ text: error.message }] };
          throw error;
        }
      });
    },
  };
}
