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
import { SKETCH_IMPORT_PATHS } from "./sketch-imports.js";
import { readFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { REPLACEMENTS, STATEMENT_DRAW } from "../scene/errors.js";
import { CliError } from "./errors.js";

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
   * Whether the sketch may import the `/motion` helpers. A host whose bundler
   * does not provide them (a Bee Box figure) says false, so the check refuses
   * the import instead of passing a sketch that then fails to build.
   * Default: true.
   */
  motion?: boolean;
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
const CHECKED_EXPORTS = ['the export "init"', 'the export "update"', 'the export "draw"', "the params, canvas, sound or activity export"] as const;

/**
 * The boundary file for one sketch: its exports, typed by the contract. The
 * members are checked one by one so each error names its export; `M` and `D`
 * come from the sketch, so `update` and `draw` must agree with `init` on the
 * model and with `params` on the parameters.
 */
function boundarySource(importPath: string): string {
  return [
    'import type { CanvasSize, ParamsDecl, TeaModule } from "@ianbicking/canvas-loop";',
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
    'export const rest: { readonly [name: string]: unknown; params?: ParamsDecl; canvas?: CanvasSize; sound?: Fn<Contract["sound"]>; activity?: Fn<Contract["activity"]> } = sketch;',
    "",
  ].join("\n");
}
/** The 1-based line of the first checked export in every boundary file. */
const FIRST_CHECKED_LINE = boundarySource("").split("\n").findIndex((l) => l.startsWith("export const init")) + 1;

function importPathFor(sketch: string, virtualDir: string): string {
  const rel = relative(virtualDir, sketch).split(sep).join("/").replace(/\.tsx?$/u, ".js");
  return rel.startsWith(".") ? rel : `./${rel}`;
}

/** The empty module `/motion` maps to for a host without the helpers (see `SketchTypeOptions.motion`). */
const NO_MOTION = "motion-helpers-are-not-available-to-this-host";

/** The config: canvas-loop's own compiler options, the bundler resolution that `tsx` and esbuild use, no ambient types. */
function configSource(files: readonly string[], options: { root: string; dom: boolean; motion: boolean; paths: Readonly<Record<string, readonly string[]>> }): string {
  const { root, dom, motion, paths } = options;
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
      // Without `motion`, the name maps to an empty module named for the problem, so any helper
      // imported from it is an error that says so (a missing mapping would fall back to the
      // package's own `./motion` export wherever that resolves).
      paths: { ...paths, ...Object.fromEntries(Object.entries(SKETCH_IMPORT_PATHS).map(([name, rel]) => [name, [motion || !name.endsWith("/motion") ? join(root, rel) : join(root, ".sketch-check", NO_MOTION)]])) },
    },
    include: [],
    files,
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
  if (options?.motion === false) virtual.set(join(virtualDir, `${NO_MOTION}.ts`), "export {};\n");
  virtual.set(configPath, configSource([...sketches, ...helpers, ...boundaryOf.keys()], { root, dom: options?.dom === true, motion: options?.motion !== false, paths: options?.paths ?? {} }));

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
      return diagnostics.map((d): SketchTypeError => {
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
      });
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
