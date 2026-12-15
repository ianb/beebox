/**
 * `bbx figure run --out <dir>`: a run's output in a new folder under the box's
 * `_tmp/`, which the run creates and never replaces. The target is reserved
 * empty before the run, the child writes into a sibling staging folder, and
 * one rename publishes it. An existing path is refused, never written into.
 *
 * Plan: plan:figure-run-compare, Track 2.
 */
import { randomBytes } from "node:crypto";
import { existsSync, promises as fs } from "node:fs";
import * as path from "node:path";
import { boxTmpDir } from "../../../lib/box-tmp.js";
import { findReservedNestedSegment } from "../../../lib/box-reserved-segments.js";
import { errnoCode, errorMessage } from "../../../shared/error-guards.js";

/** The name start of a run's private staging folder, beside its `--out` target. */
export const STAGING_PREFIX = ".figure-staging-";

/**
 * Why the box's `_tmp/` cannot hold run output, or null: it must be a real folder strictly inside the box (after
 * symlinks). Checked before any run creates a folder through it; created when missing.
 */
export async function boxTmpProblem(boxRoot: string): Promise<string | null> {
  const tmp = boxTmpDir(boxRoot);
  await fs.mkdir(tmp).catch((error: unknown) => {
    if (errnoCode(error) !== "EEXIST") throw error;
  });
  const real = await fs.realpath(tmp).catch(() => null);
  const stat = real === null ? undefined : await fs.stat(real);
  const fromRoot = real === null ? "" : path.relative(await fs.realpath(boxRoot), real);
  if (stat?.isDirectory() !== true || fromRoot === "" || fromRoot.startsWith("..") || path.isAbsolute(fromRoot)) return "the box's _tmp is not a folder inside this box; ask the boxholder";
  return null;
}

/** Why `--out <out>` is refused, or null: it must be a box-relative folder below `_tmp/` with no reserved area name in it. */
export function outPathProblem(out: string): string | null {
  const refuse = (why: string): string => `--out ${out}: ${why}`;
  if (path.isAbsolute(out)) return refuse("give a box-relative path under _tmp/, such as _tmp/cmp/legend-before");
  const segments = path.normalize(out).split(path.sep).filter((s) => s !== "" && s !== ".");
  if (segments[0] === "..") return refuse("not inside this box");
  if (segments[0] !== "_tmp") return refuse("must be under _tmp/, such as _tmp/cmp/legend-before");
  if (segments.length === 1) return refuse("name a new folder under _tmp/, not _tmp itself");
  // A default run replaces folders under _tmp/figure-run/ whole, so a kept run there would not stay kept.
  // Compared without case: a macOS box's file system treats FIGURE-RUN as figure-run.
  if (segments[1]?.toLowerCase() === "figure-run") return refuse("_tmp/figure-run/ holds the default runs, which replace their folders; name a folder elsewhere under _tmp/");
  if (segments[1]?.toLowerCase() === "figure-diff") return refuse("_tmp/figure-diff/ holds bbx figure diff's views, which each diff replaces; name a folder elsewhere under _tmp/");
  if (segments.some((s) => s.toLowerCase().startsWith(STAGING_PREFIX))) return refuse(`${STAGING_PREFIX}… folders are other runs' staging; name another folder`);
  const reserved = findReservedNestedSegment(segments.join("/"));
  if (reserved !== null) return refuse(`"${reserved}" is a reserved box-area name; drop it from the path`);
  return null;
}

/**
 * Create `--out`'s folder, empty, and a private staging folder beside it (created exclusively, so no other run
 * shares it; the child writes into its `out/`). Missing parents are created one level at a time below the box's
 * `_tmp/` (checked by `boxTmpProblem` first), and any that is a symlink or not a folder is refused. A target that
 * exists is refused. A refusal is returned as `problem`, for the caller's error.
 */
export async function reserveOut(boxRoot: string, out: string): Promise<{ target: string; staging: string } | { problem: string }> {
  const problem = outPathProblem(out);
  if (problem !== null) return { problem };
  const tmpProblem = await boxTmpProblem(boxRoot);
  if (tmpProblem !== null) return { problem: `--out ${out}: ${tmpProblem}` };
  const tmp = boxTmpDir(boxRoot);
  const [, ...below] = path.normalize(out).split(path.sep).filter((s) => s !== "" && s !== ".");
  const name = below.at(-1) ?? "";
  let parent = tmp;
  for (const segment of below.slice(0, -1)) {
    parent = path.join(parent, segment);
    await fs.mkdir(parent).catch((error: unknown) => {
      if (errnoCode(error) !== "EEXIST") throw error;
    });
    const stat = await fs.lstat(parent);
    if (stat.isSymbolicLink() || !stat.isDirectory()) return { problem: `--out ${out}: ${path.relative(boxRoot, parent)} is ${stat.isSymbolicLink() ? "a symlink" : "not a folder"}; name a path of plain folders` };
  }
  const target = path.join(parent, name);
  try {
    await fs.mkdir(target);
  } catch (error) {
    if (errnoCode(error) === "EEXIST") return { problem: `--out ${out}: already exists; name a new folder` };
    throw error;
  }
  for (let attempt = 0; ; attempt++) {
    const staging = path.join(parent, `${STAGING_PREFIX}${randomBytes(4).toString("hex")}`);
    try {
      await fs.mkdir(staging);
      return { target, staging };
    } catch (error) {
      if (errnoCode(error) !== "EEXIST" || attempt >= 3) {
        await fs.rmdir(target);
        throw error;
      }
    }
  }
}

/** True when `dir` exists and is not empty: dapple creates its output folder before the first image, so an empty one is no output. */
export async function holdsFiles(dir: string): Promise<boolean> {
  return existsSync(dir) && (await fs.readdir(dir)).length > 0;
}

/**
 * Publish a finished `--out` run: rename `staging/out` onto the empty reserved `target`, then remove the empty
 * staging folder. A run that wrote no transcript (or never started) removes its staging folder and the empty
 * target instead; each removal runs even if the other fails. Returns an error to report, or a note.
 */
export async function publishOut(boxRoot: string, dirs: { staging: string; target: string }): Promise<{ error?: string; note?: string }> {
  const { staging, target } = dirs;
  const written = path.join(staging, "out");
  const rel = (p: string): string => path.relative(boxRoot, p);
  if (!existsSync(path.join(written, "transcript.md"))) {
    const wrote = await holdsFiles(written);
    // Both are this run's own: the staging folder was created exclusively, and the target is removed only while empty.
    const [, emptied] = await Promise.allSettled([fs.rm(staging, { recursive: true, force: true }), fs.rmdir(target)]);
    const kept = emptied.status === "rejected" && existsSync(target);
    const note = kept ? `${rel(target)} was not removed: something else wrote into it` : `${rel(target)} was not created`;
    return wrote ? { note: `partial output discarded: the run wrote no transcript, so ${note}` } : kept ? { note } : {};
  }
  try {
    await fs.rename(written, target);
  } catch (error) {
    return { error: `could not publish the run's output ${rel(written)} to ${rel(target)} (${errorMessage(error)}); both are left as they are` };
  }
  // Empty now; one left behind (it should not be) goes with the 7-day _tmp sweep.
  await fs.rmdir(staging).catch(() => {});
  return {};
}
