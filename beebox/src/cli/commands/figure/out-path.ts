/**
 * `bbx figure run --out <dir>`: a run's output in a new folder under the box's
 * `_tmp/`, which the run creates and never replaces. The target is reserved
 * empty before the run, the child writes into a sibling staging folder, and
 * one rename publishes it. An existing path is refused, never written into.
 *
 * Plan: plan:figure-run-compare, Track 2.
 */
import { randomUUID } from "node:crypto";
import { existsSync, promises as fs, realpathSync } from "node:fs";
import * as path from "node:path";
import { boxTmpDir } from "../../../lib/box-tmp.js";
import { findReservedNestedSegment } from "../../../lib/box-reserved-segments.js";
import { errnoCode, errorMessage } from "../../../shared/error-guards.js";

/** Why `--out <out>` is refused, or null: it must be a box-relative folder below `_tmp/` with no reserved area name in it. */
export function outPathProblem(out: string): string | null {
  const refuse = (why: string): string => `--out ${out}: ${why}`;
  if (path.isAbsolute(out)) return refuse("give a box-relative path under _tmp/, such as _tmp/cmp/legend-before");
  const segments = path.normalize(out).split(path.sep).filter((s) => s !== "" && s !== ".");
  if (segments[0] === "..") return refuse("not inside this box");
  if (segments[0] !== "_tmp") return refuse("must be under _tmp/, such as _tmp/cmp/legend-before");
  if (segments.length === 1) return refuse("name a new folder under _tmp/, not _tmp itself");
  const reserved = findReservedNestedSegment(segments.join("/"));
  if (reserved !== null) return refuse(`"${reserved}" is a reserved box-area name; drop it from the path`);
  return null;
}

/**
 * Create `--out`'s folder, empty, and name its staging sibling. Missing parents are created one level at a time
 * below the box's `_tmp/`, and any that is a symlink or not a folder is refused. A target that exists is refused.
 * A refusal is returned as `problem`, for the caller's error.
 */
export async function reserveOut(boxRoot: string, out: string): Promise<{ target: string; staging: string } | { problem: string }> {
  const problem = outPathProblem(out);
  if (problem !== null) return { problem };
  const tmp = boxTmpDir(boxRoot);
  await fs.mkdir(tmp, { recursive: true });
  const fromRoot = path.relative(realpathSync(boxRoot), realpathSync(tmp));
  if (fromRoot.startsWith("..") || path.isAbsolute(fromRoot)) return { problem: `--out ${out}: the box's _tmp links outside this box` };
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
  return { target, staging: path.join(parent, `.${name}.staging-${randomUUID()}`) };
}

/**
 * Publish a finished `--out` run: rename `staging` onto the empty reserved `target`. A run that wrote no transcript
 * (or never started) removes its staging folder and the empty target instead. Returns an error to report, or a note.
 */
export async function publishOut(boxRoot: string, dirs: { staging: string; target: string }): Promise<{ error?: string; note?: string }> {
  const { staging, target } = dirs;
  const rel = (p: string): string => path.relative(boxRoot, p);
  if (!existsSync(path.join(staging, "transcript.md"))) {
    const wrote = existsSync(staging);
    await fs.rm(staging, { recursive: true, force: true });
    // Not recursive: anything written into the target since it was reserved stays, with the folder.
    const kept = await fs.rmdir(target).then(() => false, () => existsSync(target));
    const note = kept ? `${rel(target)} was not removed: something else wrote into it` : `${rel(target)} was not created`;
    return wrote ? { note: `partial output discarded: the run wrote no transcript, so ${note}` } : kept ? { note } : {};
  }
  try {
    await fs.rename(staging, target);
    return {};
  } catch (error) {
    return { error: `could not publish the run's output ${rel(staging)} to ${rel(target)} (${errorMessage(error)}); both are left as they are` };
  }
}
