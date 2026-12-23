/**
 * Listing the paths staged in git's index.
 *
 * One definition of the diff invocation the commit-time checks share.
 * `--relative` is the load-bearing flag: it reports paths relative to (and
 * scoped to) `dir` instead of the repository root, which matters because a v2
 * box's root (`content/`) is not the repo root — the package root is, and git
 * runs hooks from there (see "THE TRAP" in `core/install-validation-hooks.ts`).
 */

import { execFile } from "node:child_process";
import * as path from "node:path";
import { promisify } from "node:util";
import { isTrashedCard } from "./paths/core.js";
import { gitEnvironment } from "./git/env.js";

const execFileP = promisify(execFile);

/**
 * Paths staged in `dir`'s index, relative to `dir`, filtered by git's
 * `--diff-filter` letters (e.g. `"ACMR"` for added/copied/modified/renamed,
 * `"DR"` for deletes and renames). A rename reports its destination path.
 */
export async function listStagedRelPaths(
  dir: string,
  { diffFilter }: { diffFilter: string }
): Promise<string[]> {
  // `-z` (NUL separators) is load-bearing for correctness, not a nicety:
  // without it git C-quotes any path with non-ASCII or special characters
  // (core.quotePath), and a quoted name silently matches nothing downstream —
  // in the staged-unlisted guard it would make `git cat-file` report the blob
  // "missing" and a >1MB binary with a unicode filename would pass unchecked.
  const { stdout } = await execFileP(
    "git",
    ["diff", "--cached", "--name-only", "-z", `--diff-filter=${diffFilter}`, "--relative"],
    { cwd: dir, maxBuffer: 10 * 1024 * 1024, env: gitEnvironment() }
  );
  return stdout.split("\0").filter((line) => line !== "");
}

/** One rename git found in the staged changes, paths relative to `dir`. */
export interface StagedRename {
  from: string;
  to: string;
  /** Git's similarity score, 50 to 100. */
  similarity: number;
}

async function gitPaths(dir: string, args: readonly string[]): Promise<string[]> {
  const { stdout } = await execFileP("git", [...args], { cwd: dir, maxBuffer: 50 * 1024 * 1024, env: gitEnvironment() });
  return stdout.split("\0").filter((field) => field !== "");
}

/** The renames staged in `dir`'s index. */
export async function listStagedRenames(dir: string): Promise<StagedRename[]> {
  // Each record is three fields: `R<score>`, the old path, the new path.
  const fields = await gitPaths(dir, ["diff", "--cached", "-M", "--name-status", "-z", "--diff-filter=R", "--relative"]);
  const renames: StagedRename[] = [];
  for (let i = 0; i + 2 < fields.length; i += 3) {
    const [status, from, to] = fields.slice(i, i + 3);
    if (status !== undefined && from !== undefined && to !== undefined) renames.push({ from, to, similarity: Number(status.slice(1)) });
  }
  return renames;
}

/** Every regular file in `dir`'s index: no symlinks and no submodules. */
export async function listTrackedFiles(dir: string): Promise<string[]> {
  // Each record is `<mode> <object> <stage>\t<path>`; a regular file's mode starts with 100.
  const records = await gitPaths(dir, ["ls-files", "-s", "-z"]);
  return records.filter((record) => record.startsWith("100")).map((record) => record.slice(record.indexOf("\t") + 1));
}

/** Tracked paths whose working copy differs from the index. */
export async function listUnstagedRelPaths(dir: string): Promise<string[]> {
  return gitPaths(dir, ["diff", "--name-only", "-z", "--relative"]);
}

export async function stageRelPaths(dir: string, paths: readonly string[]): Promise<void> {
  // Literal: a name such as `Notes[1].md` is otherwise a pattern that also matches `Notes1.md`.
  await gitPaths(dir, ["--literal-pathspecs", "add", "--", ...paths]);
}

/**
 * True inside the pre-commit hook of `git commit -- <paths>`. Git gives that
 * hook a temporary index and prepared the real one beforehand, so a path the
 * hook stages would enter the commit and be staged for reversal afterwards.
 */
export function isPartialCommit(): boolean {
  return path.basename(process.env.GIT_INDEX_FILE ?? "").startsWith("next-index-");
}

/**
 * The staged content of `relPath` (relative to `dir`): the blob the commit
 * will record, which can differ from the working copy.
 */
export async function readStagedFile(dir: string, relPath: string): Promise<string> {
  const { stdout } = await execFileP("git", ["show", `:./${relPath}`], { cwd: dir, maxBuffer: 10 * 1024 * 1024, env: gitEnvironment() });
  return stdout;
}

/**
 * Absolute paths of the git-staged `.card` files in `boxRoot`, skipping trashed
 * cards (an implicit scan never lints the trash — see `isTrashedCard`).
 */
export async function listStagedCards(boxRoot: string): Promise<string[]> {
  const staged = await listStagedRelPaths(boxRoot, { diffFilter: "ACMR" });
  return staged
    .filter((rel) => rel.endsWith(".card") && !isTrashedCard(rel))
    .map((rel) => path.join(boxRoot, rel));
}
