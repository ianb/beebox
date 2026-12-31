/**
 * Resolve the nearest enclosing landmark directory for a card path — the
 * directory whose chat a "start chat about this card" action should bind to.
 *
 * "Nearest" = the deepest landmark directory that is an ancestor-or-self of the
 * card's directory. With no enclosing landmark the result is `""` (the box
 * root), which the chat layer treats as the root/general chat. The walk clamps
 * at the box root — box-relative paths can't escape upward.
 *
 * Landmark *directories* are keyed on the `*.landmark.card` filename alone (a
 * glob, no parse): a hand-created landmark with a malformed body still anchors
 * its directory. Validity matters when *resolving a landmark's links*
 * (see resolve.ts); it does not gate which directory counts as a landmark.
 */

import * as path from "node:path";
import { glob } from "glob";
import { BOX_SCAN_IGNORE } from "../../lib/paths/core.js";
import { z } from "zod";
import { normalizeLandmarkDir } from "./root-dir.js";
import { detectDisplayFormPath, displayFormPathMessage } from "../../shared/display-path.js";

/**
 * Whether a card path is safe to treat as box-relative — no leading `/` and no
 * `..` segment. The "chat about this card" flow writes this value into the
 * chat `?card=` param, which `card.get` joins onto the box root; rejecting
 * traversal here keeps a crafted path from escaping the box (card.get also
 * guards independently, defense in depth).
 */
export function isBoxRelativeCardPath(cardPath: string): boolean {
  return !cardPath.startsWith("/") && !cardPath.split("/").includes("..");
}

/**
 * The single string-level shape check for a box-relative directory/card path
 * input — no leading `/`, no `..` segment. Every tRPC procedure that takes a
 * `contextDir`/`dir`/card-path string and joins it onto `boxRoot` needs this
 * (a string-level check alone is not containment — a call site whose result
 * feeds a filesystem read still MUST verify with `containWithinBox` /
 * `realpathContained` from `lib/box-containment.ts`; this only rejects the
 * textually obvious escape at the input boundary, cheaply and uniformly).
 * `.optional()` / `.nullable()` on top as each procedure's input shape needs.
 */
export const boxRelativePathSchema = z
  .string()
  .refine(isBoxRelativeCardPath, "must be box-relative and contain no '..' segments")
  // Display-form leak (plan:display-path-guard.subplan): a
  // boxholder display-form path (`Config:box.json`) is a string-shape
  // rejection like the one above, not a filesystem containment check — zod
  // input validation fails as BAD_REQUEST automatically, carrying this
  // message (tRPC never sanitizes a validation-input error the way
  // `trpc.ts`'s errorFormatter sanitizes an INTERNAL_SERVER_ERROR).
  .superRefine((value, ctx) => {
    const displayForm = detectDisplayFormPath(value);
    if (displayForm !== null) {
      ctx.addIssue({ code: "custom", message: displayFormPathMessage(value, displayForm) });
    }
  });

/** Box-relative dir of a path, normalized so a box-root file yields `""`. */
function dirOf(boxRelPath: string): string {
  const dir = path.posix.dirname(boxRelPath);
  return dir === "." || dir === "/" ? "" : dir;
}

/**
 * Pure core: given the card's path and the set of landmark directories
 * (box-relative, `""` for a root landmark), return the deepest that encloses
 * the card, or `""` when none does. Exported for direct unit testing without
 * touching the filesystem.
 */
export function nearestDirFromDirs(cardPath: string, landmarkDirs: string[]): string {
  const cardDir = dirOf(cardPath);
  let best = "";
  for (const dir of landmarkDirs) {
    const encloses = dir === "" || cardDir === dir || cardDir.startsWith(`${dir}/`);
    if (encloses && dir.length >= best.length) best = dir;
  }
  return best;
}

/**
 * Glob the box for landmark directories and resolve the nearest one enclosing
 * `cardPath`. Same ignore list as the picker's landmark glob (chat.ts).
 */
export async function nearestLandmarkDir(
  boxRoot: string,
  { cardPath }: { cardPath: string },
): Promise<string> {
  const matches = await glob("**/*.landmark.card", {
    cwd: boxRoot,
    nodir: true,
    ignore: BOX_SCAN_IGNORE,
  });
  // A landmark whose card dirname is exactly the content area (the ROOT
  // landmark's real parent since the one-root migration — see root-dir.ts)
  // is the box-root scope `""`, not a real subdirectory named `_content`.
  const dirs = matches.map((relPath) => normalizeLandmarkDir(dirOf(relPath)));
  return nearestDirFromDirs(cardPath, dirs);
}
