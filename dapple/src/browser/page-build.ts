// `cli page <figure-dir>… [--name n] [--out file.html]`: type-check the
// figures, bundle them into one live page (live-page.ts) and write it to
// --out, or by default to dapple-pages/<name>.html under the working directory; inside the
// beebox monorepo the default is its ignored dev/dapple-pages/<name>.html,
// which the dev router serves at /<worktree>/dev/dapple-pages/<name>.html.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { readManifest, soundtrackPath, type Manifest } from "../headless/moments.js";
import { COMMANDS } from "../headless/help.js";
import { CliError } from "../headless/errors.js";
import { checkSketchTypes, formatSketchTypeError } from "../headless/sketch-types.js";
import { bundleEntry, htmlPage } from "./bundle.js";

const HERE = import.meta.dirname;
/** This package's root, and its parent: the monorepo root when it sits in one. */
const PACKAGE_ROOT = resolve(HERE, "../..");
const REPO_ROOT = resolve(PACKAGE_ROOT, "..");


/** The live page's own styles (live-page.ts); the figure's come from figure.css, inlined beside them. */
const LIVE_PAGE_CSS = `
body { margin: 0; background: #f4f1ea; color: #222; font: 14px system-ui, sans-serif; }
nav { padding: 10px 16px; display: flex; flex-wrap: wrap; gap: 6px 14px; align-items: center; }
nav a { color: #245; }
nav a[aria-current] { font-weight: 600; color: #000; text-decoration: none; }
.ways { display: flex; gap: 10px; padding-left: 14px; border-left: 1px solid #8884; }
.fps { margin-left: auto; font-variant-numeric: tabular-nums; font-weight: 600; }
.costs { padding: 0 16px; height: 16px; line-height: 16px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: 12px; opacity: .7; font-variant-numeric: tabular-nums; }
.errors { margin: 0; padding: 0 16px 0 32px; color: #b91c1c; }
main { padding: 8px 16px 16px; }
@media (prefers-color-scheme: dark) {
  body { background: #1d1c1a; color: #ddd; }
  nav a { color: #9bd; }
  nav a[aria-current] { color: #fff; }
  .errors { color: #fca5a5; }
}
`;

/** One figure file's place on the page. */
export interface PageEntry {
  key: string;
  label: string;
  path: string;
  manifest?: Manifest;
}

/**
 * Keys and labels use the directory (a version directory with its parent). Repeated names get `-2`, `-3`.
 */
export function pageEntries(paths: readonly string[]): PageEntry[] {
  const seen = new Map<string, number>();
  return paths.map((path) => {
    const dir = basename(dirname(path));
    // A version directory (`v3/`) says little alone: name it with its parent.
    const label = /^v\d+$/u.test(dir) ? `${basename(dirname(dirname(path)))} ${dir}` : dir;
    const base = label.toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "") || "figure";
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return { key: n === 1 ? base : `${base}-${String(n)}`, label, path };
  });
}

/** The page's entry module: import each figure, then start the page. */
export function entrySource(entries: readonly PageEntry[], livePagePath: string): string {
  const imports = entries.map((e, i) => `import * as s${String(i)} from ${JSON.stringify(e.path)};`);
  const list = entries.map((e, i) => `  { key: ${JSON.stringify(e.key)}, label: ${JSON.stringify(e.manifest?.title ?? e.label)}, module: s${String(i)}${e.manifest ? ", manifest: " + JSON.stringify(e.manifest) : ""} },`);
  return [`import { livePage } from ${JSON.stringify(livePagePath)};`, ...imports, "livePage([", ...list, "]);", ""].join("\n");
}

/**
 * The dev-router URL of a file under `repoRoot/dev/`, or undefined for a
 * checkout the router does not know: a managed worktree is served under its
 * directory name, the main checkout (directory `beebox`) as `main`.
 */
export function devUrl(repoRoot: string, relInDev: string): string | undefined {
  const checkout = basename(dirname(repoRoot)) === "beebox-worktrees" ? basename(repoRoot) : basename(repoRoot) === "beebox" ? "main" : undefined;
  return checkout === undefined ? undefined : `http://localhost:3210/${checkout}/dev/${relInDev}`;
}

/** Inside the monorepo (it has `beebox/` and `dev/`), its served dev/ folder; otherwise dapple-pages/ under the working directory. */
export function defaultPageFile(name: string, repoRoot: string): string {
  const inMonorepo = existsSync(join(repoRoot, "beebox")) && existsSync(join(repoRoot, "dev"));
  return inMonorepo ? join(repoRoot, "dev/dapple-pages", `${name}.html`) : resolve("dapple-pages", `${name}.html`);
}

/** The dev-router URL of a file written under the monorepo's dev/, else undefined. */
function servedUrl(file: string): string | undefined {
  const rel = relative(join(REPO_ROOT, "dev"), file);
  if (rel.startsWith("..") || rel.startsWith(sep)) return undefined;
  return devUrl(REPO_ROOT, rel.split(sep).join("/"));
}

export interface BuiltPage {
  file: string;
  url: string | undefined;
}

/** Inline only a recording from this figure's own assets folder. */
function pageManifest(dir: string): Manifest {
  const manifest = readManifest(dir);
  const track = manifest.presentation?.soundtrack;
  if (track) {
    const path = soundtrackPath(dir, track);
    const mime = track.src.endsWith(".mp3") ? "mpeg" : track.src.endsWith(".m4a") ? "mp4" : track.src.split(".").at(-1);
    track.src = `data:audio/${mime};base64,${readFileSync(path).toString("base64")}`;
  }
  return manifest;
}

/** Type-check, bundle and write the page; refuses (CliError) on a type error. */
export async function buildLivePage(args: { sketches: readonly string[]; name: string | undefined; out: string | undefined }): Promise<BuiltPage> {
  if (args.sketches.length === 0) throw new CliError({ detail: `usage: ${COMMANDS.page.usage}` });
  const entries = pageEntries(args.sketches.map((s) => resolve(s, "figure.ts"))).map(entry => ({ ...entry, manifest: pageManifest(dirname(entry.path)) }));
  // The page runs in a browser, so the figures may use DOM globals (matchMedia).
  const errors = await checkSketchTypes(entries.map((e) => e.path), { dom: true });
  if (errors.length > 0) {
    throw new CliError({ detail: `the figures do not type-check; no page written:\n${errors.map((e) => formatSketchTypeError(e, process.cwd())).join("\n")}` });
  }
  const name = args.name ?? (entries.length === 1 ? entries[0]?.key : undefined) ?? "page";
  if (!/^[\w-]+$/u.test(name)) throw new CliError({ detail: `--name must be letters, digits, - or _, got "${name}"` });
  const temp = mkdtempSync(join(tmpdir(), "dapple-page-"));
  try {
    const entry = join(temp, "entry.ts");
    writeFileSync(entry, entrySource(entries, join(HERE, "live-page.ts")));
    const css = `${LIVE_PAGE_CSS}\n${readFileSync(join(HERE, "figure.css"), "utf8")}`;
    const html = htmlPage({ title: `${name} · dapple`, css, js: await bundleEntry(entry) });
    const file = args.out === undefined ? defaultPageFile(name, REPO_ROOT) : resolve(args.out);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, html);
    return { file, url: servedUrl(file) };
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
