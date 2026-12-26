/**
 * Commit-time check that a staged view, or a helper under `src/views/`, renders
 * card text through `Markdown`. The edit hook makes the same check, but a view
 * written from a shell never meets the hook. Only added and changed files are
 * checked, so an older view does not block an unrelated commit.
 */

import { listStagedRelPaths, readStagedFile } from "../../../lib/staged-files.js";
import { boxCodePathsRelativeToBoxRoot, getBoxShape } from "../../../lib/box-shape.js";
import { isViewSourceFile } from "../../../lib/paths/core.js";
import { checkViewMarkdown, viewMarkdownError } from "../../../core/views/markdown-check/core.js";

/** One formatted error per staged view file that breaks the rule, read from the staged blob. */
export async function checkStagedViewMarkdown(boxRoot: string): Promise<string[]> {
  const viewsRelDir = boxCodePathsRelativeToBoxRoot(await getBoxShape(boxRoot)).viewsDir;
  const staged = (await listStagedRelPaths(boxRoot, { diffFilter: "ACMRT" }))
    .filter((relPath) => relPath.startsWith(`${viewsRelDir}/`) && isViewSourceFile(relPath));
  const errors: string[] = [];
  for (const relPath of staged) {
    const problems = await checkViewMarkdown(await readStagedFile(boxRoot, relPath));
    if (problems.length > 0) errors.push(`View ${relPath}: ${viewMarkdownError(problems.map((p) => `  line ${String(p.line)}: ${p.what}`))}`);
  }
  return errors;
}
