/**
 * Where a box keeps built still images for canvas-loop figures, and how a
 * set is named: `_tmp/figure-stills/<fingerprint>/`, one directory per
 * fingerprint of the exact bytes a figure was compiled from
 * (`webapp/views/compiler/sources.ts`) and canvas-loop's `STILL_BUILD`. No
 * card key: the entry's box path is one of the hashed ids. A set is
 * published whole by one rename from a `staging-<uuid>/` sibling, so a
 * published path never changes its bytes; housekeeping sweeps the whole
 * directory a week after its newest file.
 *
 * Plan: plan:canvas-loop-tiles, Track 3.
 */
import { createHash } from "node:crypto";
import { existsSync, promises as fs, realpathSync } from "node:fs";
import * as path from "node:path";
import { readStillManifest, STILL_BUILD, STILL_MANIFEST, StillManifestError, stillFile, type StillManifest } from "@ianbicking/canvas-loop";
import { boxTmpDir } from "../lib/box-tmp.js";
import { errnoCode } from "../shared/error-guards.js";
import { FIGURE_STILLS_EXPORT, type FigureStillPaths } from "../shared/figure-stills.js";

/** The cache's box-relative directory. */
export const STILLS_CACHE = "_tmp/figure-stills";

const FINGERPRINT = /^[0-9a-f]{64}$/u;

/** A fingerprint or cache path that does not hold. */
export class StillsCacheError extends Error {
  constructor(options: { detail: string }) {
    super(`figure stills: ${options.detail}`);
    this.name = "StillsCacheError";
  }
}

/** SHA-256 over the sources (ids and hashes, in id order) and `STILL_BUILD` (`build` overrides it, for tests). */
export function stillsFingerprint(sources: ReadonlyArray<{ id: string; sha256: string }>, build?: number): string {
  const sorted = sources.toSorted((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).map(({ id, sha256 }) => [id, sha256]);
  return createHash("sha256").update(JSON.stringify({ build: build ?? STILL_BUILD, sources: sorted })).digest("hex");
}

/** A set's box-relative directory, `_tmp/figure-stills/<fingerprint>`; refuses anything but 64 lower-case hex digits. */
export function stillsSetPath(fingerprint: string): string {
  if (!FINGERPRINT.test(fingerprint)) throw new StillsCacheError({ detail: `not a fingerprint: ${JSON.stringify(fingerprint.slice(0, 80))}` });
  return `${STILLS_CACHE}/${fingerprint}`;
}

/** The absolute directory of a set in `boxRoot`. */
export function stillsSetDir(boxRoot: string, fingerprint: string): string {
  return path.join(boxRoot, ...stillsSetPath(fingerprint).split("/"));
}

/** Still name → box-relative image path for each built still of a set's manifest. */
export function stillPaths(fingerprint: string, manifest: StillManifest): Record<string, string> {
  const dir = stillsSetPath(fingerprint);
  const out: Record<string, string> = {};
  for (const [name, still] of Object.entries(manifest.stills)) if (still.built) out[name] = `${dir}/${stillFile(name)}`;
  return out;
}

/** The published set's manifest for `fingerprint`, or null when none is published. A manifest that does not hold throws `StillManifestError`. */
export async function readPublishedStills(boxRoot: string, fingerprint: string): Promise<StillManifest | null> {
  let text: string;
  try {
    text = await fs.readFile(path.join(stillsSetDir(boxRoot, fingerprint), STILL_MANIFEST), "utf8");
  } catch (error) {
    if (errnoCode(error) === "ENOENT") return null;
    throw error;
  }
  return readStillManifest(text);
}

/**
 * The text to append to a compiled figure module whose set is published:
 * a local constant holding the still paths, exported as `"bbx:stills"`.
 * Empty when the compiled text already uses the local name, so nothing is
 * appended rather than a module that would not parse.
 */
export function stillsExportSource(output: string, set: { fingerprint: string; paths: FigureStillPaths }): string {
  const local = `__bbxStills_${set.fingerprint.slice(0, 12)}`;
  if (output.includes(local)) return "";
  return `\nconst ${local} = ${JSON.stringify(set.paths)};\nexport { ${local} as ${JSON.stringify(FIGURE_STILLS_EXPORT)} };\n`;
}

/** What the module route appends for this compile's sources: the export, or "" with no published set (or a manifest that does not hold, which is logged). */
export async function stillsExportFor(a: { boxRoot: string; output: string; sources: ReadonlyArray<{ id: string; sha256: string }> }): Promise<string> {
  const fingerprint = stillsFingerprint(a.sources);
  let manifest: StillManifest | null;
  try {
    manifest = await readPublishedStills(a.boxRoot, fingerprint);
  } catch (error) {
    if (!(error instanceof StillManifestError)) throw error;
    console.warn(`figure stills: ${stillsSetPath(fingerprint)}: ${error.message}; the figure draws its stills live. Remove the directory and run bbx figure stills again.`);
    return "";
  }
  return manifest === null ? "" : stillsExportSource(a.output, { fingerprint, paths: stillPaths(fingerprint, manifest) });
}

/**
 * Create `_tmp/figure-stills/` if missing and return it (absolute). Refuses a
 * `_tmp` or cache directory that is a symlink or leads outside the box: a
 * build writes and renames there.
 */
export async function ensureStillsCache(boxRoot: string): Promise<string> {
  const tmp = boxTmpDir(boxRoot);
  await fs.mkdir(tmp, { recursive: true });
  const cache = path.join(tmp, path.basename(STILLS_CACHE));
  await fs.mkdir(cache).catch((error: unknown) => {
    if (errnoCode(error) !== "EEXIST") throw error;
  });
  const fromRoot = path.relative(realpathSync(boxRoot), realpathSync(cache));
  if ((await fs.lstat(cache)).isSymbolicLink() || fromRoot !== STILLS_CACHE.split("/").join(path.sep)) {
    throw new StillsCacheError({ detail: `${STILLS_CACHE} leads outside this box or is a symlink; remove it and build again` });
  }
  return cache;
}

/**
 * Publish a finished build: rename `staging` to the set's directory. When
 * another build published that fingerprint first, `staging` is removed and
 * the other set stands (`published: false`).
 */
export async function publishStills(a: { boxRoot: string; fingerprint: string; staging: string }): Promise<{ published: boolean }> {
  const target = stillsSetDir(a.boxRoot, a.fingerprint);
  // An existing directory, even an empty one, is never replaced: a set is whole or absent.
  if (existsSync(target)) {
    await fs.rm(a.staging, { recursive: true, force: true });
    return { published: false };
  }
  try {
    await fs.rename(a.staging, target);
    return { published: true };
  } catch (error) {
    const code = errnoCode(error);
    if (code !== "ENOTEMPTY" && code !== "EEXIST") throw error;
    await fs.rm(a.staging, { recursive: true, force: true });
    return { published: false };
  }
}
