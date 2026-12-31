/**
 * Core move operations: relocating a single card or an entire directory
 * and rewriting every affected cross-card reference.
 *
 * Beyond what cardworks' built-in move handles (card file + same-basename
 * siblings, including the `<basename>.attach/` directory, plus cross-card
 * refs that point at the moved card), these run a resolution-based ref
 * rewrite (rewrite-card-refs.ts) over every other card *and plain `.md`
 * dossier*. That covers what cardworks misses: refs written relative to the
 * referring file, refs into the moved attach scope, body Markdoc tag refs,
 * inline markdown links (including in non-card dossiers), and Phase-2
 * frontmatter cards cardworks can't parse.
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import type { CommandContext } from "../../../command-types.js";
import { attachDirFor } from "../../../../shared/attach-path.js";
import { isCardFile } from "../../../../lib/paths/core.js";
import { listBoxCardFiles, listBoxMarkdownFilesWithInstructions, listBoxViewFiles } from "../../../list-cards.js";
import { withMentions } from "./mentions.js";
import {
  rewriteReferrerRefs,
  rewriteMovedCardRefs,
  rewriteViewRefs,
  type Remap,
} from "../../../rewrite-card-refs/core.js";
import { inNewDestination, movePhase2CardFiles } from "../../../card-files/move-phase2.js";

export interface MoveOneResult {
  from: string;
  to: string;
  movedFiles: Array<{ from: string; to: string }>;
  updatedCards: Array<{ path: string; refsUpdated: number }>;
  filesToStage: string[];
}

interface MoveDirResult {
  from: string;
  to: string;
  filesToStage: string[];
  updatedCards: Array<{ path: string; refsUpdated: number }>;
}

interface MoveDirParams {
  ctx: CommandContext;
  sourcePath: string;
  destPath: string;
}

interface CardMove {
  sourcePath: string;
  destPath: string;
}

interface MoveOneParams extends CardMove {
  ctx: CommandContext;
  /** Write nothing but the card and its attach scope, also when another document links to it (`findOutsideReferrers`). */
  leaveOthers?: boolean;
}

/**
 * Remove empty ancestor directories up to (but not including) stopAt.
 * Walks up from dirPath, removing each directory if empty, stopping
 * when it reaches stopAt or a non-empty directory.
 */
async function removeEmptyAncestors(
  dirPath: string,
  stopAt: string
): Promise<void> {
  let current = dirPath;
  while (current !== stopAt && current.startsWith(stopAt + "/")) {
    try {
      const entries = await fs.readdir(current);
      if (entries.length > 0) break;
      await fs.rmdir(current);
    } catch (e) {
      console.warn(`Stopping ancestor cleanup at ${current}:`, e);
      break;
    }
    current = path.dirname(current);
  }
}

/**
 * Move an entire directory (e.g., a capture session) and update external references.
 */
export async function moveDir(params: MoveDirParams): Promise<MoveDirResult> {
  const { ctx, sourcePath, destPath } = params;
  const relSourcePath = path.relative(ctx.boxRoot, sourcePath);
  const relDestPath = path.relative(ctx.boxRoot, destPath);

  // Move the directory
  await inNewDestination(destPath, () => fs.rename(sourcePath, destPath));
  ctx.writeLine(`Moved directory: ${relSourcePath} → ${relDestPath}`);

  const filesToStage: string[] = [];
  const updatedCards: Array<{ path: string; refsUpdated: number }> = [];

  // Anything that resolved under the old directory now lives under the new one.
  const remap: Remap = (abs) => {
    if (abs === sourcePath) return destPath;
    if (abs.startsWith(sourcePath + path.sep)) {
      return destPath + abs.slice(sourcePath.length);
    }
    return null;
  };

  // Rewrite refs from documents *outside* the moved directory that point into
  // it (relative or absolute), and recompute the moved documents' own
  // *outgoing* relative refs to targets that stayed outside. Plain `.md`
  // dossiers are walked alongside cards for the same reason `moveOne` walks
  // them: a dossier linking into a directory that moved is exactly how those
  // links went stale.
  const referrers = [
    ...(await listBoxCardFiles(ctx.boxRoot, { includeTrash: true })),
    ...(await listBoxMarkdownFilesWithInstructions(ctx.boxRoot)),
  ];
  for (const filePath of referrers) {
    const inside = filePath === destPath || filePath.startsWith(destPath + path.sep);
    try {
      const content = await fs.readFile(filePath, "utf-8");
      const linked = inside
        ? rewriteMovedCardRefs({
            boxRoot: ctx.boxRoot,
            oldCardAbs: sourcePath + filePath.slice(destPath.length),
            newCardAbs: filePath,
            text: content,
            remap,
          })
        : rewriteReferrerRefs({
            boxRoot: ctx.boxRoot,
            cardAbsPath: filePath,
            text: content,
            remap,
          });
      const result = withMentions({ boxRoot: ctx.boxRoot, fileAbs: filePath, linked, remap, absoluteOnly: inside });
      if (result.count === 0 || result.text === content) continue;
      await fs.writeFile(filePath, result.text);
      const relPath = path.relative(ctx.boxRoot, filePath);
      updatedCards.push({ path: relPath, refsUpdated: result.count });
      filesToStage.push(relPath);
      ctx.writeLine(`  Updated ${result.count} ref${result.count > 1 ? "s" : ""} in ${relPath}`);
    } catch (e) {
      console.warn(`File unreadable during ref rewrite, skipped: ${filePath}:`, e);
    }
  }

  // Box-authored views that point into the moved directory via `cardRef="…"`.
  for (const viewPath of await listBoxViewFiles(ctx.boxRoot)) {
    try {
      const content = await fs.readFile(viewPath, "utf-8");
      const result = rewriteViewRefs({ boxRoot: ctx.boxRoot, viewAbsPath: viewPath, text: content, remap });
      if (result.count === 0 || result.text === content) continue;
      await fs.writeFile(viewPath, result.text);
      const relPath = path.relative(ctx.boxRoot, viewPath);
      updatedCards.push({ path: relPath, refsUpdated: result.count });
      filesToStage.push(relPath);
      ctx.writeLine(`  Updated ${result.count} ref${result.count > 1 ? "s" : ""} in ${relPath}`);
    } catch (e) {
      console.warn(`Skipping view that can't be read during ref rewrite: ${viewPath}:`, e);
    }
  }

  // Clean up empty parent of source directory
  await removeEmptyAncestors(path.dirname(sourcePath), ctx.boxRoot);

  // Stage old directory removal and new directory addition
  // git add with the old path marks it as deleted, new path as added
  filesToStage.push(relSourcePath);
  filesToStage.push(relDestPath);

  return {
    from: relSourcePath,
    to: relDestPath,
    filesToStage,
    updatedCards,
  };
}

/** Where a path under the moved card goes: the card itself, or anything in its attach scope. */
function remapForMove({ sourcePath, destPath }: CardMove): Remap {
  // A plain `.md` file has no attach scope, so nothing under one is remapped.
  const hasAttachScope = isCardFile(sourcePath);
  const oldAttachAbsDir = attachDirFor(sourcePath);
  const newAttachAbsDir = attachDirFor(destPath);
  return (abs) => {
    if (abs === sourcePath) return destPath;
    if (!hasAttachScope) return null;
    if (abs === oldAttachAbsDir) return newAttachAbsDir;
    if (abs.startsWith(oldAttachAbsDir + path.sep)) {
      return newAttachAbsDir + abs.slice(oldAttachAbsDir.length);
    }
    return null;
  };
}

/** Every file that can point at a card: cards, plain `.md` files, and views. */
async function listReferrers(boxRoot: string): Promise<string[]> {
  return [
    ...(await listBoxCardFiles(boxRoot, { includeTrash: true })),
    ...(await listBoxMarkdownFilesWithInstructions(boxRoot)),
    ...(await listBoxViewFiles(boxRoot)),
  ];
}

/**
 * One referrer's text with its refs to the moved card updated, or null when
 * nothing in it changes. `movedFrom` is the old path of a file that moved along
 * in the attach scope. Unreadable files are reported and count as unchanged.
 */
async function rewriteReferrer(
  referrerPath: string,
  { boxRoot, remap, movedFrom }: { boxRoot: string; remap: Remap; movedFrom: string | null },
): Promise<{ text: string; count: number } | null> {
  try {
    const original = await fs.readFile(referrerPath, "utf-8");
    // Views carry refs only in `cardRef="…"` widget attributes; cards/markdown
    // carry them in frontmatter, markdown links, and body `ref=` tags.
    const linked = movedFrom !== null
      ? rewriteMovedCardRefs({ boxRoot, oldCardAbs: movedFrom, newCardAbs: referrerPath, text: original, remap })
      : referrerPath.endsWith(".tsx")
      ? rewriteViewRefs({ boxRoot, viewAbsPath: referrerPath, text: original, remap })
      : rewriteReferrerRefs({ boxRoot, cardAbsPath: referrerPath, text: original, remap });
    const updated = withMentions({ boxRoot, fileAbs: referrerPath, linked, remap, absoluteOnly: movedFrom !== null });
    return updated.count === 0 || updated.text === original ? null : updated;
  } catch (e) {
    console.warn(`Skipping file that can't be read during ref rewrite: ${referrerPath}:`, e);
    return null;
  }
}

/**
 * The files outside the card and its attach scope that {@link moveOne} would
 * rewrite for this move, box-relative. Changes nothing, so a caller can decline
 * a move that would touch somebody's document.
 */
export async function findOutsideReferrers(boxRoot: string, move: CardMove): Promise<string[]> {
  const remap = remapForMove(move);
  const found: string[] = [];
  for (const referrerPath of await listReferrers(boxRoot)) {
    if (referrerPath === move.sourcePath || referrerPath.startsWith(attachDirFor(move.sourcePath) + path.sep)) continue;
    if ((await rewriteReferrer(referrerPath, { boxRoot, remap, movedFrom: null })) !== null) found.push(path.relative(boxRoot, referrerPath));
  }
  return found;
}

/** Whether `filePath`, under `dir`, is a symlink or is reached through one below `dir`. */
async function isThroughLink(filePath: string, dir: string): Promise<boolean> {
  try {
    return await fs.realpath(filePath) !== path.join(await fs.realpath(dir), path.relative(dir, filePath));
  } catch (e) {
    console.warn(`Skipping file that can't be resolved during ref rewrite: ${filePath}:`, e);
    return true;
  }
}

/**
 * Rewrite refs in every *other* referrer — card or plain `.md` dossier — that
 * points at the moved card or into its attach directory. Resolution-based (see
 * rewrite-card-refs.ts), so refs written relative to the referring file are
 * caught — not just box-root paths — and refs sitting in body Markdoc tags,
 * inline markdown links, and frontmatter alike. Markdown dossiers (e.g. a
 * notebook character sheet that embeds `/store/.../images/...`) are included
 * because a `bbx mv` that didn't rewrite their links is exactly how those links
 * went stale; the rewrite touches only inline links since plain `.md` has no
 * frontmatter to re-serialize.
 */
async function rewriteOtherReferrers({
  ctx,
  sourcePath,
  destPath,
  leaveOthers,
  remap,
}: MoveOneParams & { remap: Remap }): Promise<{
  extraStaged: string[];
  extraUpdated: Array<{ path: string; refsUpdated: number }>;
}> {
  const extraStaged: string[] = [];
  const extraUpdated: Array<{ path: string; refsUpdated: number }> = [];
  // The moved card's attach directory before and after; null for a plain `.md` file.
  const attachDirs = isCardFile(sourcePath) ? { from: attachDirFor(sourcePath), to: attachDirFor(destPath) } : null;
  for (const referrerPath of await listReferrers(ctx.boxRoot)) {
    // Skip the moved card (handled separately by relocateMovedCardRefs).
    if (referrerPath === destPath) continue;
    // A file that moved into the new attach scope is itself a moved file: its
    // relative refs into the scope travelled intact, but its box-absolute refs
    // to the parent card or a sibling attachment name the old paths. A view
    // there is skipped: the moved-card rewrite does not read `cardRef` attributes.
    const movedFrom = attachDirs !== null && referrerPath.startsWith(attachDirs.to + path.sep)
      ? attachDirs.from + referrerPath.slice(attachDirs.to.length) : null;
    if (movedFrom !== null && referrerPath.endsWith(".tsx")) continue;
    if (movedFrom === null && leaveOthers === true) continue;
    // A link in the attach scope names somebody else's document; writing through it would change that one.
    if (movedFrom !== null && attachDirs !== null && await isThroughLink(referrerPath, attachDirs.to)) continue;
    const updated = await rewriteReferrer(referrerPath, { boxRoot: ctx.boxRoot, remap, movedFrom });
    if (updated === null) continue;
    const relPath = path.relative(ctx.boxRoot, referrerPath);
    try {
      await fs.writeFile(referrerPath, updated.text);
    } catch (e) {
      console.warn(`Skipping file that can't be written during ref rewrite: ${referrerPath}:`, e);
      continue;
    }
    extraUpdated.push({ path: relPath, refsUpdated: updated.count });
    extraStaged.push(relPath);
    ctx.writeLine(`  Updated ${updated.count} ref${updated.count > 1 ? "s" : ""} in ${relPath}`);
  }
  return { extraStaged, extraUpdated };
}

/**
 * Recompute the moved card's own *relative* refs to cards that stayed put,
 * from its new location (absolute and `attach/` refs are unaffected).
 */
async function relocateMovedCardRefs({
  ctx,
  sourcePath,
  destPath,
  remap,
}: {
  ctx: CommandContext;
  sourcePath: string;
  destPath: string;
  remap: Remap;
}): Promise<void> {
  try {
    const movedText = await fs.readFile(destPath, "utf-8");
    const { text: relocated, count } = rewriteMovedCardRefs({
      boxRoot: ctx.boxRoot,
      oldCardAbs: sourcePath,
      newCardAbs: destPath,
      text: movedText,
      remap,
    });
    if (count > 0 && relocated !== movedText) {
      await fs.writeFile(destPath, relocated);
      ctx.writeLine(`  Rewrote ${count} relative ref${count > 1 ? "s" : ""} in the moved card`);
    }
  } catch (e) {
    console.warn(`Moved card unreadable; nothing to relocate: ${destPath}:`, e);
  }
}

function reportMove({
  ctx,
  relSourcePath,
  relDestPath,
  sourcePath,
  movedFiles,
}: {
  ctx: CommandContext;
  relSourcePath: string;
  relDestPath: string;
  sourcePath: string;
  movedFiles: Array<{ from: string; to: string }>;
}): void {
  ctx.writeLine(`Moved: ${relSourcePath} → ${relDestPath}`);

  for (const file of movedFiles) {
    if (file.from !== sourcePath) {
      const relFrom = path.relative(ctx.boxRoot, file.from);
      const relTo = path.relative(ctx.boxRoot, file.to);
      ctx.writeLine(`  Also moved: ${relFrom} → ${relTo}`);
    }
  }
}

/**
 * Move a single card or plain `.md` file, returning structured results. See
 * the module header and the helper docstrings for the ref-rewrite strategy.
 */
export async function moveOne(params: MoveOneParams): Promise<MoveOneResult> {
  const { ctx, sourcePath, destPath } = params;
  const relSourcePath = path.relative(ctx.boxRoot, sourcePath);
  const relDestPath = path.relative(ctx.boxRoot, destPath);

  // Every card is frontmatter, so moving is a rename of the file and its attach
  // directory; `rewriteOtherReferrers` handles all referrer updates.
  const movedFiles = await movePhase2CardFiles(sourcePath, destPath);

  reportMove({ ctx, relSourcePath, relDestPath, sourcePath, movedFiles });

  const remap = remapForMove({ sourcePath, destPath });
  const { extraStaged, extraUpdated } = await rewriteOtherReferrers({ ...params, remap });

  await relocateMovedCardRefs({ ctx, sourcePath, destPath, remap });

  // Clean up empty source directory
  await removeEmptyAncestors(path.dirname(sourcePath), ctx.boxRoot);

  const filesToStage: string[] = [];
  for (const file of movedFiles) {
    filesToStage.push(path.relative(ctx.boxRoot, file.from));
    filesToStage.push(path.relative(ctx.boxRoot, file.to));
  }
  filesToStage.push(...extraStaged);

  return {
    from: relSourcePath,
    to: relDestPath,
    movedFiles: movedFiles.map((f) => ({
      from: path.relative(ctx.boxRoot, f.from),
      to: path.relative(ctx.boxRoot, f.to),
    })),
    updatedCards: extraUpdated,
    filesToStage,
  };
}
