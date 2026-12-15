// The figure contract check (`checkSketchTypes`): one TypeScript program over
// the given figure files, what they import, and one boundary file per figure
// that checks its exports together against `TeaModule<D, M>` (`M` from `init`'s
// return type, `D` from `typeof accepts`). `cli run` runs it before it loads a
// figure, and `examples check` runs it once over every example.
//
// It uses the TypeScript 7 compiler through its API, in the compiler's Go
// process, loaded on first use. The config and the boundary files are virtual:
// the API's file system callbacks serve them, and every other read falls back
// to the disk. The program holds only the figures, their imports, dapple's
// root export and the ES2023 library files.
import { SKETCH_IMPORT_PATHS } from "../core/helper-modules.js";

import type * as Ast from "@typescript/native/unstable/ast";
import { checkMissingUpdate } from "./input-gate.js";
import { parseDeclaration } from "./tea-load.js";
import type { Project, Type } from "@typescript/native/unstable/sync";
import { readFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { REPLACEMENTS, STATEMENT_DRAW } from "../scene/errors.js";
import { CliError } from "./errors.js";

/** The helper subpaths a figure may import, for hosts that bundle figures themselves (Bee Box figures). */
export { HELPERS, IMAGE_EXTENSIONS, type HelperName } from "../core/helper-modules.js";
/** The checked image loader, for hosts that bundle figures themselves (Bee Box figures). */
export { imageBytesPlugin, ImageImportError } from "./image-file.js";
// A host validates a figure's dapple.json where it serves the figure, without loading the runner.
export { validateManifest, type Manifest } from "./moments.js";

/** Where the image module declarations live, relative to the package root (shipped beside the other declarations). */
const IMAGE_DECLARATIONS = "src/exports/images.d.ts";

/** dapple's package directory, found from this module's place in it. */
const PACKAGE_ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** Options for {@link checkSketchTypes}. */
export interface SketchTypeOptions {
  /**
   * dapple's package directory, which holds its `tsconfig.json` and
   * `src/`. Needed when this module runs bundled into another program, where
   * its own URL no longer points into the package. Default: found from that URL.
   */
  packageRoot?: string;
  /**
   * Add the DOM library, for figure files whose other code runs in a browser:
   * a box figure's default export calls `matchMedia`. Default: no DOM types.
   */
  dom?: boolean;
  /**
   * More module path mappings, beside `@ianb/dapple`'s: a box maps
   * `@/*` to its root, as its bundler resolves it. Default: none.
   */
  paths?: Readonly<Record<string, readonly string[]>>;
  /**
   * More files to type-check in the same program, with no contract on their
   * exports: shared code checked on its own, whether or not a figure imports
   * it. Default: none.
   */
  helpers?: readonly string[];
  /**
   * The migration note an error naming a removed message type points to.
   * Default: its path in the dapple checkout; a box names its box-docs copy.
   */
  // MIGRATION-HINT
  migrationDoc?: string;
}

/** Where the `Msg` migration guide lives in this checkout or installed package. */
// MIGRATION-HINT
export const MSG_MIGRATION_DOC = join(PACKAGE_ROOT, "history/2026-11-27-migration-msg-categories.md");

/** The message types the regrouping removed, as a TypeScript message quotes them (`Type '"mousedown"' is not comparable …`, or `'mousedown'`). */
// MIGRATION-HINT
const OLD_MSG_TYPE = /["'](mousedown|mouseup|mousemove|mouseleave|keydown|keyup)["']/u;
/**
 * An old message type used as one in source: `case "mousedown"`, `type: "keydown"`
 * (an `Extract<Msg, …>` that became `never`), `msg.type === "keyup"`. Read when
 * a file's errors name none (an `Extract` that became `never` reports only `never`).
 */
// MIGRATION-HINT
const OLD_MSG_USE = /(?:\bcase\s+|\btype\s*:\s*|\.type\s*[!=]==?\s*)["'](mousedown|mouseup|mousemove|mouseleave|keydown|keyup)["']/u;

/** The line added to the first error that names a removed message type, in the `<call> was removed: <replacement>` form hosts look for. */
// MIGRATION-HINT
export function msgMigrationHint(oldType: string, doc: string): string {
  return `msg.type "${oldType}" was removed: input messages are grouped now ({ type: "pointer", phase: "down" }, { type: "key", phase: "down" }); migrate the sketch by ${doc}`;
}

/**
 * The errors, with the migration hint appended once per file: to its first
 * error that names a removed message type, or else, when the file's source
 * uses one as a message type, to its first error about `never`.
 */
// MIGRATION-HINT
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

// `Msg` gained `html` (plan:dapple-html-layer): an exhaustive `update` switch that does not name it no longer
// returns on every path (TS2366 with a return annotation, TS7030 without, and then the contract check's error).
// MIGRATION-HINT
const NO_ENDING_RETURN: ReadonlySet<number> = new Set([2366, 7030]);

/** The line added to an `update` that misses the `html` message, in the form hosts lift into an "outdated" notice. */
// MIGRATION-HINT
export function htmlMigrationHint(doc: string): string {
  return `msg.type "html" was added: popups and buttons send { type: "html" } messages; add case "html" to update's switch (return the model if the sketch draws none), as ${doc} says`;
}

/** `update`'s lines in `text` (1-based, its declaration to the next line that closes a top-level block) and its source. */
// MIGRATION-HINT
function updateBody(text: string): { start: number; end: number; body: string } | undefined {
  if (/\bexport\s+const\s+accepts\b/u.test(text)) return undefined; // A v1 switch only needs declared cases.
  const lines = text.split("\n");
  const start = lines.findIndex((l) => /^\s*export\s+(?:function\s+update\b|const\s+update\s*[:=])/u.test(l));
  if (start === -1) return undefined;
  const close = lines.findIndex((l, i) => i > start && /^\};?\s*$/u.test(l));
  const end = close === -1 ? lines.length - 1 : close;
  return { start: start + 1, end: end + 1, body: lines.slice(start, end + 1).join("\n") };
}

/** `errors` with the hint on the first one per file that comes from an `update` whose own body names no `"html"`. */
// MIGRATION-HINT
function withHtmlHint(errors: SketchTypeError[], a: { doc: string; textOf: (file: string) => string }): SketchTypeError[] {
  const hinted = new Set<string>();
  return errors.map((e) => {
    const update = e.file === undefined || hinted.has(e.file) ? undefined : updateBody(a.textOf(e.file));
    // Only a switch on the message type with no `case "html"` and no `default:` (which covers html already, so its error is another one).
    if (e.file === undefined || update === undefined || /\bcase\s+["']html["']/u.test(update.body) || /\bdefault\s*:/u.test(update.body) || !/\bswitch\s*\(\s*msg\.type\s*\)/u.test(update.body)) return e;
    const inUpdate = NO_ENDING_RETURN.has(e.code) && e.line !== undefined && e.line >= update.start && e.line <= update.end;
    if (!inUpdate && !(e.line === undefined && e.message.startsWith('the export "update" does not fit the figure contract'))) return e;
    hinted.add(e.file);
    return { ...e, message: `${e.message}\n  ${htmlMigrationHint(a.doc)}` };
  });
}

/** One error the compiler reports for a figure, its imports, or its exports. */
export interface SketchTypeError {
  /** Absolute path of the file the error is in: for an error in the exports, the figure; undefined for a global error. */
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
  "the accepts, size, images, sound or summary export",
  // MIGRATION-HINT
  "the canvas export (renamed to size)",
  // MIGRATION-HINT
  "the activity export (renamed to summary)",
  "the update message (use Msg<typeof accepts>)",
  'the export "wake" (required exactly for accepts.time "request")',
] as const;

/**
 * The boundary file for one figure: its exports, typed by the contract. The
 * members are checked one by one so each error names its export; `M` and `D`
 * come from the figure, so `update` and `draw` must agree with `init` on the
 * model and with `params` on the parameters.
 */
function boundarySource(importPath: string): string {
  return [
    'import type { AcceptsDecl, Msg, CanvasSize, TeaModule } from "@ianb/dapple";',
    `import * as sketch from ${JSON.stringify(importPath)};`,
    "type M = typeof sketch extends { init: (...args: never[]) => infer R } ? R : undefined;",
    // TeaModule's members are methods, whose parameters TypeScript compares both ways; as function types they are compared strictly.
    "type Fn<F> = F extends (...args: infer A) => infer R ? (...args: A) => R : never;",
    "type I = typeof sketch extends { accepts: infer T extends AcceptsDecl } ? T : {};",
    "type Contract = TeaModule<I, M>;",
    "type Second<A extends unknown[]> = '1' extends keyof A ? A[1] : never;",
    "type Actual = typeof sketch extends { update: (...args: infer A) => unknown } ? Second<A> : Msg<I>;",
    "type Exact = 0 extends (1 & Actual) ? false : [Actual] extends [Msg<I>] ? [Msg<I>] extends [Actual] ? true : false : false;",
    // These lines match CHECKED_EXPORTS, in order.
    'export const init: { readonly [name: string]: unknown; init?: Fn<Contract["init"]> } = sketch;',
    'export const update: { readonly [name: string]: unknown; update?: Fn<Contract["update"]> } = sketch;',
    'export const draw: Fn<Contract["draw"]> = sketch.draw;',
    // The index signature keeps this all-optional target from being a weak type, which a figure exporting none of these would fail (TS2559).
    'export const rest: { readonly [name: string]: unknown; accepts?: AcceptsDecl; size?: CanvasSize; images?: Contract["images"]; sound?: Fn<Contract["sound"]>; summary?: Fn<Contract["summary"]> } = sketch;',
    // Extra exports normally pass structural checking, even if the host would ignore them.
    // MIGRATION-HINT
    "export const oldSize: { readonly [name: string]: unknown; canvas?: never } = sketch;",
    // MIGRATION-HINT
    "export const oldSummary: { readonly [name: string]: unknown; activity?: never } = sketch;",
    "export const message: Exact = true;",
    "export const wake: { readonly [name: string]: unknown } & (Contract extends { wake: infer W } ? { wake: Fn<W> } : { wake?: never }) = sketch;",
    "",
  ].join("\n");
}
/** The 1-based line of the first checked export in every boundary file. */
const FIRST_CHECKED_LINE = boundarySource("").split("\n").findIndex((l) => l.startsWith("export const init")) + 1;

function importPathFor(sketch: string, virtualDir: string): string {
  const rel = relative(virtualDir, sketch).split(sep).join("/").replace(/\.tsx?$/u, ".js");
  return rel.startsWith(".") ? rel : `./${rel}`;
}

/** The config: dapple's own compiler options, the bundler resolution that `tsx` and esbuild use, no ambient types. */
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
      // A figure may import a helper by its `.ts` name, as the bundler allows.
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
 * A removed DrawTools member the compiler cannot find, or a `draw` that returns
 * nothing, gets what replaces it, as the recorder's `RemovedCallError` would
 * say. The added line reads `<call> was removed: <replacement>`. A `draw` that
 * returns a `Drawing` (which may be undefined) is told to wrap it in a list.
 */
function withReplacement(message: string): string {
  // MIGRATION-HINT
  if (message.includes("Property 'frame' does not exist") && (message.includes('type: "tick"') || message.includes("type 'Msg'"))) {
    return message + "\n  msg.frame was renamed to msg.tick";
  }
  // MIGRATION-HINT
  const removed = /['"]@ianb\/dapple['"]['"]? has no exported member(?: named)? '(\w+)'/u.exec(message)?.[1];
  // MIGRATION-HINT
  const types = { InputsDecl: "AcceptsDecl", View: "DrawTools", Util: "UpdateTools", TriggerParam: "ButtonParam", Picture: "DrawingSymbol", PictureOptions: "DrawingSymbolOptions", PlaceOptions: "UseOptions" };
  if (removed && Object.hasOwn(types, removed)) return `${message}\n  ${removed} was renamed to ${Reflect.get(types, removed)}`;
  // MIGRATION-HINT
  if (message.includes('"trigger"') && message.includes('"button"')) return `${message}\n  type "trigger" was renamed to "button"`;
  // MIGRATION-HINT
  if (message.includes("'place' does not exist in type 'Camera'")) return message + "\n  place was renamed to use";
  // MIGRATION-HINT
  const field = /'(box|width|minPx|fadePx)' does not exist in type '(?:Region|Detail)</u.exec(message)?.[1];
  if (field) {
    const replacement = { box: "cullBox", width: "referenceWidth", minPx: "minWidthPx", fadePx: "fadeOverPx" };
    return `${message}\n  ${field} was renamed to ${Reflect.get(replacement, field)}`;
  }
  // MIGRATION-HINT
  if (message.includes("Type 'void' is not assignable to type 'RootDrawing'")) return `${message}\n  ${STATEMENT_DRAW.call} was removed: ${STATEMENT_DRAW.replacement}`;
  if (message.includes("Type 'undefined' is not assignable to type 'RootDrawing'")) return `${message}\n  a Drawing may be undefined, which draw may not return (it means a draw that forgot to return); return a list instead: return [tree(d, model)]`;
  // MIGRATION-HINT
  if (message.includes("'transform' does not exist in type 'GroupOptions'") || (message.includes("transform:") && message.includes("no properties in common with type 'GroupOptions'"))) {
    return `${message}\n  use structured fields translate, rotate, scale, skew, matrix and pivot, for example d.group({ rotate: 30, pivot: [80, 60] }, children)`;
  }
  const name = /^Property '(\w+)' does not exist on type 'DrawTools'/u.exec(message)?.[1];
  // MIGRATION-HINT
  if (name === "at") return `${message}\n  d.at was removed: use d.group({ translate: [x, y] }, children) with the same transform fields`;
  // MIGRATION-HINT
  const call = `d.${name ?? ""}`;
  return name !== undefined && Object.hasOwn(REPLACEMENTS, call) ? `${message}\n  ${call} was removed: ${Reflect.get(REPLACEMENTS, call)}` : message;
}

const SHAPES = new Set(["rect", "roundRect", "circle", "ellipse", "line", "arc", "polyline", "polygon", "path", "curve"]);

/** Wrong arity points at the method, wrong type at the argument. Check the
 * receiver and read parameter names from DrawTools so the hint tracks its signatures. */
function shapeHint(project: Project, a: { file: string; pos: number; code: number; ast: typeof Ast }): string {
  if (a.code !== 2554 && a.code !== 2345 && a.code !== 2353) return "";
  const source = project.program.getSourceFile(a.file);
  if (!source) return "";
  let node = a.ast.getTokenAtPosition(source, a.pos);
  while (!a.ast.isSourceFile(node) && !a.ast.isCallExpression(node)) node = node.parent;
  if (!a.ast.isCallExpression(node) || !a.ast.isPropertyAccessExpression(node.expression)) return "";
  const name = node.expression.name.getText();
  const first = node.arguments[0];
  if (!SHAPES.has(name) || !first || a.pos > first.end) return "";
  const checker = project.checker;
  if (!["DrawingTools", "DrawTools"].includes(checker.getTypeAtLocation(node.expression.expression)?.getSymbol()?.name ?? "")) return "";
  const type = checker.getTypeAtLocation(first);
  if (!type?.isObjectType() || checker.isArrayType(type) || checker.isTupleType(type)) return "";
  const params = checker.getResolvedSignature(node)?.getParameters().map((p) => p.name);
  return params ? `\n  use positional arguments: d.${name}(${params.join(", ")})` : "";
}

// Read the literal type, never execute a figure during a type check. A tuple
// retains its order and duplicates, even through an imported const.
function declarationError(project: Project, file: string): SketchTypeError[] {
  const source = project.program.getSourceFile(file);
  const checker = project.checker;
  const symbol = source && checker.getSymbolAtLocation(source);
  // Only value exports count. A type named update cannot receive messages.
  const namespace = symbol && checker.getTypeOfSymbol(symbol);
  if (!namespace) return [];
  const exports = checker.getPropertiesOfType(namespace);
  const accepts = exports.find((e) => e.name === "accepts");
  function literal(type: Type | undefined, { depth, path }: { depth: number; path: string }): unknown {
    if (type?.isLiteralType()) return type.value;
    if (type && !type.isObjectType()) {
      const spelling = checker.typeToString(type);
      if (spelling === "null") return null;
      if (spelling === "undefined") return undefined;
    }
    if (!type?.isObjectType() || depth > 5 || checker.isArrayType(type)) {
      const found = type ? checker.typeToString(type) : "unknown";
      throw new CliError({ detail: `${path} must retain a literal type, but its type is ${found}. Write the value in the declaration, or mark the constant it comes from as const; the declaration itself needs as const satisfies AcceptsDecl` });
    }
    if (checker.isTupleType(type) && type.isTypeReference()) return checker.getTypeArguments(type).map((item, i) => literal(item, { depth: depth + 1, path: `${path}[${i}]` }));
    if (checker.getIndexInfosOfType(type).length > 0) throw new CliError({ detail: `${path} must retain literal names, but its type is ${checker.typeToString(type)} (use as const satisfies AcceptsDecl)` });
    const props = checker.getPropertiesOfType(type);
    const values = checker.getTypeOfSymbol(props);
    return Object.fromEntries(props.map((p, i) => [p.name, literal(values[i], { depth: depth + 1, path: `${path}.${p.name}` })]));
  }
  try {
    // MIGRATION-HINT
    const old = exports.filter((e) => ["inputs", "params", "keys", "gestures", "hint", "hintCorner"].includes(e.name));
    const decl = parseDeclaration({ ...Object.fromEntries(old.map((e) => [e.name, true])), accepts: !accepts || old.length > 0 ? {} : literal(checker.getTypeOfSymbol(accepts), { depth: 0, path: "accepts" }) });
    if (!exports.some((e) => e.name === "update")) checkMissingUpdate(decl.accepts);
    return [];
  } catch (error) {
    if (!(error instanceof CliError)) throw error;
    return [{ file, line: undefined, column: undefined, code: 2322, message: error.message }];
  }
}

/**
 * Type-check figure files and each one's exports against the TEA contract.
 * Returns every error in the figures, the files they import, their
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
  const ast = await import("@typescript/native/unstable/ast");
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
      if (project === undefined) throw new CliError({ detail: `TypeScript did not load the figure check's program (${configPath})` });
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
      // MIGRATION-HINT
      const hints = { doc: options?.migrationDoc ?? MSG_MIGRATION_DOC, textOf };
      const invalid = sketches.flatMap((file) => declarationError(project, file));
      return withHtmlHint(withMigrationHint(invalid.concat(diagnostics.map((d): SketchTypeError => {
        const message = withReplacement(flatten(d, 0).replaceAll("DrawingTools", "DrawTools"));
        const file = d.fileName;
        if (file === undefined) return { file: undefined, line: undefined, column: undefined, code: d.code, message };
        const sketch = boundaryOf.get(file);
        if (sketch !== undefined) {
          const which = CHECKED_EXPORTS[locate(textOf(file), d.pos).line - FIRST_CHECKED_LINE] ?? "an export";
          return { file: sketch, line: undefined, column: undefined, code: d.code, message: `${which} does not fit the figure contract (TeaModule, with the model init returns and the declared params): ${message}` };
        }
        const at = locate(textOf(file), d.pos);
        return { file, line: at.line, column: at.column, code: d.code, message: message + shapeHint(project, { file, pos: d.pos, code: d.code, ast }) };
      })), hints), hints);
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
