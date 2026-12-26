/**
 * The commits a procedure run makes. The engine commits everything a step left,
 * its own run card included, but an edit that was already uncommitted when the
 * run started belongs to a person or a chat, and stays as it was.
 */

import { existsSync } from "node:fs";
import * as path from "node:path";
import { changedSince, type CommitBaseline } from "../../agent/invoke/core.js";
import { boxGit } from "../../../lib/git/env.js";
import { changedFiles, commit, getHead, stageAll, stageAndCommitPaths, withBoxGitLock } from "../../../lib/git/core/operations.js";

export interface RunCommitOptions {
  /** Given the files that go in, as box-relative paths. */
  message: string | ((files: string[]) => string);
  trailers: Record<string, string>;
}

/** Commit what the run changed; returns the new commit, or HEAD when the run left nothing. */
export type CommitRunWork = (options: RunCommitOptions) => Promise<string>;

/**
 * Why a run cannot start now, or null. Git refuses a commit of named files while
 * a merge, or a commit being copied from another branch, is unfinished; a commit
 * of the whole box would finish it, conflict markers included.
 */
export async function unfinishedMerge(boxRoot: string): Promise<string | null> {
  for (const ref of ["MERGE_HEAD", "CHERRY_PICK_HEAD"]) {
    const file = (await boxGit(boxRoot).revparse(["--git-path", ref])).trim();
    if (existsSync(path.resolve(boxRoot, file))) {
      return "A git merge is unfinished in this box, so a procedure cannot commit its work. `git status` in the box says how to finish or cancel it; then run the procedure again.";
    }
  }
  return null;
}

/**
 * `baseline` is null for a resumed run: what the interrupted attempt left cannot
 * be told from other edits, so every change counts as the run's.
 */
export function createRunCommit(boxRoot: string, baseline: CommitBaseline | null): CommitRunWork {
  // A file the run has committed is the run's from then on: put back to what it
  // held before the run, it differs from HEAD and has to be committed again.
  const theirs = baseline === null ? null : { tracked: new Map(baseline.tracked), untracked: new Map(baseline.untracked) };
  // The status read decides what to commit, so it belongs inside the lock with
  // the commit: read outside, another writer could commit or stage in between
  // and its work would land under this run's name.
  return ({ message, trailers }) => withBoxGitLock(boxRoot, async () => {
    const files = theirs === null ? await changedFiles(boxRoot, ["."]) : await changedSince(boxRoot, theirs);
    if (files.length === 0) return getHead(boxRoot);
    const options = { message: typeof message === "string" ? message : message(files), trailers };
    if (theirs === null) {
      await stageAll(boxRoot);
      return commit(boxRoot, options);
    }
    // By path even when every change is the run's: another writer can stage a
    // file after the status read, and a whole-box commit would take it.
    const committed = await stageAndCommitPaths(boxRoot, { ...options, paths: files, excludeOversized: true });
    const shared = files.filter((file) => theirs.tracked.has(file) || theirs.untracked.has(file));
    const stillChanged = new Set(await changedFiles(boxRoot, shared));
    for (const file of shared.filter((name) => !stillChanged.has(name))) {
      theirs.tracked.delete(file);
      theirs.untracked.delete(file);
    }
    return committed ?? getHead(boxRoot);
  });
}
