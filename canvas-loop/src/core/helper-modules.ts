// The pure helper subpaths a sketch may import as values, and where each one's
// source lives relative to the package root. Data only, no Node APIs: the
// sketch type check, the CLI's loader, the page bundler, the import lint, and
// Bee Box's figure check and bundler all read this one list, so they cannot
// disagree about what a sketch may import.

/** The helper subpaths: `@ianbicking/canvas-loop/<name>`. Each is pure (TEA.md, "Helpers"). */
export const HELPERS = ["motion", "random", "geometry", "color", "creature"] as const;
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
