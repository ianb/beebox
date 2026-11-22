/**
 * Commit-time check that a staged trick declares its help text
 * (`export const usage`). Only added and changed tricks are checked, so a
 * trick written before the rule does not block an unrelated commit.
 */

import { listStagedRelPaths, readStagedFile } from "../../../lib/staged-files.js";
import { boxCodePathsRelativeToBoxRoot, getBoxShape } from "../../../lib/box-shape.js";
import { isTrickEntryPoint, trickUsageProblem } from "../../lib/trick-info.js";

/**
 * One formatted error per staged trick entry point that declares no usage.
 * Reads the staged blob, which is what the commit records; the working copy
 * can differ.
 */
export async function checkStagedTrickHelp(boxRoot: string): Promise<string[]> {
  const tricksRelDir = boxCodePathsRelativeToBoxRoot(await getBoxShape(boxRoot)).tricksDir;
  // T: a type change, such as a symlink replaced by a file.
  const staged = (await listStagedRelPaths(boxRoot, { diffFilter: "ACMRT" })).filter((relPath) => isTrickEntryPoint(relPath, tricksRelDir));
  const errors: string[] = [];
  for (const relPath of staged) {
    const problem = trickUsageProblem(await readStagedFile(boxRoot, relPath), relPath);
    if (problem !== null) errors.push(`Trick: ${problem}`);
  }
  return errors;
}
