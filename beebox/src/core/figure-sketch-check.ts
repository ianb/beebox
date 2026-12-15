/**
 * The figure contract check for a dapple figure's entry, shared by `bbx
 * figure run` and the figure card's module route (dapple box figures
 * plan, need 10). esbuild strips types, so without it a wrong style value (a
 * `cap` dapple does not have) would draw with no error.
 *
 * It type-checks the entry, the files it imports, and its exports against
 * dapple's TEA contract with `checkSketchTypes`. DOM types are on: the
 * entry's default export runs in a browser. That export, the figure factory,
 * takes the host's wrapped library and figure context, for which a box has no
 * type to import, so implicit-`any` parameters from the `export default` line
 * on are not errors. `@/…` imports resolve from the box root, as the bundler
 * resolves them (`webapp/views/compiler/box-imports.ts`).
 */
import { existsSync, promises as fs } from "node:fs";
import { createRequire } from "node:module";
import * as path from "node:path";
import { PACKAGE_ROOT } from "../lib/package-root.js";

/** Where a packed install keeps dapple's declarations (`tsconfig.declarations.dapple.json`). */
const SHIPPED_TYPES = path.join(PACKAGE_ROOT, "dist", "dapple");

/** No dapple types to check against: neither the workspace source nor the shipped declarations. */
export class FigureCheckUnavailableError extends Error {
  name = "FigureCheckUnavailableError";
  constructor(options: { cause: unknown }) {
    super(`cannot type-check the figure: this engine install has neither dapple's source nor its shipped declarations (${SHIPPED_TYPES})`, { cause: options.cause });
  }
}

/**
 * dapple's package directory for the check: the workspace package when
 * it resolves (the dev checkout and the server), else the declarations a
 * packed install ships. The CLI bundle inlines dapple, so its own module
 * URL does not point into the package.
 */
function dappleRoot(): string {
  try {
    // The root export is `src/exports/core.ts`.
    return path.resolve(path.dirname(createRequire(path.join(PACKAGE_ROOT, "package.json")).resolve("@ianb/dapple")), "..", "..");
  } catch (error) {
    if (existsSync(path.join(SHIPPED_TYPES, "tsconfig.json"))) return SHIPPED_TYPES;
    throw new FigureCheckUnavailableError({ cause: error });
  }
}

/** TS7006 and TS7031: a parameter, or a destructured one, with an implicit `any` type. */
const IMPLICIT_ANY_PARAM = new Set([7006, 7031]);

/**
 * The lines dapple's checker prints for a spelling the current contract
 * retired, each a whole line of an error's message:
 * `<call> was removed: <replacement>`, `msg.type "html" was added: …`,
 * `<name> was renamed to <name>`, and the loader's
 * `move the "params" export into accepts`.
 */
const RETIRED_LINE = /^\s*(?:dapple: )?(\S.*(?: was (?:removed|added): | was renamed to ).*|move the "\w+" export into accepts)$/mu;

/** The boundary check's line for an export the contract renamed: `the canvas export (renamed to size) does not fit the figure contract …`. */
const RENAMED_EXPORT = /^the (\w+) export \(renamed to (\w+)\) does not fit the figure contract/u;

/** The spelling a type error says the figure uses and the current dapple retired, or undefined. */
function retiredSpelling(message: string): string | undefined {
  const renamed = RENAMED_EXPORT.exec(message);
  if (renamed !== null) return `the ${renamed[1] ?? ""} export was renamed to ${renamed[2] ?? ""}`;
  return RETIRED_LINE.exec(message)?.[1];
}

/** The rename the type check cannot see: a factory's parameters are implicit `any`, so `cl.mountSketch(…)` fails only in the browser. */
const MOUNT_SKETCH = /\bmountSketch\s*\(/u;
const MOUNT_SKETCH_RENAMED = "mountSketch was renamed to mountFigure";

/** `file:line:col - error: …` for each `mountSketch(` call in the entry's source; a mention in a comment is not a call. */
function mountSketchLines(source: string, where: string): string[] {
  // Comments become spaces of the same length, so lines and columns stay true.
  const code = source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/gu, (comment) => comment.replace(/[^\n]/gu, " "));
  return code.split("\n").flatMap((text, i) => {
    const column = MOUNT_SKETCH.exec(text)?.index;
    return column === undefined ? [] : [`${where}:${i + 1}:${column + 1} - error: ${MOUNT_SKETCH_RENAMED}`];
  });
}

/** The check's outcome: clean, or the errors as text plus the first removed call any of them names. */
export type FigureSketchCheck =
  | { ok: true }
  | {
    ok: false;
    /** One `file:line:col - error …` line per error, paths relative to the box. */
    lines: string[];
    /** The errors in the entry itself (and any global one): `lines` without `shared`. */
    own: string[];
    /** The errors in files other than the entry (shared code, a helper), by box-relative file: a whole-box run prints each once. */
    shared: Array<{ file: string; lines: string[] }>;
    /** `d.cache was removed: use d.symbol …` or `View was renamed to DrawTools`, when an error names a spelling dapple retired: the figure was written for the earlier dapple. */
    removed: string | undefined;
  };

/** The box-docs name of dapple's migration note for the grouped `Msg` (its `history/2026-11-27-migration-msg-categories.md`), which a type error naming an old message type points to. */
export const DAPPLE_MSG_MIGRATION_DOC = "dapple-msg-categories.md";

/** The settings a box figure is checked with: DOM types, and `@/…` from the box root. */
function boxOptions(boxRoot: string): { packageRoot: string; dom: true; paths: Record<string, string[]>; migrationDoc: string } {
  // dapple's helper subpaths resolve here as the figure bundler resolves
  // them (webapp/views/compiler/dapple-helpers.ts): from the workspace
  // source, or a packed install's shipped declarations.
  return { packageRoot: dappleRoot(), dom: true, paths: { "@/*": [path.join(boxRoot, "*")] }, migrationDoc: `${DAPPLE_MSG_MIGRATION_DOC} (box-docs)` };
}

/** Type-check a dapple figure's entry (absolute path) against the figure contract. */
export async function checkFigureSketch(boxRoot: string, entry: string): Promise<FigureSketchCheck> {
  const { checkSketchTypes, formatSketchTypeError } = await import("@ianb/dapple/sketch-check");
  const source = await fs.readFile(entry, "utf8");
  const factoryLine = source.split("\n").findIndex((line) => /^export default\b/u.test(line)) + 1;
  const inFactory = (e: { file: string | undefined; line: number | undefined; code: number }): boolean =>
    factoryLine > 0 && e.file === entry && IMPLICIT_ANY_PARAM.has(e.code) && (e.line ?? 0) >= factoryLine;
  const errors = (await checkSketchTypes([entry], boxOptions(boxRoot))).filter((e) => !inFactory(e));
  const mountSketch = mountSketchLines(source, path.relative(boxRoot, entry));
  if (errors.length === 0 && mountSketch.length === 0) return { ok: true };
  const removed = errors.map((e) => retiredSpelling(e.message)).find((line) => line !== undefined) ?? (mountSketch.length > 0 ? MOUNT_SKETCH_RENAMED : undefined);
  const own: string[] = [];
  const shared = new Map<string, string[]>();
  for (const e of errors) {
    const line = formatSketchTypeError(e, boxRoot);
    if (e.file === undefined || e.file === entry) own.push(line);
    else {
      const file = path.relative(boxRoot, e.file);
      shared.set(file, [...(shared.get(file) ?? []), line]);
    }
  }
  own.push(...mountSketch);
  return { ok: false, lines: [...errors.map((e) => formatSketchTypeError(e, boxRoot)), ...mountSketch], own, shared: [...shared].map(([file, lines]) => ({ file, lines })), removed };
}

/**
 * Type-check shared code on its own (absolute paths), with the settings a
 * figure's imports get; no figure contract. One `file:line:col - error TS…`
 * line per error.
 */
export async function checkFigureHelpers(boxRoot: string, files: readonly string[]): Promise<string[]> {
  const { checkSketchTypes, formatSketchTypeError } = await import("@ianb/dapple/sketch-check");
  return (await checkSketchTypes([], { ...boxOptions(boxRoot), helpers: files })).map((e) => formatSketchTypeError(e, boxRoot));
}
