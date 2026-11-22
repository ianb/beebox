// An image import becomes the file's bytes (TEA.md, "Images"), through one
// checked load step every resolver shares: canonicalize the resolved path,
// check it lies inside the allowed root, read at most `MAX_IMAGE_FILE_BYTES`,
// and return the bytes. The Node import hook (sketch-imports.ts) loads them
// as a module; esbuild builds (the page bundler, the dev demo, Bee Box's
// figure compiler) use `imageBytesPlugin`, whose `onLoad` returns them with
// esbuild's `binary` loader. A plain `loader: { ".png": "binary" }` entry is
// not used: it checks nothing.
import { closeSync, existsSync, openSync, readSync, realpathSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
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

/** The bytes of image `file`, which must lie inside `root` once both are canonical, and be at most `MAX_IMAGE_FILE_BYTES`. */
export function readImageFile(a: { file: string; root: string }): Uint8Array {
  const real = realOrThrow(a.file);
  const rel = relative(realpathSync(a.root), real);
  if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) throw new ImageImportError({ file: a.file, detail: `it resolves outside ${a.root}` });
  const fd = openSync(real, "r");
  try {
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
 */
export function imageBytesPlugin(root: string | undefined): Plugin {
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
          return { contents: readImageFile({ file: args.path, root: allowed }), loader: "binary" };
        } catch (error) {
          if (error instanceof ImageImportError) return { errors: [{ text: error.message }] };
          throw error;
        }
      });
    },
  };
}
