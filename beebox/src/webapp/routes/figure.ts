/**
 * Route for compiling a figure card's source attachment.
 *
 *   GET /api/figure/module.js?path=<box-relative .ts in an attach scope>
 *
 * A figure card's runnable source lives in its `<basename>.attach/` scope; the
 * frontend resolves the card's `entry` against the card path and passes the
 * resolved box-relative path here. We compile it with the shared esbuild view
 * compiler (`bundleView`), externalizing the runtime libraries — the harness
 * provides `p5`/`three`/`d3` to the sketch, which must not import them.
 *
 * A dapple figure's entry is type-checked against the figure contract
 * first; a type error is returned the same way, as a compile error. A
 * dapple figure's manifest, `dapple.json` beside the entry, is validated with
 * dapple's own check and its presentation fields ride along as the
 * `bbxFigureManifest` export; an invalid manifest is a compile error too.
 *
 * On a compile error we return a figure-shaped module exporting
 * `figureError` (a string), NOT the views route's React error component — the
 * figure harness invokes `default` as a `(lib, mount, figure)` factory, so a
 * React component there would be miscalled. The harness checks `figureError`
 * first.
 */

import type { FastifyInstance } from "fastify";
import type { Manifest } from "@ianb/dapple/sketch-check";
import * as path from "node:path";
import * as fs from "node:fs/promises";
import { bundleView } from "../views/compiler/compile.js";
import { resolveBoxNamespacePathOnDisk } from "../../lib/box-namespace-resolve.js";
import { attachDirOwnerBasename, cardBasename, isAttachDirName } from "../../shared/attach-path.js";
import { isWithin } from "../../lib/box-containment.js";
import { parseFrontmatterObject } from "../../cards/frontmatter.js";
import { errorMessage } from "../../shared/error-guards.js";
import { isRecord } from "../../shared/is-record.js";
import { checkFigureSketch, FigureCheckUnavailableError, type FigureSketchCheck } from "../../core/figure-sketch-check.js";

/**
 * Runtime libraries the harness injects into a sketch. Externalized so a stray
 * `import` resolves to nothing at bundle time (failing loudly at load) rather
 * than bundling a duplicate copy into every figure.
 */
const FIGURE_EXTERNALS = ["p5", "three", "d3"];

interface RegisterFigureRoutesOptions {
  server: FastifyInstance;
  boxRoot: string;
}

/**
 * A module the figure harness recognizes as a compile failure. `outdated`,
 * when given, is the removed call the error names (`figureOutdated`): the card
 * then says the figure needs updating.
 */
function figureErrorModule(message: string, outdated?: string): string {
  return `export const figureError = ${JSON.stringify(message)};\n${outdated === undefined ? "" : `export const figureOutdated = ${JSON.stringify(outdated)};\n`}`;
}

/**
 * The manifest fields `mountFigure` reads (dapple's `presentation.ts`): the
 * accessible description, the panel and autoplay defaults, and the renderer
 * preference. The rest of `dapple.json` is for runs and the gallery.
 */
interface FigureManifest {
  description?: string;
  presentation?: { panel?: boolean; autoplay?: boolean };
  renderers?: { preferred?: "gpu" | "svg" };
}

/** A manifest the figure cannot use: unreadable, not JSON, outside the figure, or refused by dapple's `validateManifest`. */
class FigureManifestError extends Error {
  name = "FigureManifestError";
  constructor(options: { file: string; detail: string }) {
    super(`${options.file}: ${options.detail}`);
  }
}

/** The figure's manifest is `dapple.json` beside its entry (`realSource`, a real path in the box). */
const MANIFEST_NAME = "dapple.json";

/**
 * The mount's fields of the `dapple.json` beside a dapple entry, or null when
 * the figure has none. The manifest is held to the source's constraints: its
 * real path is in the box and in the entry's own directory.
 */
async function readFigureManifest(realSource: string, realRoot: string): Promise<FigureManifest | null> {
  const dir = path.dirname(realSource);
  const file = path.relative(realRoot, path.join(dir, MANIFEST_NAME));
  let real: string;
  try {
    real = await fs.realpath(path.join(dir, MANIFEST_NAME));
  } catch (e) {
    if (isRecord(e) && e["code"] === "ENOENT") return null;
    throw e;
  }
  if (!isWithin(realRoot, real) || path.dirname(real) !== dir) throw new FigureManifestError({ file, detail: "the manifest must stay inside the figure" });
  let raw: unknown;
  try {
    raw = JSON.parse(await fs.readFile(real, "utf8"));
  } catch (e) {
    throw new FigureManifestError({ file, detail: errorMessage(e) });
  }
  // Loaded on the first figure with a manifest. The sketch-check entry does not load the runner.
  const validateManifest: (value: unknown) => asserts value is Manifest = (await import("@ianb/dapple/sketch-check")).validateManifest;
  try {
    validateManifest(raw);
  } catch (e) {
    // Every refusal names the manifest: a moment's clock is refused by the wall clock's own error type, not CliError.
    throw new FigureManifestError({ file, detail: errorMessage(e) });
  }
  const preferred = raw.renderers?.preferred;
  return {
    ...(raw.description === undefined ? {} : { description: raw.description }),
    ...(raw.presentation === undefined ? {} : { presentation: raw.presentation }),
    ...(preferred === undefined ? {} : { renderers: { preferred } }),
  };
}

/** The card that owns the attach scope holding `sourcePath` (absolute), or null. */
async function owningCard(sourcePath: string, root: string): Promise<string | null> {
  const relative = path.relative(root, sourcePath);
  const segments = relative.split(path.sep);
  const attachIndex = segments.findIndex((segment) => isAttachDirName(segment));
  if (attachIndex === -1) return null;
  const attachName = segments[attachIndex];
  if (attachName === undefined) return null;
  const owner = attachDirOwnerBasename(attachName);
  if (owner === null) return null;
  const parent = path.join(root, ...segments.slice(0, attachIndex));
  const entries = await fs.readdir(parent);
  // The owner of `Cube.attach/` is any card whose BASENAME is `Cube` —
  // `Cube.figure.card`, since a card filename carries its type
  // (`shared/attach-path.ts`, `shared/card-name.ts`). This used to look for a
  // literal `Cube.card`, which is a positional card of type "Cube" and exists
  // in no box: every figure in every box was refused with "Attach scope has no
  // owning card" while the card sat right beside its attach directory
  // (issues/closed/bugs/2026-09-05-figure-module-attach-scope-has-no-owning-card.md).
  // Case-insensitive because a case-insensitive filesystem would otherwise let
  // the same path resolve differently here than when opened.
  const card = entries.find(
    (entry) => entry.endsWith(".card") && cardBasename(entry).toLowerCase() === owner.toLowerCase(),
  );
  return card === undefined ? null : path.join(parent, card);
}

/** Whether the card's `runtime` is dapple. */
async function isDappleCard(card: string): Promise<boolean> {
  return parseFrontmatterObject(await fs.readFile(card, "utf8"))?.["runtime"] === "dapple";
}

/**
 * For a dapple figure, the figure contract check
 * (`core/figure-sketch-check.ts`): a type error becomes the figure's error,
 * as `bbx figure run` reports it, and one that names a spelling dapple
 * retired also marks the figure as written for the earlier dapple. Null
 * when the figure is clean.
 */
async function sketchCheckModule(options: { source: string; root: string }): Promise<string | null> {
  const { source, root } = options;
  let check: FigureSketchCheck;
  try {
    check = await checkFigureSketch(root, source);
  } catch (e) {
    if (e instanceof FigureCheckUnavailableError) return figureErrorModule(e.message);
    throw e;
  }
  if (check.ok) return null;
  const message = `${path.relative(root, source)}: the figure does not type-check:\n${check.lines.join("\n")}`;
  return figureErrorModule(message, check.removed);
}

export function registerFigureRoutes(options: RegisterFigureRoutesOptions): void {
  const { server, boxRoot } = options;

  server.get<{ Querystring: { path?: string } }>(
    "/api/figure/module.js",
    async (request, reply) => {
      const reqPath = request.query.path ?? "";
      if (reqPath === "") {
        return reply.status(400).send({ error: "Missing ?path" });
      }

      // Box containment + namespace fence, checked on the RESOLVED path
      // (`plan:one-root-box-layout` Track B).
      const ns = await resolveBoxNamespacePathOnDisk({ boxRoot, rawPath: reqPath, mode: "read" });
      if (!ns.ok) {
        const error = ns.reason === "display-form" ? ns.message : "Path outside box";
        return reply.status(400).send({ error });
      }
      const { resolved } = ns;

      // A figure's code lives in `<card>.attach/…` and is TypeScript — refuse to
      // compile a loose box file as a module, so this endpoint can't be turned
      // into a general code server for arbitrary box paths.
      const ext = path.extname(resolved);
      const inAttachScope = resolved.split(path.sep).some((seg) => isAttachDirName(seg));
      if (!inAttachScope || (ext !== ".ts" && ext !== ".tsx")) {
        return reply
          .status(400)
          .send({ error: "Not a figure source (.ts/.tsx in an attach scope)" });
      }

      // Resolve symlinks before trusting the path. The containment check above
      // guards only the *literal* path, but stat/read/compile follow symlinks —
      // a symlink inside an attach dir pointing outside the box (or at a loose
      // in-box file) would otherwise escape both the box-containment and the
      // figure-source guards and leak file contents. realpath canonicalizes
      // every segment; a dangling symlink or absent file throws → a clean 404.
      //
      // TOCTOU note: a path component swapped between this realpath and the
      // compile below would let bundleView read a different target than the one
      // validated. Accepted for a single-owner box (the box is not a multi-tenant
      // host and figure entries are authored in-box, not synced from outside);
      // closing it fully would need an fd-based read esbuild doesn't offer here.
      let realResolved: string;
      let realRoot: string;
      try {
        realResolved = await fs.realpath(resolved);
        realRoot = await fs.realpath(path.resolve(boxRoot));
      } catch (_e) {
        // Absent path or dangling symlink — a 404, distinct from a compile
        // error, carrying no detail beyond "missing".
        return reply.status(404).send({ error: "Source not found" });
      }

      // Re-run containment AND the figure-source guard on the REAL path: a
      // symlink's target must itself be an in-box `.ts`/`.tsx` in an attach
      // scope, or it is refused before any read/compile.
      if (!isWithin(realRoot, realResolved)) {
        return reply.status(400).send({ error: "Path outside box" });
      }
      const realExt = path.extname(realResolved);
      const realInAttachScope = realResolved.split(path.sep).some((seg) => isAttachDirName(seg));
      if (!realInAttachScope || (realExt !== ".ts" && realExt !== ".tsx")) {
        return reply
          .status(400)
          .send({ error: "Not a figure source (.ts/.tsx in an attach scope)" });
      }
      const card = await owningCard(realResolved, realRoot);
      if (card === null) {
        return reply.status(400).send({ error: "Attach scope has no owning card" });
      }

      let isFile = false;
      try {
        const stat = await fs.stat(realResolved);
        isFile = stat.isFile();
      } catch (_e) {
        // stat throwing means the path is absent — a 404, distinct from a
        // compile error. The error carries no detail beyond "missing".
        isFile = false;
      }
      if (!isFile) {
        return reply.status(404).send({ error: "Source not found" });
      }

      const dapple = await isDappleCard(card);
      const failedCheck = dapple ? await sketchCheckModule({ source: realResolved, root: realRoot }) : null;
      if (failedCheck !== null) {
        return reply
          .header("Content-Type", "application/javascript")
          .header("Cache-Control", "no-cache")
          .send(failedCheck);
      }
      let manifest: FigureManifest | null = null;
      try {
        manifest = dapple ? await readFigureManifest(realResolved, realRoot) : null;
      } catch (e) {
        if (!(e instanceof FigureManifestError)) throw e;
        return reply
          .header("Content-Type", "application/javascript")
          .header("Cache-Control", "no-cache")
          .send(figureErrorModule(e.message));
      }

      try {
        // cache: false — always reflect current disk state. bundleView's
        // mtime+size cache misses same-tick same-length edits and never notices
        // an edited *imported* helper (it keys on the entry's stat only); a
        // single-file sketch recompiles in milliseconds, and FigureView only
        // fetches on mount + file-change (not polled), so freshness beats reuse.
        const { output } = await bundleView(realResolved, { external: FIGURE_EXTERNALS, cache: false, images: true });
        return reply
          .header("Content-Type", "application/javascript")
          .header("Cache-Control", "no-cache")
          .send(manifest === null ? output : `${output}export const bbxFigureManifest = ${JSON.stringify(manifest)};\n`);
      } catch (e) {
        // The message may include the offending source line — intended: on a
        // single-owner box the figure's author is its viewer, so the compile
        // error is debugging feedback, not a cross-tenant content leak.
        const message = e instanceof Error ? e.message : String(e);
        return reply
          .header("Content-Type", "application/javascript")
          .header("Cache-Control", "no-cache")
          .send(figureErrorModule(message));
      }
    }
  );
}
