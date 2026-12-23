/**
 * Read the repository at one commit, so ledger facts and evidence describe a
 * fixed tree and stay checkable after the code moves on.
 */
import { spawnSync } from "node:child_process";
import { git, gitOrNull } from "../git.js";

const MAX_BUFFER = 1024 * 1024 * 1024;

class BlobReadError extends Error {
  readonly commit: string;
  constructor(commit: string) {
    super("git cat-file --batch gave an answer this reader cannot parse");
    this.name = "BlobReadError";
    this.commit = commit;
  }
}

export interface Snapshot {
  commit: string;
  paths: string[];
  /** Text of every tracked file; binary files are left out. */
  text: Map<string, string>;
}

export function readSnapshot(params: { repoRoot: string; commit: string }): Snapshot {
  const { repoRoot, commit } = params;
  const paths = git(["ls-tree", "-r", "-z", "--name-only", commit], { cwd: repoRoot, onError: "throw" })
    .split("\0")
    .filter((path) => path.length > 0 && !path.includes("\n"));
  const result = spawnSync("git", ["cat-file", "--batch"], {
    cwd: repoRoot,
    input: paths.map((path) => `${commit}:${path}\n`).join(""),
    maxBuffer: MAX_BUFFER,
  });
  if (result.status !== 0) throw new BlobReadError(commit);
  return { commit, paths, text: splitBatch({ out: result.stdout, paths, commit }) };
}

function splitBatch(params: { out: Buffer; paths: string[]; commit: string }): Map<string, string> {
  const { out, paths, commit } = params;
  const text = new Map<string, string>();
  let offset = 0;
  for (const path of paths) {
    const headerEnd = out.indexOf(10, offset);
    const header = out.toString("utf8", offset, headerEnd).split(" ");
    const size = Number(header[2]);
    // A submodule is listed by ls-tree but has no blob: "<ref> missing".
    if (header.at(-1) === "missing") {
      offset = headerEnd + 1;
      continue;
    }
    if (!Number.isInteger(size)) throw new BlobReadError(commit);
    const blob = out.subarray(headerEnd + 1, headerEnd + 1 + size);
    if (!blob.subarray(0, 8000).includes(0)) text.set(path, blob.toString("utf8"));
    offset = headerEnd + 1 + size + 1;
  }
  return text;
}

/** Files at `commit` holding `search` as a fixed string, under `within`. */
export function searchFiles(params: {
  repoRoot: string;
  commit: string;
  search: string;
  within: string[];
}): string[] {
  const { repoRoot, commit, search, within } = params;
  const out = gitOrNull(["grep", "-l", "-F", "-e", search, commit, "--", ...within], { cwd: repoRoot });
  if (out === null) return [];
  return out
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => line.slice(commit.length + 1));
}

export interface History {
  created: string;
  lastChange: string;
  commits: number;
}

/** A commit over this many files is a move or a bulk rename, not a change to each. */
const BULK_COMMIT_FILES = 150;

/** First, last and number of changes per file, following renames. */
export function readHistory(params: { repoRoot: string; commit: string; root: string }): Map<string, History> {
  const log = git(
    ["log", "--no-merges", "-M", "--name-status", "--date=short", "--format=%x01%ad", params.commit, "--", params.root],
    { cwd: params.repoRoot, onError: "throw", maxBuffer: MAX_BUFFER },
  );
  const history = new Map<string, History>();
  /** Older path to the path it has at `commit`. */
  const current = new Map<string, string>();
  for (const chunk of log.split("\u0001").slice(1)) {
    const [date = "", ...lines] = chunk.split("\n").filter((line) => line !== "");
    for (const line of lines) {
      const [status = "", from = "", to] = line.split("\t");
      const newest = to ?? from;
      const path = current.get(newest) ?? newest;
      if (to !== undefined && status.startsWith("R")) current.set(from, path);
      const entry = history.get(path) ?? { created: date, lastChange: "", commits: 0 };
      entry.created = date;
      if (lines.length <= BULK_COMMIT_FILES) {
        entry.commits += 1;
        if (entry.lastChange === "") entry.lastChange = date;
      }
      history.set(path, entry);
    }
  }
  return history;
}
