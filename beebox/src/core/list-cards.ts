/**
 * List the `.card` files in a box.
 *
 * Replaces the cardworks `CardLoader.listCards()` — a plain glob for `*.card`
 * files, returning absolute paths, skipping the usual non-content directories.
 */

import * as path from "node:path";
import { glob } from "glob";
import { BOX_DIRS, BOX_SCAN_IGNORE } from "../lib/paths/core.js";
import { boxCodePaths, getBoxShape } from "../lib/box-shape.js";
import { isPublicationBuildOutputPath } from "../shared/attach-path.js";
import { isAgentInstructionsFile } from "./agent-instruction-files.js";

/** Glob prune for {@link isPublicationBuildOutputPath}; that predicate stays authoritative. */
const PUBLICATION_BUILD_OUTPUT_GLOB = "**/*.attach/project/dist/**";

const TRASH_GLOB = `${BOX_DIRS.trash}/**`;

/**
 * Every card in the box, absolute paths, without the trash. `includeTrash` is
 * for a caller that must know about a card after it was trashed: a move keeps
 * a trashed card's refs current so that it can be restored, and a repeated
 * share must not recreate what was thrown away.
 */
export async function listBoxCardFiles(boxRoot: string, options?: { includeTrash: boolean }): Promise<string[]> {
  return glob("**/*.card", {
    cwd: boxRoot,
    nodir: true,
    absolute: true,
    ignore: [...(options?.includeTrash === true ? BOX_SCAN_IGNORE.filter((entry) => entry !== TRASH_GLOB) : BOX_SCAN_IGNORE), PUBLICATION_BUILD_OUTPUT_GLOB],
  }).then((files) => files.filter((abs) => !isPublicationBuildOutputPath(path.relative(boxRoot, abs).split(path.sep).join("/"))));
}

// Path segments that never hold authored markdown — dependency/VCS/tooling dirs.
const MARKDOWN_SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  ".pnpm",
  ".claude",
  ".agents",
  ".beebox",
]);

/**
 * The single source of truth for "is this an authored `.md` file bbx lints/scans".
 * Shared by the box-wide walker below and by the staged/hook predicate
 * (`isLintableMarkdown` in validate-markdown.ts) so every entry point agrees.
 *
 * Excludes:
 *  - non-`.md` files;
 *  - anything under a dependency/VCS/tooling dir (`MARKDOWN_SKIP_DIRS`);
 *  - bbx's own machine-generated docs — a `_content/docs/generated/` segment pair at ANY
 *    depth (generated trees are nested per-area, e.g.
 *    `store/roadtrip/_content/docs/generated/`, not just at box root; those docs are full
 *    of illustrative example links that never resolve and must not be linted);
 *  - `CLAUDE.md` / `AGENTS.md` (instructions, not linkable content).
 *
 * Accepts a box-relative or absolute path (only the segment sequence matters).
 */
export function isBuiltinLintableMarkdown(filePath: string): boolean {
  return isAuthoredMarkdown(filePath) && !isAgentInstructionsFile(filePath);
}

/** {@link isBuiltinLintableMarkdown} without the instruction-file exclusion. */
function isAuthoredMarkdown(filePath: string): boolean {
  if (!filePath.endsWith(".md")) return false;
  const parts = filePath.split(path.sep);
  if (parts.some((seg) => MARKDOWN_SKIP_DIRS.has(seg))) return false;
  if (isPublicationBuildOutputPath(parts.join("/"))) return false;
  for (let i = 0; i + 1 < parts.length; i++) {
    if (parts[i] === "docs" && parts[i + 1] === "generated") return false;
  }
  return true;
}

// Heavy dirs pruned during the walk itself (perf — never descend them). The
// authoritative include/exclude decision is `isBuiltinLintableMarkdown`; this
// list only spares glob from walking large trees it would discard anyway.
const MARKDOWN_WALK_PRUNE = [
  "**/node_modules/**",
  "**/.git/**",
  "**/.pnpm/**",
  "**/.claude/**",
  "**/.agents/**",
  "**/.beebox/**",
  PUBLICATION_BUILD_OUTPUT_GLOB,
];

/** List the authored `.md` files in a box, without the trash, absolute paths, sorted. */
export async function listBoxMarkdownFiles(boxRoot: string): Promise<string[]> {
  const files = await glob("**/*.md", {
    cwd: boxRoot,
    nodir: true,
    absolute: true,
    ignore: [...MARKDOWN_WALK_PRUNE, TRASH_GLOB],
  });
  return files
    .filter((abs) => isBuiltinLintableMarkdown(path.relative(boxRoot, abs)))
    .toSorted();
}

/**
 * Every authored `.md` file including agent instruction files (`AGENTS.md`,
 * `CLAUDE.md`), absolute paths, sorted. `bbx mv` rewrites path mentions in
 * these, in the trash too; lint and link validation keep using {@link listBoxMarkdownFiles}.
 */
export async function listBoxMarkdownFilesWithInstructions(boxRoot: string): Promise<string[]> {
  const files = await glob("**/*.md", {
    cwd: boxRoot,
    nodir: true,
    absolute: true,
    ignore: MARKDOWN_WALK_PRUNE,
  });
  return files.filter((abs) => isAuthoredMarkdown(path.relative(boxRoot, abs))).toSorted();
}

/**
 * List the box-authored view files, absolute paths, sorted. These carry
 * `cardRef="…"` refs that `bbx validate`/`bbx mv` track (see core/view-refs.ts).
 *
 * Shape-aware: a legacy box's views live at `boxRoot/views/`; a v2 box's live
 * at `boxRoot/src/views/` (`boxCodePaths` resolves either).
 */
export async function listBoxViewFiles(boxRoot: string): Promise<string[]> {
  const shape = await getBoxShape(boxRoot);
  const viewsDir = boxCodePaths(shape).viewsDir;
  const files = await glob("*.tsx", {
    cwd: viewsDir,
    nodir: true,
    absolute: true,
    ignore: BOX_SCAN_IGNORE,
  });
  return files.toSorted();
}
