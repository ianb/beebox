/**
 * Turn staged raw asset blobs into annex pointers without changing what is
 * staged.
 *
 * A file staged before its extension joined `ASSET_EXTENSIONS` sits in the
 * index as raw bytes. Widening `annex.largefiles` does not reach it: git-annex
 * keeps a file that is already in the index as a git blob, and `git add` or
 * `git add --renormalize` leave it raw (measured with git-annex 10.20260717).
 * The commit guard then refuses every whole-index commit on the box. Only
 * removing the entry and adding the file again makes a pointer.
 *
 * Removing the live entry would open a window where the staged file is absent,
 * so the pointer is built in a temporary index and the live entry is replaced
 * in one `git update-index`. An interruption leaves either the raw blob or the
 * pointer staged. See plan:attach-guard-bin-text, Track 3.
 */

import { execFile } from "node:child_process";
import { copyFile, mkdtemp, rm, stat } from "node:fs/promises";
import * as path from "node:path";
import { promisify } from "node:util";
import { parseAnnexPointer } from "../../lib/annex-pointer.js";
import { withBoxGitLock } from "../../lib/git-lock.js";
import { gitEnvironment } from "../../lib/git/env.js";
import { errnoCode } from "../../shared/error-guards.js";
import { findStagedUnlistedBinaries, type StagedUnlistedBinary } from "./staged-unlisted.js";

const execFileP = promisify(execFile);

/** Larger than any annex pointer (a key line of ~100 bytes). */
const POINTER_MAX_BYTES = 1024;

/** What happened to one staged raw asset blob. */
export type RestageOutcome =
  | { relPath: string; status: "restaged"; pointerOid: string }
  /** The working file no longer matches the staged bytes; both versions are left in place. */
  | { relPath: string; status: "working-file-differs" }
  /** The working file is gone; the staged blob is left in place. */
  | { relPath: string; status: "working-file-missing" }
  /** Adding the file again did not produce a pointer holding the staged bytes. */
  | { relPath: string; status: "not-annexed"; detail: string };

function gitRunner(boxRoot: string, index?: string) {
  return async (args: string[]): Promise<string> => {
    const { stdout } = await execFileP("git", args, {
      cwd: boxRoot,
      env: gitEnvironment({ overrides: { GIT_LITERAL_PATHSPECS: "1", ...(index === undefined ? {} : { GIT_INDEX_FILE: index }) } }),
      maxBuffer: 32 * 1024 * 1024,
      encoding: "buffer",
    });
    return stdout.toString("utf8");
  };
}

/** `<mode> <oid>` of the stage-0 entry for `relPath`, or null when there is none. */
async function stagedEntry(run: ReturnType<typeof gitRunner>, relPath: string): Promise<{ mode: string; oid: string } | null> {
  const line = (await run(["ls-files", "-s", "-z", "--", relPath])).split("\0")[0] ?? "";
  const match = /^(\d+) ([\da-f]+) 0\t/.exec(line);
  return match?.[1] === undefined || match[2] === undefined ? null : { mode: match[1], oid: match[2] };
}

/** Unfiltered blob id of a file on disk, or null when it does not exist. */
async function workingHash(run: ReturnType<typeof gitRunner>, { boxRoot, relPath }: { boxRoot: string; relPath: string }): Promise<string | null> {
  try {
    await stat(path.resolve(boxRoot, relPath));
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return null;
    throw e;
  }
  return (await run(["hash-object", "--no-filters", "--", relPath])).trim();
}

async function restageOne(boxRoot: string, relPath: string): Promise<RestageOutcome> {
  const live = gitRunner(boxRoot);
  const before = await stagedEntry(live, relPath);
  if (before === null) return { relPath, status: "not-annexed", detail: "no staged entry" };
  const working = await workingHash(live, { boxRoot, relPath });
  if (working === null) return { relPath, status: "working-file-missing" };
  if (working !== before.oid) return { relPath, status: "working-file-differs" };

  const gitDir = (await live(["rev-parse", "--absolute-git-dir"])).trim();
  const directory = await mkdtemp(path.join(gitDir, "restage-index-"));
  try {
    const index = path.join(directory, "index");
    await copyFile(path.resolve(boxRoot, (await live(["rev-parse", "--git-path", "index"])).trim()), index);
    const temp = gitRunner(boxRoot, index);
    await temp(["rm", "--cached", "-q", "--", relPath]);
    await temp(["add", "--", relPath]);
    const after = await stagedEntry(temp, relPath);
    if (after === null) return { relPath, status: "not-annexed", detail: "the re-add staged nothing" };
    // A pointer is a short line; anything larger is the raw bytes staged again.
    const size = Number((await temp(["cat-file", "-s", after.oid])).trim());
    const pointer = size > POINTER_MAX_BYTES ? null : parseAnnexPointer(new Uint8Array(Buffer.from(await temp(["cat-file", "blob", after.oid]), "utf8")));
    if (pointer === null) return { relPath, status: "not-annexed", detail: "the re-add staged raw bytes again; is annex.largefiles current?" };
    const location = (await live(["annex", "contentlocation", pointer.key])).trim();
    if ((await workingHash(live, { boxRoot, relPath: location })) !== before.oid) {
      return { relPath, status: "not-annexed", detail: `annex object for ${pointer.key} does not hold the staged bytes` };
    }

    return await withBoxGitLock(boxRoot, async () => {
      const current = await stagedEntry(live, relPath);
      if (current?.oid !== before.oid) return { relPath, status: "not-annexed" as const, detail: "the staged entry changed during restage" };
      await live(["update-index", "--cacheinfo", `${after.mode},${after.oid},${relPath}`]);
      return { relPath, status: "restaged" as const, pointerOid: after.oid };
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/**
 * Staged blobs in attach scopes with an asset extension that hold raw bytes, at
 * any size above a pointer's: under the commit guard's 1 MB limit they would
 * commit raw rather than be refused.
 */
export async function findStagedRawAssets(boxRoot: string): Promise<StagedUnlistedBinary[]> {
  return (await findStagedUnlistedBinaries(boxRoot, { limitBytes: POINTER_MAX_BYTES })).filter((f) => f.allowlisted);
}

/**
 * Restage every staged blob that has an asset extension but holds raw bytes
 * (`allowlisted` findings of the commit guard). Returns one outcome per path.
 */
export async function restageRawAssets(boxRoot: string): Promise<RestageOutcome[]> {
  const raw = await findStagedRawAssets(boxRoot);
  const outcomes: RestageOutcome[] = [];
  for (const finding of raw) outcomes.push(await restageOne(boxRoot, finding.relPath));
  return outcomes;
}
