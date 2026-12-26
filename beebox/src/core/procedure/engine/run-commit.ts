/**
 * The commits a procedure run makes. The engine commits everything a step left,
 * its own run card included, but an edit that was already uncommitted when the
 * run started belongs to a person or a chat, and stays as it was.
 */

import { changedSince, type CommitBaseline } from "../../agent/invoke/core.js";
import { changedFiles, commit, getHead, stageAll, stageAndCommitPaths, withBoxGitLock } from "../../../lib/git/core/operations.js";

export interface RunCommitOptions {
  /** Given the files that go in, as box-relative paths. */
  message: string | ((files: string[]) => string);
  trailers: Record<string, string>;
}

/** Commit what the run changed; returns the new commit, or HEAD when the run left nothing. */
export type CommitRunWork = (options: RunCommitOptions) => Promise<string>;

/**
 * `baseline` is null for a resumed run: what the interrupted attempt left cannot
 * be told from other edits, so every change counts as the run's.
 */
export function createRunCommit(boxRoot: string, baseline: CommitBaseline | null): CommitRunWork {
  // The status read decides what to commit, so it belongs inside the lock with
  // the commit: read outside, another writer could commit or stage in between
  // and its work would land under this run's name.
  return ({ message, trailers }) => withBoxGitLock(boxRoot, async () => {
    const changed = await changedFiles(boxRoot, ["."]);
    const files = baseline === null ? changed : await changedSince(boxRoot, baseline);
    if (files.length === 0) return getHead(boxRoot);
    const options = { message: typeof message === "string" ? message : message(files), trailers };
    if (files.length === changed.length) {
      await stageAll(boxRoot);
      return commit(boxRoot, options);
    }
    return (await stageAndCommitPaths(boxRoot, { ...options, paths: files, excludeOversized: true })) ?? getHead(boxRoot);
  });
}
