// The sketch's own line in a stack: the first frame outside canvas-loop's
// runtime (scene, gpu, device, core, headless) and outside Node and packages. A
// warning names it so an agent can go to the call; an error's transcript line
// lists the sketch frames of its stack, up to the runner that called the
// sketch. Paths under the working directory are
// shown relative to it.

/** `file:line:col` of a stack line, or undefined for a frame without a location. */
function location(line: string): string | undefined {
  const m = /\(?((?:file:\/\/)?\/[^():]+):(\d+):(\d+)\)?\s*$/.exec(line.trim());
  if (m?.[1] === undefined) return undefined;
  return `${m[1].replace(/^file:\/\//, "")}:${m[2] ?? ""}:${m[3] ?? ""}`;
}

const SELF_FILE = "scene/call-site.ts";

/**
 * Where canvas-loop's source shows in stacks. Two forms: the module's URL, and
 * this module's own frame as the stack reports it. They differ when the code
 * runs bundled (beebox's `bbx`): with source maps a frame names the mapped
 * source path, which need not be the bundle's; without them it names the
 * bundle, which then holds the whole runtime.
 */
export function runtimePaths(a: { moduleUrl: string; ownFrame: string | undefined }): RuntimePaths {
  const srcs: string[] = [new URL("../", a.moduleUrl).pathname];
  const own = a.ownFrame?.replace(/:\d+:\d+$/, "");
  const bundle: string[] = [];
  if (own !== undefined && own.endsWith(`/${SELF_FILE}`)) srcs.push(own.slice(0, -SELF_FILE.length));
  else if (own !== undefined) bundle.push(own);
  return {
    runtime: [...srcs.flatMap((src) => ["scene/", "gpu/", "device/", "core/", "headless/"].map((dir) => src + dir)), ...bundle],
    // The runner and the browser surface call the sketch: frames below them are their callers, not the sketch.
    roots: srcs.flatMap((src) => ["headless/tea-runtime/runner.ts", "browser/scene/"].map((dir) => src + dir)),
  };
}

/** Path prefixes of the runtime's frames, and of the frames that call the sketch. */
export interface RuntimePaths {
  readonly runtime: readonly string[];
  readonly roots: readonly string[];
}

let paths: RuntimePaths | undefined;

/** This module's paths, from its URL and from a frame of its own (`capture`'s), found once. */
function ownPaths(): RuntimePaths {
  paths ??= runtimePaths({ moduleUrl: import.meta.url, ownFrame: location(capture().stack?.split("\n")[1] ?? "") });
  return paths;
}

function workingDir(): string | undefined {
  const proc: unknown = Reflect.get(globalThis, "process");
  const cwd: unknown = typeof proc === "object" && proc !== null ? Reflect.get(proc, "cwd") : undefined;
  if (typeof cwd !== "function") return undefined;
  const dir: unknown = Reflect.apply(cwd, proc, []);
  return typeof dir === "string" ? `${dir}/` : undefined;
}


/** The stack's frames that belong to the sketch, nearest first, as `path:line:col`. */
export function sketchFrames(stack: string | undefined, known?: RuntimePaths): string[] {
  const { runtime, roots } = known ?? ownPaths();
  const cwd = workingDir();
  const out: string[] = [];
  for (const line of (stack ?? "").split("\n").slice(1)) {
    const at = location(line);
    if (at !== undefined && roots.some((dir) => at.startsWith(dir))) break;
    if (at === undefined || at.includes("/node_modules/") || runtime.some((dir) => at.startsWith(dir))) continue;
    out.push(cwd !== undefined && at.startsWith(cwd) ? at.slice(cwd.length) : at);
  }
  return out;
}

/** An error made only for its stack. */
class CallSiteError extends Error {
  name = "CallSiteError";
  constructor() {
    super("where the sketch made the call");
  }
}

/** A stack captured at the current call. */
function capture(): CallSiteError {
  // The recorder can be a dozen frames deep (groups, picture bodies); V8 keeps 10 by default.
  const limit: unknown = Reflect.get(Error, "stackTraceLimit");
  Reflect.set(Error, "stackTraceLimit", 64);
  try {
    return new CallSiteError();
  } finally {
    Reflect.set(Error, "stackTraceLimit", limit);
  }
}

/** Where the sketch made the current call, as `path:line:col`, or undefined when no frame of the stack is the sketch's. */
export function sketchLine(): string | undefined {
  return sketchFrames(capture().stack)[0];
}

/** The current call's place, found only when `line` is read: V8 formats a stack on first read, so keeping one is cheap. */
export interface CallSite {
  readonly line: string | undefined;
  /** The whole stack, for an error found after the call that it is about. */
  readonly stack?: string | undefined;
}

/**
 * A site kept from `error`, or from its stack's text: its line found on first
 * read. The stack is the engine's own text (source maps apply); an unread
 * `error` formats it on first read, and until then holds the frames' objects.
 */
function siteOf(error: CallSiteError | string | undefined): CallSite {
  let line: { at: string | undefined } | undefined;
  const stack = (): string | undefined => (error instanceof CallSiteError ? error.stack : error);
  return {
    get line() {
      line ??= { at: sketchFrames(stack())[0] };
      return line.at;
    },
    get stack() {
      return stack();
    },
  };
}

/** A V8 stack frame as `Error.prepareStackTrace` receives it: generated positions, before any source map. */
interface RawFrame {
  getFileName(): string | null | undefined;
  getLineNumber(): number | null;
  getColumnNumber(): number | null;
}

/** The caller's stack as V8's frames, or undefined where the engine has no structured stacks (not V8). */
function rawFrames(): readonly RawFrame[] | undefined {
  const captureStack: unknown = Reflect.get(Error, "captureStackTrace");
  if (typeof captureStack !== "function") return undefined;
  const prepare: unknown = Reflect.get(Error, "prepareStackTrace");
  const limit: unknown = Reflect.get(Error, "stackTraceLimit");
  let frames: readonly RawFrame[] | undefined;
  Reflect.set(Error, "prepareStackTrace", (_: Error, raw: readonly RawFrame[]) => {
    frames = raw;
    return "";
  });
  Reflect.set(Error, "stackTraceLimit", 64);
  try {
    const holder: { stack?: unknown } = {};
    Reflect.apply(captureStack, Error, [holder, rawFrames]);
    // Reading the stack runs `prepareStackTrace`, which keeps the frames.
    return holder.stack === undefined ? undefined : frames;
  } finally {
    Reflect.set(Error, "prepareStackTrace", prepare);
    Reflect.set(Error, "stackTraceLimit", limit);
  }
}

const rawFile = (frame: RawFrame): string => (frame.getFileName() ?? "").replace(/^file:\/\//, "");

let rawPaths: RuntimePaths | undefined;

/** The runtime's paths as raw frames name them: the generated file, which is the bundle when canvas-loop runs bundled. */
function ownRawPaths(): RuntimePaths {
  if (rawPaths !== undefined) return rawPaths;
  const own = rawFrames()?.[0];
  rawPaths = runtimePaths({ moduleUrl: import.meta.url, ownFrame: own === undefined ? undefined : `${rawFile(own)}:0:0` });
  return rawPaths;
}

/** The key of a site: the first frame outside the runtime and its callers up to the runner, as generated positions; undefined when no frame is the sketch's. */
function siteKey(frames: readonly RawFrame[]): string | undefined {
  const { runtime, roots } = ownRawPaths();
  let key: string | undefined;
  for (const frame of frames) {
    const file = rawFile(frame);
    if (key === undefined && (file === "" || runtime.some((dir) => file.startsWith(dir)))) continue;
    if (roots.some((dir) => file.startsWith(dir))) break;
    key = `${key ?? ""}${file}:${String(frame.getLineNumber())}:${String(frame.getColumnNumber())}\n`;
  }
  return key;
}

/** How many sites a run keeps; past it, a call from a new place keeps its own stack, as before interning. */
const MAX_SITES = 10_000;

/**
 * A run's call sites (one per recorder). A drawing call made again from the
 * same place, by the same callers, shares the first call's site, so a frame's
 * thousands of calls keep one stack per place instead of one each.
 */
export class CallSites {
  readonly #sites = new Map<string, CallSite>();

  /** The current call's site, kept for a check that decides later (after the frame, or after its render) whether to warn. */
  here(): CallSite {
    const frames = rawFrames();
    const key = frames === undefined ? undefined : siteKey(frames);
    const found = key === undefined ? undefined : this.#sites.get(key);
    if (found !== undefined) return found;
    // An ordinary error at the same depth: its `.stack` is the engine's text, source-mapped and with absolute paths.
    const error = capture();
    if (key === undefined || this.#sites.size >= MAX_SITES) return siteOf(error);
    // A kept site keeps the text: an unformatted stack holds its frames' receivers (a sketch's objects) for the run.
    const site = siteOf(error.stack);
    this.#sites.set(key, site);
    return site;
  }
}

/** ` (at path:line:col)` for a message, or "" when the sketch's line is not known. */
export function atSketchLine(): string {
  const at = sketchLine();
  return at === undefined ? "" : ` (at ${at})`;
}
