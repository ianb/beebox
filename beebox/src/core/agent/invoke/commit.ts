/**
 * Post-run commit enforcement for agents.
 *
 * After an agent runs, this checks whether it left uncommitted changes. If
 * so, it resumes the same session with a nudge to commit, and — if that
 * still fails — creates a fallback commit marked `Fallback: true`.
 */

import { createHash } from "node:crypto";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { changedFiles, getStatus, stageAndCommitPaths, withBoxGitLock } from "../../../lib/git/core/operations.js";
import { errnoCode } from "../../../shared/error-guards.js";
import type { Agent } from "../types.js";

/** Paths named in the nudge; the agent finds the rest with git status. */
const NUDGE_PATHS_SHOWN = 40;

function commitNudgePrompt(paths: readonly string[]): string {
  const more = paths.length > NUDGE_PATHS_SHOWN ? `\n- and ${String(paths.length - NUDGE_PATHS_SHOWN)} more` : "";
  return `IMPORTANT: Your work left uncommitted changes in these files:

${paths.slice(0, NUDGE_PATHS_SHOWN).map((p) => `- ${p}`).join("\n")}${more}

1. Review them (git status, git diff)
2. Commit them by path with a descriptive message following the format in your original instructions

Any other uncommitted file was there before you started and is not yours: leave it as it is. Commit now.`;
}

/** What was uncommitted before an agent ran. */
export interface CommitBaseline {
  /** Untracked files, with a mark of each one's size and time: they can be large media, too much to read. */
  untracked: ReadonlyMap<string, string | null>;
  /** Tracked files that differed from HEAD, with a hash of each one's content (null: deleted). */
  tracked: ReadonlyMap<string, string | null>;
}

export interface EnsureCommittedOptions {
  boxRoot: string;
  /** Agent to resume for commit retry. */
  agent: Agent;
  /** Fallback commit message if retry also fails */
  fallbackMessage: string;
  /** Trailers for fallback commit */
  fallbackTrailers: Record<string, string>;
  /** Callback for status messages */
  onOutput?: (text: string) => void;
  /** From `captureBaseline` before the agent ran: whatever it holds is not the agent's. */
  baseline: CommitBaseline;
}

async function contentHash(file: string): Promise<string | null> {
  try {
    const stat = await fs.lstat(file);
    const bytes = stat.isSymbolicLink() ? await fs.readlink(file) : await fs.readFile(file);
    return createHash("sha256").update(`${String(stat.mode)}\0`).update(bytes).digest("hex");
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return null;
    throw e;
  }
}

async function sizeAndTime(file: string): Promise<string | null> {
  try {
    const stat = await fs.lstat(file, { bigint: true });
    return `${String(stat.mode)} ${String(stat.size)} ${String(stat.mtimeNs)}`;
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return null;
    throw e;
  }
}

/** Record what is uncommitted before the agent runs, for `ensureAgentCommitted`. */
export async function captureBaseline(boxRoot: string): Promise<CommitBaseline> {
  const changed = await changedFiles(boxRoot, ["."]);
  const untrackedNow = new Set((await getStatus(boxRoot)).untracked);
  const untracked = new Map<string, string | null>();
  const tracked = new Map<string, string | null>();
  for (const file of changed) {
    if (untrackedNow.has(file)) untracked.set(file, await sizeAndTime(path.join(boxRoot, file)));
    else tracked.set(file, await contentHash(path.join(boxRoot, file)));
  }
  return { untracked, tracked };
}

/**
 * The uncommitted files that are the agent's: those not in the baseline, and
 * those that changed since. A file someone else was editing and the agent
 * edited too counts whole.
 */
export async function changedSince(boxRoot: string, baseline: CommitBaseline): Promise<string[]> {
  const left: string[] = [];
  for (const file of await changedFiles(boxRoot, ["."])) {
    const absolute = path.join(boxRoot, file);
    const tracked = baseline.tracked.get(file);
    if (tracked !== undefined && tracked === (await contentHash(absolute))) continue;
    const untracked = baseline.untracked.get(file);
    if (untracked !== undefined && untracked === (await sizeAndTime(absolute))) continue;
    left.push(file);
  }
  return left;
}

/**
 * Ensure the agent committed its work. If uncommitted changes remain,
 * resume the same session with a nudge to commit. If that also fails,
 * create a fallback commit of the agent's files marked with Fallback: true.
 */
export async function ensureAgentCommitted(options: EnsureCommittedOptions): Promise<void> {
  const { boxRoot, agent, baseline, fallbackMessage, fallbackTrailers, onOutput } = options;

  const left = await changedSince(boxRoot, baseline);
  if (left.length === 0) return;

  // Retry: resume the same session with a nudge to commit
  onOutput?.("  (Agent didn't commit — resuming session to request commit...)\n");
  await agent.invoke({
    boxRoot,
    prompt: commitNudgePrompt(left),
    maxTurns: 5,
  });

  if ((await changedSince(boxRoot, baseline)).length === 0) {
    onOutput?.("✓   Agent committed on retry\n");
    return;
  }

  // Final fallback: commit with Fallback trailer
  onOutput?.("  Agent failed to commit after retry — creating fallback commit\n");
  // Only the check and commit go inside the lock. The span above it
  // contains `agent.invoke`, and holding the box's git lock across a whole
  // agent turn would block every other writer for minutes — the one thing
  // `withBoxGitLock` tells callers never to do.
  await withBoxGitLock(boxRoot, async () => {
    await stageAndCommitPaths(boxRoot, {
      paths: await changedSince(boxRoot, baseline),
      excludeOversized: true,
      message: fallbackMessage,
      trailers: { ...fallbackTrailers, Fallback: "true" },
    });
  });
}
