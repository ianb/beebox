/**
 * What a box's git history says about a moment: the revision it was at, and
 * the commits a turn made.
 *
 * The revision comes from the box's reflog, which dates every move of HEAD. A
 * commit's own date is not used while the reflog covers the moment, because a
 * pulled commit is older than its arrival. Changes that were in the working
 * tree and not committed at that moment cannot be known.
 */

import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/** HEAD arrived at `revision` at `at` (milliseconds). */
export interface HeadMove {
  revision: string;
  at: number;
}

export type StartingRevision =
  | { found: true; revision: string; source: "head-move" | "commit-time" }
  | { found: false; reason: "no-revision-before-the-turn" | "revision-not-in-the-bundle" };

export interface RevisionEvidence {
  /** Moves of HEAD from the reflog and the chat's turn marker. */
  moves: readonly HeadMove[];
  /** Commits on the main line, by commit time. Used only for a moment before the first move. */
  commits: readonly HeadMove[];
  /** Whether the bundle holds a revision. */
  holds: (revision: string) => boolean;
}

function latestAt(moves: readonly HeadMove[], moment: number): HeadMove | null {
  let latest: HeadMove | null = null;
  for (const move of moves) {
    if (move.at <= moment && (latest === null || move.at >= latest.at)) latest = move;
  }
  return latest;
}

export function revisionAt(moment: number, { moves, commits, holds }: RevisionEvidence): StartingRevision {
  const move = latestAt(moves, moment);
  const chosen = move ?? latestAt(commits, moment);
  if (chosen === null) return { found: false, reason: "no-revision-before-the-turn" };
  if (!holds(chosen.revision)) return { found: false, reason: "revision-not-in-the-bundle" };
  return { found: true, revision: chosen.revision, source: move === null ? "commit-time" : "head-move" };
}

/** Reflog lines as the exporter sends them: `<old> <new> <name> <email> <seconds> <zone>`. */
export function parseReflog(text: string): HeadMove[] {
  return text.split("\n").flatMap((line) => {
    const [, revision, seconds] = /^[\da-f]{40} ([\da-f]{40}) .*> (\d+) [+-]\d{4}$/.exec(line) ?? [];
    return revision === undefined ? [] : [{ revision, at: Number(seconds) * 1000 }];
  });
}

async function git(repo: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, { cwd: repo, maxBuffer: 256 * 1024 * 1024 });
  return stdout;
}

/** The main line's commits, from `since` on. */
export async function mainLineCommits(repo: string, { since }: { since: string }): Promise<HeadMove[]> {
  const log = await git(repo, ["log", "--first-parent", `--since=${since}`, "--format=%H %ct", "main"]);
  return log.split("\n").filter((line) => line !== "").map((line) => {
    const [revision = "", seconds] = line.split(" ");
    return { revision, at: Number(seconds) * 1000 };
  });
}

export async function reachableRevisions(repo: string): Promise<Set<string>> {
  return new Set((await git(repo, ["rev-list", "main"])).split("\n"));
}

/** Files kept outside git at `revision`: their tracked content is a pointer. */
export async function annexedFiles(repo: string, { revision }: { revision: string }): Promise<string[]> {
  try {
    const found = await git(repo, ["grep", "-l", "-z", "^/annex/objects/", revision]);
    return found.split("\0").filter((name) => name !== "").map((name) => name.slice(revision.length + 1));
  } catch (error) {
    // `git grep` ends with 1 when nothing matches.
    if (error instanceof Error && "code" in error && error.code === 1) return [];
    throw error;
  }
}

export interface MadeCommit {
  revision: string;
  subject: string;
  files: string[];
}

/** Paths the engine writes for itself during any turn. */
const ENGINE_OWNED = ["_bookkeeping/usage/"];

/**
 * The commits a turn made, among those in `from..to`. Other jobs commit at the
 * same time, so a commit counts only when its subject stands in a command the turn ran.
 */
export async function commitsMadeBy(commands: readonly string[], { repo, from, to }: { repo: string; from: string; to: string }): Promise<MadeCommit[]> {
  if (from === to) return [];
  const log = await git(repo, ["log", "--reverse", "--name-only", "--no-renames", "-z", "--format=%x01%H%x02%s%x02", `${from}..${to}`]);
  return log.split("\u0001").filter((part) => part !== "").flatMap((part) => {
    const [revision = "", subject = "", names = ""] = part.split("\u0002");
    if (subject === "" || !commands.some((command) => command.includes(subject))) return [];
    const files = names.split("\0").map((name) => name.trim()).filter((name) => name !== "" && !ENGINE_OWNED.some((prefix) => name.startsWith(prefix)));
    return [{ revision, subject, files }];
  });
}
