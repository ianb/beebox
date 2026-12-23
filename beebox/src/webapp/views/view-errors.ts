/**
 * Errors that box views hit in people's browsers, for `bbx view errors`
 * (plan:view-failures-visible).
 *
 * A page reports an error with the `?v=` it loaded the view's module with. The
 * server knows which build it served for that `v`, so it can map the position to
 * the view's source and drop a report about code that has since changed. In
 * memory only: an edit clears a view's errors, and so does a restart.
 */

import { createHash } from "node:crypto";
import { SourceMap } from "node:module";
import * as path from "node:path";
import { bundleView, listViews, resolveViewsDir } from "./compiler/compile.js";

/** `render`: while drawing. `uncaught`, `rejection`: in a handler or async code. `load`: while importing the module. */
export const VIEW_ERROR_KINDS = ["render", "uncaught", "rejection", "load"] as const;
export type ViewErrorKind = (typeof VIEW_ERROR_KINDS)[number];

const MAX_ERRORS_PER_VIEW = 20;
const MAX_SERVED_BUILDS = 500;
const MAX_MESSAGE_LENGTH = 500;

export interface ViewErrorReport {
  slug: string;
  version: string;
  kind: ViewErrorKind;
  message: string;
  stack: string;
}

export interface BrowserViewError {
  kind: ViewErrorKind;
  message: string;
  /** `src/views/recipe.tsx:41:22`, or null when no position maps to the box's code. */
  at: string | null;
  count: number;
  firstAt: string;
  lastAt: string;
}

export interface ViewErrors {
  slug: string;
  /** Why the view does not load now, or null. */
  loadError: string | null;
  browserErrors: BrowserViewError[];
}

export interface ViewErrorListing {
  /** When this server started keeping reports. */
  since: string;
  /** Views with something wrong. */
  views: ViewErrors[];
}

interface BoxState {
  since: string;
  /** `<slug> <version>` to the hash of the JavaScript served for it, oldest first. */
  served: Map<string, string>;
  /** Errors by slug, all of them from `build`. */
  errors: Map<string, { build: string; list: BrowserViewError[] }>;
  /** The source map of the last build that needed one, by slug. */
  maps: Map<string, { build: string; map: SourceMap }>;
}

const boxes = new Map<string, BoxState>();

function boxState(boxRoot: string): BoxState {
  let state = boxes.get(boxRoot);
  if (state === undefined) {
    state = { since: new Date().toISOString(), served: new Map(), errors: new Map(), maps: new Map() };
    boxes.set(boxRoot, state);
  }
  return state;
}

function buildOf(output: string): string {
  return createHash("sha256").update(output).digest("hex");
}

/** Remember which build a page got for the `v` in its module URL. */
export function recordServedBuild(boxRoot: string, { slug, version, output }: { slug: string; version: string; output: string }): void {
  const { served } = boxState(boxRoot);
  served.set(`${slug} ${version}`, buildOf(output));
  for (const oldest of served.keys()) {
    if (served.size <= MAX_SERVED_BUILDS) break;
    served.delete(oldest);
  }
}

/** One line of plain text: a browser's words must not look like more output lines. */
function cleanMessage(message: string): string {
  const line = message.replace(/[\p{Cc}\s]+/gu, " ").trim();
  return line.length > MAX_MESSAGE_LENGTH ? `${line.slice(0, MAX_MESSAGE_LENGTH)}…` : line;
}

/**
 * The positions a stack gives in one view's module, innermost first, 1-based.
 * V8 writes `at fn (URL:line:col)`, Safari and Firefox `fn@URL:line:col`; the
 * module URL and what follows it are the same in both.
 */
export function modulePositions(stack: string, slug: string): Array<{ line: number; column: number }> {
  const positions: Array<{ line: number; column: number }> = [];
  for (const match of stack.matchAll(/\/views\/([^\s/]+)\/module\.js\?v=\d+:(\d+):(\d+)/g)) {
    const [, found, line, column] = match;
    if (found === slug || found === encodeURIComponent(slug)) positions.push({ line: Number(line), column: Number(column) });
  }
  return positions;
}

/** The view's file, or null when the box has no such view. */
async function viewFile(boxRoot: string, slug: string): Promise<{ viewsDir: string; viewPath: string } | null> {
  const { viewsDir } = await resolveViewsDir(boxRoot);
  const known = (await listViews(boxRoot)).some((view) => view.slug === slug);
  return known ? { viewsDir, viewPath: path.join(viewsDir, `${slug}.tsx`) } : null;
}

/** The current build's hash, or null when the view does not build. */
async function currentBuild(viewPath: string): Promise<string | null> {
  try {
    return buildOf((await bundleView(viewPath)).output);
  } catch (_e) {
    // The listing reports the build failure itself, from `loadError`.
    return null;
  }
}

/** The first position that maps to the box's own source, as a box path. */
async function sourcePosition(state: BoxState, { boxRoot, slug, build, stack }: { boxRoot: string; slug: string; build: string; stack: string }): Promise<string | null> {
  const positions = modulePositions(stack, slug);
  if (positions.length === 0) return null;
  const file = await viewFile(boxRoot, slug);
  if (file === null) return null;
  let entry = state.maps.get(slug);
  if (entry?.build !== build) {
    const { output, map } = await bundleView(file.viewPath, { sourceMap: true });
    // The view changed since the report was checked.
    if (map === undefined || buildOf(output) !== build) return null;
    entry = { build, map: new SourceMap(JSON.parse(map)) };
    state.maps.set(slug, entry);
  }
  for (const { line, column } of positions) {
    const found = entry.map.findEntry(line - 1, column - 1);
    if (!("originalSource" in found)) continue;
    const source = path.relative(boxRoot, path.resolve(file.viewsDir, found.originalSource));
    if (source.startsWith(`src${path.sep}`)) return `${source}:${String(found.originalLine + 1)}:${String(found.originalColumn + 1)}`;
  }
  return null;
}

/** Keep a page's report, unless it is about a view or a build the box no longer has. */
export async function recordViewError(boxRoot: string, report: ViewErrorReport): Promise<void> {
  const state = boxState(boxRoot);
  const { slug } = report;
  const file = await viewFile(boxRoot, slug);
  const build = file === null ? null : await currentBuild(file.viewPath);
  if (build === null) return;
  const served = state.served.get(`${slug} ${report.version}`);
  if (served !== undefined && served !== build) return;
  // A page loaded before this server started: its positions may be from other code.
  const at = served === undefined ? null : await sourcePosition(state, { boxRoot, slug, build, stack: report.stack });

  const kept = state.errors.get(slug);
  const list = kept?.build === build ? kept.list : [];
  const message = cleanMessage(report.message);
  const now = new Date().toISOString();
  // Not split by kind: React's development build throws a render error again on
  // the window, as a new object, so one fault arrives as both.
  const same = list.find((error) => error.message === message && error.at === at);
  const updated: BrowserViewError = same === undefined
    ? { kind: report.kind, message, at, count: 1, firstAt: now, lastAt: now }
    : { ...same, kind: report.kind === "render" ? "render" : same.kind, count: same.count + 1, lastAt: now };
  // Newest first, so the cap drops the error seen longest ago.
  state.errors.set(slug, { build, list: [updated, ...list.filter((error) => error !== same)].slice(0, MAX_ERRORS_PER_VIEW) });
}

/** What is wrong with the box's views now, or with one of them. */
export async function listViewErrors(boxRoot: string, slug?: string): Promise<ViewErrorListing> {
  const state = boxState(boxRoot);
  const { viewsDir } = await resolveViewsDir(boxRoot);
  const views: ViewErrors[] = [];
  for (const meta of await listViews(boxRoot)) {
    if (slug !== undefined && meta.slug !== slug) continue;
    const kept = state.errors.get(meta.slug);
    const current = kept !== undefined && kept.build === (await currentBuild(path.join(viewsDir, `${meta.slug}.tsx`)));
    const loadError = meta.loadError ?? meta.metadataError ?? null;
    const browserErrors = current ? kept.list : [];
    if (loadError !== null || browserErrors.length > 0) views.push({ slug: meta.slug, loadError, browserErrors });
  }
  return { since: state.since, views };
}
