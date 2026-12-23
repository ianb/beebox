/**
 * Fix references to files a commit moved without `bbx mv`.
 *
 * `bbx mv` rewrites every reference as it moves a file. A plain `mv` or
 * `git mv` does not, so the pre-commit hook asks git which files the commit
 * renames and rewrites the references that broke, with the same rewriters.
 * It acts only on git's record of the move. A target that is simply missing is
 * left for `bbx relink`, which searches by name and can be wrong.
 *
 * Not covered, and still reported by the commit's link scan: a moved file's own
 * document-relative links (boxes write box-root links), and a path in plain text,
 * which may be describing the move.
 */

import { existsSync, promises as fs } from "node:fs";
import * as path from "node:path";
import { isTrashedCard } from "../lib/paths/core.js";
import { isPartialCommit, listStagedRenames, listUnstagedRelPaths, listTrackedRelPaths, stageRelPaths, type StagedRename } from "../lib/staged-files.js";
import { listBoxCardFiles, listBoxMarkdownFilesWithInstructions, listBoxViewFiles } from "./list-cards.js";
import { rewriteReferrerRefs, rewriteViewRefs, type Remap } from "./rewrite-card-refs/core.js";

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
  const split = new Set<string>();
  for (const { from, to } of renames.filter(isSureMove)) {
    moved.set(from, to);
    let [oldPath, newPath] = [from, to];
    while (path.basename(oldPath) === path.basename(newPath)) {
      oldPath = path.dirname(oldPath);
      newPath = path.dirname(newPath);
      if (oldPath === "." || newPath === "." || oldPath === newPath) break;
      const known = moved.get(oldPath);
      if (known !== undefined && known !== newPath) split.add(oldPath);
      moved.set(oldPath, newPath);
    }
  }
  for (const dir of split) moved.delete(dir);
  return moved;
}

interface Rewrite {
  /** Box-relative path of the file holding the references. */
  file: string;
  text: string;
  count: number;
}

async function planRewrites(boxRoot: string, moved: ReadonlyMap<string, string>): Promise<Rewrite[]> {
  const remap: Remap = (abs) => {
    const to = moved.get(path.relative(boxRoot, abs));
    // Something else may already stand at the old path; the reference still works.
    return to === undefined || existsSync(abs) ? null : path.join(boxRoot, to);
  };
  const documents = [...(await listBoxCardFiles(boxRoot)), ...(await listBoxMarkdownFilesWithInstructions(boxRoot))];
  const views = await listBoxViewFiles(boxRoot);
  const plans: Rewrite[] = [];
  const consider = async (abs: string, rewrite: (text: string) => { text: string; count: number }): Promise<void> => {
    const file = path.relative(boxRoot, abs);
    if (isTrashedCard(file)) return;
    const original = await fs.readFile(abs, "utf-8");
    const { text, count } = rewrite(original);
    if (text !== original) plans.push({ file, text, count });
  };
  for (const abs of documents) await consider(abs, (text) => rewriteReferrerRefs({ boxRoot, cardAbsPath: abs, text, remap }));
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
  const moved = movedPaths(await listStagedRenames(boxRoot));
  if (moved.size === 0) return null;
  const plans = await planRewrites(boxRoot, moved);
  if (plans.length === 0) return null;

  // Asked before writing: afterwards every rewritten file has unstaged changes.
  const tracked = new Set(await listTrackedRelPaths(boxRoot));
  const dirty = new Set(await listUnstagedRelPaths(boxRoot));
  const canStage = (file: string): boolean => !isPartialCommit() && tracked.has(file) && !dirty.has(file);
  const staged = plans.map((p) => p.file).filter(canStage);
  const unstaged = plans.map((p) => p.file).filter((file) => !canStage(file));

  for (const { file, text } of plans) await fs.writeFile(path.join(boxRoot, file), text);
  if (staged.length > 0) await stageRelPaths(boxRoot, staged);
  return { refs: plans.reduce((sum, p) => sum + p.count, 0), staged, unstaged };
}

/** What the commit tells whoever made it. */
export function describeRenamedRefs({ refs, staged, unstaged }: RenamedRefsReport): string {
  return [
    `Updated ${String(refs)} reference(s) to files this commit moves.`,
    ...staged.map((file) => `  ${file}`),
    ...(unstaged.length === 0 ? [] : ["Fixed on disk but not in this commit; commit these too:", ...unstaged.map((file) => `  ${file}`)]),
  ].join("\n");
}
