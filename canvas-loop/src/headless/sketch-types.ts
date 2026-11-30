// The sketch contract check (`checkSketchTypes`): one TypeScript program over
// the given sketch files, what they import, and one boundary file per sketch
// that checks its exports together against `TeaModule<D, M>` (`M` from `init`'s
// return type, `D` from `typeof params`). `cli run` runs it before it loads a
// sketch, and `examples check` runs it once over every example.
//
// It uses the TypeScript 7 compiler through its API, in the compiler's Go
// process, loaded on first use. The config and the boundary files are virtual:
// the API's file system callbacks serve them, and every other read falls back
// to the disk. The program holds only the sketches, their imports, canvas-loop's
// root export and the ES2023 library files.
import { SKETCH_IMPORT_PATHS } from "../core/helper-modules.js";

import { readFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { REPLACEMENTS, STATEMENT_DRAW } from "../scene/errors.js";
import { CliError } from "./errors.js";

/** The helper subpaths a sketch may import, for hosts that bundle sketches themselves (Bee Box figures). */
export { HELPERS, IMAGE_EXTENSIONS, type HelperName } from "../core/helper-modules.js";
/** The checked image loader, for hosts that bundle sketches themselves (Bee Box figures). */
export { imageBytesPlugin, ImageImportError } from "./image-file.js";

/** Where the image module declarations live, relative to the package root (shipped beside the other declarations). */
const IMAGE_DECLARATIONS = "src/exports/images.d.ts";

/** canvas-loop's package directory, found from this module's place in it. */
const PACKAGE_ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** Options for {@link checkSketchTypes}. */
export interface SketchTypeOptions {
  /**
   * canvas-loop's package directory, which holds its `tsconfig.json` and
   * `src/`. Needed when this module runs bundled into another program, where
   * its own URL no longer points into the package. Default: found from that URL.
   */
  packageRoot?: string;
  /**
   * Add the DOM library, for sketch files whose other code runs in a browser:
   * a box figure's default export calls `matchMedia`. Default: no DOM types.
   */
  dom?: boolean;
  /**
   * More module path mappings, beside `@ianbicking/canvas-loop`'s: a box maps
   * `@/*` to its root, as its bundler resolves it. Default: none.
   */
  paths?: Readonly<Record<string, readonly string[]>>;
  /**
   * More files to type-check in the same program, with no contract on their
   * exports: shared code checked on its own, whether or not a sketch imports
   * it. Default: none.
   */
  helpers?: readonly string[];
  /**
   * The migration note an error naming a removed message type points to.
   * Default: its path in the canvas-loop checkout; a box names its box-docs copy.
   */
  migrationDoc?: string;
}

/** Where the note for the `Msg` regrouping lives in the canvas-loop checkout. */
export const MSG_MIGRATION_DOC = "canvas-loop/migrations/msg-categories.md";

/** The message types the regrouping removed, as a TypeScript message quotes them (`Type '"mousedown"' is not comparable …`, or `'mousedown'`). */
const OLD_MSG_TYPE = /["'](mousedown|mouseup|mousemove|mouseleave|keydown|keyup)["']/u;
/**
 * An old message type used as one in source: `case "mousedown"`, `type: "keydown"`
 * (an `Extract<Msg, …>` that became `never`), `msg.type === "keyup"`. Read when
 * a file's errors name none (an `Extract` that became `never` reports only `never`).
 */
const OLD_MSG_USE = /(?:\bcase\s+|\btype\s*:\s*|\.type\s*[!=]==?\s*)["'](mousedown|mouseup|mousemove|mouseleave|keydown|keyup)["']/u;

/** The line added to the first error that names a removed message type, in the `<call> was removed: <replacement>` form hosts look for. */
export function msgMigrationHint(oldType: string, doc: string): string {
  return `msg.type "${oldType}" was removed: input messages are grouped now ({ type: "pointer", phase: "down" }, { type: "key", phase: "down" }); migrate the sketch by ${doc}`;
}

/**
 * The errors, with the migration hint appended once per file: to its first
 * error that names a removed message type, or else, when the file's source
 * uses one as a message type, to its first error about `never`.
 */
function withMigrationHint(errors: SketchTypeError[], a: { doc: string; textOf: (file: string) => string }): SketchTypeError[] {
  const named = new Map<string | undefined, { index: number; old: string }>();
  for (const [index, e] of errors.entries()) {
    const old = OLD_MSG_TYPE.exec(e.message)?.[1];
    if (old !== undefined && !named.has(e.file)) named.set(e.file, { index, old });
  }
  for (const [index, e] of errors.entries()) {
    // Only an error about `never` (what an old-name `Extract` becomes), so an unrelated error in a file that merely mentions an old name is not called outdated.
    if (e.file === undefined || named.has(e.file) || !/'never'/u.test(e.message)) continue;
    const old = OLD_MSG_USE.exec(a.textOf(e.file))?.[1];
    if (old !== undefined) named.set(e.file, { index, old });
  }
  const at = new Map([...named.values()].map((n) => [n.index, n.old]));
  return errors.map((e, i) => {
    const old = at.get(i);
    return old === undefined ? e : { ...e, message: `${e.message}\n  ${msgMigrationHint(old, a.doc)}` };
  });
}

// `Msg` gained `html` (plan:canvas-loop-html-layer): an exhaustive `update` switch that does not name it no longer
// returns on every path (TS2366 with a return annotation, TS7030 without, and then the contract check's error).
const NO_ENDING_RETURN: ReadonlySet<number> = new Set([2366, 7030]);

/** The line added to an `update` that misses the `html` message, in the form hosts lift into an "outdated" notice. */
export function htmlMigrationHint(doc: string): string {
  return `msg.type "html" was added: popups and buttons send { type: "html" } messages; add case "html" to update's switch (return the model if the sketch draws none), as ${doc} says`;
}

/** `update`'s lines in `text` (1-based, its declaration to the next line that closes a top-level block) and its source. */
function updateBody(text: string): { start: number; end: number; body: string } | undefined {
  const lines = text.split("\n");
  const start = lines.findIndex((l) => /^\s*export\s+(?:function\s+update\b|const\s+update\s*[:=])/u.test(l));
  if (start === -1) return undefined;
  const close = lines.findIndex((l, i) => i > start && /^\};?\s*$/u.test(l));
  const end = close === -1 ? lines.length - 1 : close;
  return { start: start + 1, end: end + 1, body: lines.slice(start, end + 1).join("\n") };
}

/** `errors` with the hint on the first one per file that comes from an `update` whose own body names no `"html"`. */
function withHtmlHint(errors: SketchTypeError[], a: { doc: string; textOf: (file: string) => string }): SketchTypeError[] {
  const hinted = new Set<string>();
  return errors.map((e) => {
    const update = e.file === undefined || hinted.has(e.file) ? undefined : updateBody(a.textOf(e.file));
    // Only a switch on the message type with no `case "html"` and no `default:` (which covers html already, so its error is another one).
    if (e.file === undefined || update === undefined || /\bcase\s+["']html["']/u.test(update.body) || /\bdefault\s*:/u.test(update.body) || !/\bswitch\s*\(\s*msg\.type\s*\)/u.test(update.body)) return e;
    const inUpdate = NO_ENDING_RETURN.has(e.code) && e.line !== undefined && e.line >= update.start && e.line <= update.end;
    if (!inUpdate && !(e.line === undefined && e.message.startsWith('the export "update" does not fit the sketch contract'))) return e;
    hinted.add(e.file);
    return { ...e, message: `${e.message}\n  ${htmlMigrationHint(a.doc)}` };
  });
}

/** One error the compiler reports for a sketch, its imports, or its exports. */
export interface SketchTypeError {
  /** Absolute path of the file the error is in: for an error in the exports, the sketch; undefined for a global error. */
  file: string | undefined;
  /** 1-based line and column of the error's start; undefined for a global error and for an error in the exports. */
  line: number | undefined;
  column: number | undefined;
  /** The TypeScript error code (TS2322 is 2322). */
  code: number;
  /** The message with its chained detail lines, indented as `tsc` prints them. */
  message: string;
}

/** The exports the boundary file checks, each on its own line so an error names the export. */
const CHECKED_EXPORTS = [
  'the export "init"',
  'the export "update"',
  'the export "draw"',
  "the params, canvas, keys, gestures, images, stills, sound or activity export",
] as const;

/**
 * The boundary file for one sketch: its exports, typed by the contract. The
 * members are checked one by one so each error names its export; `M` and `D`
 * come from the sketch, so `update` and `draw` must agree with `init` on the
 * model and with `params` on the parameters.
 */
function boundarySource(importPath: string): string {
  return [
    'import type { CanvasSize, GesturesDecl, KeysDecl, ParamsDecl, TeaModule } from "@ianbicking/canvas-loop";',
    `import * as sketch from ${JSON.stringify(importPath)};`,
    "type D = typeof sketch extends { readonly params: infer P extends ParamsDecl } ? P : Record<never, never>;",
    "type M = ReturnType<typeof sketch.init>;",
    // TeaModule's members are methods, whose parameters TypeScript compares both ways; as function types they are compared strictly.
    "type Fn<F> = F extends (...args: infer A) => infer R ? (...args: A) => R : never;",
    "type Contract = TeaModule<D, M>;",
    // These four lines match CHECKED_EXPORTS, in order.
    'export const init: Fn<Contract["init"]> = sketch.init;',
    'export const update: Fn<Contract["update"]> = sketch.update;',
    'export const draw: Fn<Contract["draw"]> = sketch.draw;',
    // The index signature keeps this all-optional target from being a weak type, which a sketch exporting none of these would fail (TS2559).
    'export const rest: { readonly [name: string]: unknown; params?: ParamsDecl; canvas?: CanvasSize; keys?: KeysDecl; gestures?: GesturesDecl; images?: Contract["images"]; stills?: Contract["stills"]; sound?: Fn<Contract["sound"]>; activity?: Fn<Contract["activity"]> } = sketch;',
    "",
  ].join("\n");
}
/** The 1-based line of the first checked export in every boundary file. */
const FIRST_CHECKED_LINE = boundarySource("").split("\n").findIndex((l) => l.startsWith("export const init")) + 1;

function importPathFor(sketch: string, virtualDir: string): string {
  const rel = relative(virtualDir, sketch).split(sep).join("/").replace(/\.tsx?$/u, ".js");
  return rel.startsWith(".") ? rel : `./${rel}`;
}

/** The config: canvas-loop's own compiler options, the bundler resolution that `tsx` and esbuild use, no ambient types. */
function configSource(files: readonly string[], options: { root: string; dom: boolean; paths: Readonly<Record<string, readonly string[]>> }): string {
  const { root, dom, paths } = options;
  return JSON.stringify({
    extends: join(root, "tsconfig.json"),
    compilerOptions: {
      noEmit: true,
      incremental: false,
      module: "preserve",
      moduleResolution: "bundler",
      types: [],
      // A sketch may import a helper by its `.ts` name, as the bundler allows.
      allowImportingTsExtensions: true,
      ...(dom ? { lib: ["ES2023", "DOM"] } : {}),
      paths: { ...paths, ...Object.fromEntries(Object.entries(SKETCH_IMPORT_PATHS).map(([name, rel]) => [name, [join(root, rel)]])) },
    },
    include: [],
    // The image module declarations (`import photo from "./photo.png"` is its bytes).
    files: [join(root, IMAGE_DECLARATIONS), ...files],
  });
}

interface Located {
  line: number;
  column: number;
}

function locate(text: string, pos: number): Located {
  const before = text.slice(0, pos);
  const lineStart = before.lastIndexOf("\n") + 1;
  return { line: before.split("\n").length, column: pos - lineStart + 1 };
}

interface ChainedDiagnostic {
  readonly text: string;
  readonly messageChain?: readonly ChainedDiagnostic[] | undefined;
}

function flatten(diagnostic: ChainedDiagnostic, depth: number): string {
  const lines = [`${"  ".repeat(depth)}${diagnostic.text}`];
  for (const child of diagnostic.messageChain ?? []) lines.push(flatten(child, depth + 1));
  return lines.join("\n");
}

/**
 * A removed View member the compiler cannot find, or a `draw` that returns
 * nothing, gets what replaces it, as the recorder's `RemovedCallError` would
 * say. The added line reads `<call> was removed: <replacement>`. A `draw` that
 * returns a `Drawing` (which may be undefined) is told to wrap it in a list.
 */
function withReplacement(message: string): string {
  if (message.includes("Type 'void' is not assignable to type 'RootDrawing'")) return `${message}\n  ${STATEMENT_DRAW.call} was removed: ${STATEMENT_DRAW.replacement}`;
  if (message.includes("Type 'undefined' is not assignable to type 'RootDrawing'")) return `${message}\n  a Drawing may be undefined, which draw may not return (it means a draw that forgot to return); return a list instead: return [tree(v, model)]`;
  const name = /^Property '(\w+)' does not exist on type 'View'/u.exec(message)?.[1];
  const call = `v.${name ?? ""}`;
  return name !== undefined && Object.hasOwn(REPLACEMENTS, call) ? `${message}\n  ${call} was removed: ${Reflect.get(REPLACEMENTS, call)}` : message;
}

/**
 * Type-check sketch files and each one's exports against the TEA contract.
 * Returns every error in the sketches, the files they import, their
 * exports and any `helpers`, in one list; empty when all are clean. Paths may be relative to
 * the working directory.
 */
export async function checkSketchTypes(files: readonly string[], options?: SketchTypeOptions): Promise<SketchTypeError[]> {
  const root = options?.packageRoot ?? PACKAGE_ROOT;
  // The virtual directory that holds the config and the boundary files. Nothing is written there.
  const virtualDir = join(root, ".sketch-check");
  const configPath = join(virtualDir, "tsconfig.json");
  const sketches = files.map((f) => resolve(f));
  const virtual = new Map<string, string>();
  const boundaryOf = new Map<string, string>();
  for (const [i, sketch] of sketches.entries()) {
    const path = join(virtualDir, `contract-${i}.ts`);
    virtual.set(path, boundarySource(importPathFor(sketch, virtualDir)));
    boundaryOf.set(path, sketch);
  }
  const helpers = (options?.helpers ?? []).map((f) => resolve(f));
  virtual.set(configPath, configSource([...sketches, ...helpers, ...boundaryOf.keys()], { root, dom: options?.dom === true, paths: options?.paths ?? {} }));

  const { API, DiagnosticCategory } = await import("@typescript/native/unstable/sync");
  const api = new API({
    cwd: root,
    fs: {
      readFile: (name) => virtual.get(name),
      fileExists: (name) => (virtual.has(name) ? true : undefined),
      directoryExists: (name) => (name === virtualDir ? true : undefined),
      getAccessibleEntries: (name) => (name === virtualDir ? { files: [...virtual.keys()].map((p) => relative(virtualDir, p)), directories: [] } : undefined),
      realpath: (name) => (virtual.has(name) || name === virtualDir ? name : undefined),
    },
  });
  try {
    const snapshot = api.updateSnapshot({ openProjects: [configPath] });
    try {
      const project = snapshot.getProject(configPath);
      if (project === undefined) throw new CliError({ detail: `TypeScript did not load the sketch check's program (${configPath})` });
      const { program } = project;
      const diagnostics = [
        ...program.getConfigFileParsingDiagnostics(),
        ...program.getProgramDiagnostics(),
        ...program.getSyntacticDiagnostics(),
        ...program.getGlobalDiagnostics(),
        ...program.getSemanticDiagnostics(),
      ].filter((d) => d.category === DiagnosticCategory.Error);
      const texts = new Map<string, string>();
      const textOf = (file: string): string => {
        const known = virtual.get(file) ?? texts.get(file);
        if (known !== undefined) return known;
        const read = readFileSync(file, "utf8");
        texts.set(file, read);
        return read;
      };
      const hints = { doc: options?.migrationDoc ?? MSG_MIGRATION_DOC, textOf };
      return withHtmlHint(withMigrationHint(diagnostics.map((d): SketchTypeError => {
        const message = withReplacement(flatten(d, 0));
        const file = d.fileName;
        if (file === undefined) return { file: undefined, line: undefined, column: undefined, code: d.code, message };
        const sketch = boundaryOf.get(file);
        if (sketch !== undefined) {
          const which = CHECKED_EXPORTS[locate(textOf(file), d.pos).line - FIRST_CHECKED_LINE] ?? "an export";
          return { file: sketch, line: undefined, column: undefined, code: d.code, message: `${which} does not fit the sketch contract (TeaModule, with the model init returns and the declared params): ${message}` };
        }
        const at = locate(textOf(file), d.pos);
        return { file, line: at.line, column: at.column, code: d.code, message };
      }), hints), hints);
    } finally {
      snapshot.dispose();
    }
  } finally {
    api.close();
  }
}

/** One error as `file:line:col - error TS1234: message`, the file relative to `cwd` when it is inside it. */
export function formatSketchTypeError(error: SketchTypeError, cwd: string): string {
  const rel = error.file === undefined ? undefined : relative(cwd, error.file);
  const shown = rel === undefined || rel.startsWith("..") ? error.file : rel;
  const where = shown === undefined ? "" : `${shown}${error.line === undefined ? "" : `:${error.line}:${error.column ?? 1}`} - `;
  return `${where}error TS${error.code}: ${error.message}`;
}
