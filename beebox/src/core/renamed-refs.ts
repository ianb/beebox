/**
 * Fix references to files a commit moved without `bbx mv`.
 *
 * `bbx mv` rewrites every reference as it moves a file. A plain `mv` or
 * `git mv` does not, so the pre-commit hook asks git which files the commit
 * renames and rewrites the references that broke, with the same rewriters.
 * It acts only on git's record of the move. A target that is simply missing is
 * left for `bbx relink`, which searches by name and can be wrong.
 *
 * It writes only regular files that git tracks: a symlink can lead out of the box.
 *
 * Not covered: a path in plain text, which may be describing the move, and a
 * merge git completes by itself, which runs no pre-commit hook.
 */

import { existsSync, promises as fs } from "node:fs";
import * as path from "node:path";
import { writeFileAtomic } from "../lib/atomic-write.js";
import { isTrashedCard } from "../lib/paths/core.js";
import { isPartialCommit, listStagedRenames, listTrackedFiles, listUnstagedRelPaths, stageRelPaths, type StagedRename } from "../lib/staged-files.js";
import { listBoxCardFiles, listBoxMarkdownFilesWithInstructions, listBoxViewFiles } from "./list-cards.js";
import { rewriteMovedCardRefs, rewriteReferrerRefs, rewriteViewRefs, type Remap } from "./rewrite-card-refs/core.js";

/** Below this git may have paired two different cards that share a type's boilerplate. */
const SURE_SIMILARITY = 90;

function isSureMove({ from, to, similarity }: StagedRename): boolean {
  // A file moved to the trash is gone; links to it should be reported, not follow it.
  if (isTrashedCard(to)) return false;
  return similarity >= SURE_SIMILARITY || path.basename(from) === path.basename(to);
}

/**
 * Old path → new path (box-relative) for the moved files, and for each directory
 * whose moved files all went to one place.
 */
export function movedPaths(renames: readonly StagedRename[]): Map<string, string> {
  const moved = new Map<string, string>();
  const movedDirs = new Map<string, string>();
  for (const { from, to } of renames.filter(isSureMove)) {
    moved.set(from, to);
    let [oldPath, newPath] = [from, to];
    while (path.basename(oldPath) === path.basename(newPath)) {
      oldPath = path.dirname(oldPath);
      newPath = path.dirname(newPath);
      if (oldPath === "." || newPath === "." || oldPath === newPath) break;
      movedDirs.set(oldPath, newPath);
    }
  }
  const kept = renames.filter(({ to }) => !isTrashedCard(to));
  for (const [oldDir, newDir] of movedDirs) {
    const together = kept.every(({ from, to }) => !from.startsWith(`${oldDir}/`) || to.startsWith(`${newDir}/`));
    if (together) moved.set(oldDir, newDir);
  }
  return moved;
}

interface Rewrite {
  /** Box-relative path of the file holding the references. */
  file: string;
  original: string;
  text: string;
  count: number;
}

async function planRewrites(boxRoot: string, renames: readonly StagedRename[]): Promise<Rewrite[]> {
  const moved = movedPaths(renames);
  if (moved.size === 0) return [];
  const remap: Remap = (abs) => {
    const from = path.relative(boxRoot, abs);
    const to = moved.get(from);
    if (to === undefined) return null;
    // Something else may already stand at the old path; the reference still works.
    // A case-only rename is the exception: a Mac still finds the old spelling.
    if (existsSync(abs) && from.toLowerCase() !== to.toLowerCase()) return null;
    return path.join(boxRoot, to);
  };
  const oldPathOf = new Map(renames.map(({ from, to }) => [to, from]));
  const tracked = new Set(await listTrackedFiles(boxRoot));
  const documents = [...(await listBoxCardFiles(boxRoot)), ...(await listBoxMarkdownFilesWithInstructions(boxRoot))];
  const views = await listBoxViewFiles(boxRoot);
  const plans: Rewrite[] = [];
  const consider = async (abs: string, rewrite: (text: string) => { text: string; count: number }): Promise<void> => {
    const file = path.relative(boxRoot, abs);
    if (isTrashedCard(file) || !tracked.has(file) || !(await fs.lstat(abs)).isFile()) return;
    const original = await fs.readFile(abs, "utf-8");
    const { text, count } = rewrite(original);
    if (text !== original) plans.push({ file, original, text, count });
  };
  for (const abs of documents) {
    const oldPath = oldPathOf.get(path.relative(boxRoot, abs));
    await consider(abs, (text) =>
      // A file that moved wrote its relative links from its old folder.
      oldPath === undefined
        ? rewriteReferrerRefs({ boxRoot, cardAbsPath: abs, text, remap })
        : rewriteMovedCardRefs({ boxRoot, oldCardAbs: path.join(boxRoot, oldPath), newCardAbs: abs, text, remap }),
    );
  }
  for (const abs of views) await consider(abs, (text) => rewriteViewRefs({ boxRoot, viewAbsPath: abs, text, remap }));
  return plans;
}

export interface RenamedRefsReport {
  /** References rewritten, over all files. */
  refs: number;
  /** Files whose fix is part of this commit. */
  staged: string[];
  /** Files fixed on disk only: they held other unstaged work, or the commit names its paths. */
  unstaged: string[];
}

/** Rewrite references to the files the staged commit moves. Null when there was nothing to fix. */
export async function repairRenamedRefs(boxRoot: string): Promise<RenamedRefsReport | null> {
  const plans = await planRewrites(boxRoot, await listStagedRenames(boxRoot));
  if (plans.length === 0) return null;

  // Asked before writing: afterwards every rewritten file has unstaged changes.
  const dirty = new Set(await listUnstagedRelPaths(boxRoot));
  const canStage = (file: string): boolean => !isPartialCommit() && !dirty.has(file);

  const written: Rewrite[] = [];
  for (const plan of plans) {
    const abs = path.join(boxRoot, plan.file);
    // Someone saved it since it was read: theirs stands, and the link scan reports what is left.
    if ((await fs.readFile(abs, "utf-8")) !== plan.original) continue;
    await writeFileAtomic(abs, { content: plan.text, createDir: false });
    written.push(plan);
  }
  if (written.length === 0) return null;
  const staged = written.map((p) => p.file).filter(canStage);
  const unstaged = written.map((p) => p.file).filter((file) => !canStage(file));
  if (staged.length > 0) await stageRelPaths(boxRoot, staged);
  return { refs: written.reduce((sum, p) => sum + p.count, 0), staged, unstaged };
}

/** What the commit tells whoever made it. */
export function describeRenamedRefs({ refs, staged, unstaged }: RenamedRefsReport): string {
  return [
    `Updated ${String(refs)} reference(s) to files this commit moves.`,
    ...staged.map((file) => `  ${file}`),
    ...(unstaged.length === 0 ? [] : ["Fixed on disk but not in this commit; commit these too:", ...unstaged.map((file) => `  ${file}`)]),
  ].join("\n");
}
