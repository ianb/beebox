// The pure helper subpaths a sketch may import as values, and where each one's
// source lives relative to the package root. Data only, no Node APIs: the
// sketch type check, the CLI's loader, the page bundler, the import lint, and
// Bee Box's figure check and bundler all read this one list, so they cannot
// disagree about what a sketch may import.

/** The helper subpaths: `@ianbicking/canvas-loop/<name>`. Each is pure (docs/helpers.md). */
export const HELPERS = ["motion", "random", "geometry", "color", "creature", "pixel"] as const;
export type HelperName = (typeof HELPERS)[number];

/** The package name sketches import. */
export const PACKAGE = "@ianbicking/canvas-loop";

/** Every name a sketch may import, and its source file relative to the package root, without `.ts`. */
export const SKETCH_IMPORT_PATHS: Readonly<Record<string, string>> = {
  [PACKAGE]: "src/exports/core",
  ...Object.fromEntries(HELPERS.map((name) => [`${PACKAGE}/${name}`, `src/exports/${name}`])),
};

/** A regular expression source matching exactly the names a sketch may import. Go-regexp compatible (esbuild filters), so no lookbehind and no flags. */
export const SKETCH_IMPORT_PATTERN = `^@ianbicking/canvas-loop(/(${HELPERS.join("|")}))?$`;

/** The image file extensions a sketch may import, as the file's bytes (docs/draw-images.md), each in lower or upper case (`.jpg`, `.JPG`; not `.Jpg`). */
export const IMAGE_EXTENSIONS = ["png", "webp", "avif", "jpg", "jpeg"] as const;

/**
 * A regular expression source matching a path that ends in an image extension, all lower or all upper case.
 * Go-regexp compatible, as `SKETCH_IMPORT_PATTERN`: esbuild's filters, the Node import hook, the import lint and checkpoints share it.
 */
export const IMAGE_FILE_PATTERN = `\\.(${[...IMAGE_EXTENSIONS, ...IMAGE_EXTENSIONS.map((e) => e.toUpperCase())].join("|")})$`;

/** The largest image file a resolver inlines: 4 MB. */
export const MAX_IMAGE_FILE_BYTES = 4_000_000;
