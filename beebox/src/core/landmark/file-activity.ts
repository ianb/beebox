/**
 * File activity per landmark: when each landmark's content files last
 * changed. Backs the place menu's "Recent files" order
 * (`plan:landmark-menu-sort`, Track A), and runs only when that order is
 * chosen.
 *
 * A change is a commit that touched a file under `_content/` (the newest
 * {@link COMMIT_LIMIT} commits are read, then each new commit as HEAD moves)
 * or an uncommitted edit to a tracked file, dated by its mtime. View saves through `/api/files` do
 * not commit (`webapp/routes/api/register/files-write.ts`), so the working
 * tree is read as well. Landmark cards themselves do not count: the daily
 * `refresh-intentions` procedure commits intention edits to them, which is
 * not the person's activity. Generated docs do not count either.
 *
 * A file belongs to the deepest listed landmark whose directory holds it; the
 * root landmark (`""`) holds every `_content/` file no other landmark holds.
 */

import { lstat } from "node:fs/promises";
import * as path from "node:path";
import { boxGit } from "../../lib/git/env.js";
import { errnoCode } from "../../shared/error-guards.js";
import { LANDMARK_CONTENT_DIR } from "./root-dir.js";

/** How many commits back the committed half reads. */
const COMMIT_LIMIT = 5000;

const GENERATED_DOCS = `${LANDMARK_CONTENT_DIR}/docs/generated`;
const PATHSPEC = [LANDMARK_CONTENT_DIR, `:(exclude)${GENERATED_DOCS}`];

/** Marks a commit header in the NUL-delimited log output. */
const HEADER = "\u0001";

/** Epoch ms of the newest change, keyed by box-relative file path. */
export type LatestByPath = Map<string, number>;

function counts(file: string): boolean {
  return !file.endsWith(".landmark.card") && !file.startsWith(`${GENERATED_DOCS}/`);
}

function note(latest: LatestByPath, change: { file: string; at: number }): void {
  const { file, at } = change;
  if (!counts(file)) return;
  const seen = latest.get(file);
  if (seen === undefined || at > seen) latest.set(file, at);
}

/**
 * Parse `git log -z --name-only --format=<HEADER>%ct` output. Each commit is a
 * header token, then one token per path; git puts a newline before the first
 * path. The newest time per path wins, since traversal order does not
 * guarantee the first sighting is the newest.
 */
export function parseCommitLog(output: string): LatestByPath {
  const latest: LatestByPath = new Map();
  let at: number | null = null;
  for (const raw of output.split("\0")) {
    const field = raw.startsWith("\n") ? raw.slice(1) : raw;
    if (field.length === 0) continue;
    if (field.startsWith(HEADER)) {
      at = Number(field.slice(HEADER.length)) * 1000;
      continue;
    }
    if (at !== null && Number.isFinite(at)) note(latest, { file: field, at });
  }
  return latest;
}

interface CommitCacheEntry {
  sha: string;
  read: Promise<LatestByPath>;
}

/** One entry per box: the committed half only changes when HEAD moves. */
const commitCache = new Map<string, CommitCacheEntry>();

type Git = ReturnType<typeof boxGit>;

/** The log reads a resolved SHA or range, never HEAD, so a ref move during the read cannot mislabel the data. */
async function logPaths(git: Git, revision: string): Promise<LatestByPath> {
  return parseCommitLog(await git.raw([
    "log", revision, "-n", String(COMMIT_LIMIT), "-z", "--no-renames", "--diff-merges=combined",
    "--relative", "--name-only", `--format=${HEADER}%ct`, "--", ...PATHSPEC,
  ]));
}

async function isAncestor(git: Git, range: { from: string; to: string }): Promise<boolean> {
  // `merge-base --is-ancestor` answers by exit code alone, which simple-git
  // does not surface when stderr is empty; the merge base itself is the
  // answer instead. A missing commit throws, and the caller reads in full.
  try {
    return (await git.raw(["merge-base", range.from, range.to])).trim() === range.from;
  } catch (e) {
    console.warn(`landmark file activity: merge-base ${range.from} ${range.to} failed; reading history in full:`, e);
    return false;
  }
}

/**
 * When HEAD only moved forward, read just the new commits and fold them into
 * the cached map: the full read (about 0.85 s on a 17,000-commit box) runs
 * once per server process, not on every commit.
 */
async function readSince(git: Git, { base, from, to }: { base: Promise<LatestByPath>; from: string; to: string }): Promise<LatestByPath> {
  if (!(await isAncestor(git, { from, to }))) return logPaths(git, to);
  const [previous, added] = await Promise.all([base, logPaths(git, `${from}..${to}`)]);
  const merged = new Map(previous);
  for (const [file, at] of added) note(merged, { file, at });
  return merged;
}

async function readCommitted(boxRoot: string): Promise<LatestByPath> {
  const git = boxGit(boxRoot);
  const sha = (await git.revparse(["HEAD"])).trim();
  const cached = commitCache.get(boxRoot);
  if (cached?.sha === sha) return cached.read;
  const read = cached === undefined
    ? logPaths(git, sha)
    : readSince(git, { base: cached.read, from: cached.sha, to: sha });
  const entry: CommitCacheEntry = { sha, read };
  commitCache.set(boxRoot, entry);
  // A failure is not kept: the next open retries.
  read.catch(() => {
    if (commitCache.get(boxRoot) === entry) commitCache.delete(boxRoot);
  });
  return read;
}

/**
 * Parse `git status --porcelain=v1 -z --no-renames` output into paths. Each
 * entry is `XY <path>`; with renames off there is no second path.
 */
export function parseStatusPaths(output: string): string[] {
  return output.split("\0").filter((entry) => entry.length > 3).map((entry) => entry.slice(3));
}

async function readUncommitted(boxRoot: string, latest: LatestByPath): Promise<void> {
  // No optional locks: a menu read must not take the index lock to refresh it.
  // Tracked files only (`-uno`): listing untracked files walks the whole
  // content tree, 0.45 s of the 0.49 s status cost on a large box. A new file
  // counts once it is committed; edits to tracked files count at once.
  const output = await boxGit(boxRoot).raw(["--no-optional-locks", "status", "--porcelain=v1", "-z", "--no-renames", "-uno", "--", ...PATHSPEC]);
  await Promise.all(parseStatusPaths(output).filter(counts).map(async (file) => {
    try {
      const stat = await lstat(path.join(boxRoot, file));
      note(latest, { file, at: stat.mtimeMs });
    } catch (e) {
      // A deleted file (or one whose directory became a file) has no mtime.
      const code = errnoCode(e);
      if (code !== "ENOENT" && code !== "ENOTDIR") throw e;
    }
  }));
}

/** Newest change per content file, committed and uncommitted. */
export async function readContentActivity(boxRoot: string): Promise<LatestByPath> {
  const latest = new Map(await readCommitted(boxRoot));
  await readUncommitted(boxRoot, latest);
  return latest;
}

/** The physical directory a landmark `dir` covers (`""` is `_content`). */
function physicalDir(dir: string): string {
  return dir === "" ? LANDMARK_CONTENT_DIR : dir;
}

/**
 * Newest change per landmark dir. Each path goes to the deepest listed dir
 * that holds it, found by walking its parents against the set. Dirs with no
 * change are absent.
 */
export function fileActivityByLandmark(latest: LatestByPath, dirs: readonly string[]): Record<string, number> {
  const owners = new Map<string, string>();
  for (const dir of dirs) owners.set(physicalDir(dir), dir);
  const out: Record<string, number> = {};
  for (const [file, at] of latest) {
    let parent = path.posix.dirname(file);
    let owner: string | undefined;
    while (owner === undefined && parent !== "." && parent !== "/") {
      owner = owners.get(parent);
      parent = path.posix.dirname(parent);
    }
    if (owner === undefined) continue;
    const seen = out[owner];
    if (seen === undefined || at > seen) out[owner] = at;
  }
  return out;
}
