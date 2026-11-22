// # Box code's image declarations match canvas-loop's
//
// tsconfig.base.json names `canvas-loop-images.d.ts` beside it, so a box's tsc
// types `import photo from "./photo.png"` as bytes; canvas-loop's
// `src/exports/images.d.ts` is what its own checks and the figure check use.
// The module declarations must be the same.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { PACKAGE_ROOT } from "../src/lib/package-root.js";

/** The declarations without their comments. */
const declarations = (text: string): string => text.split("\n").filter((l) => !l.startsWith("//")).join("\n").trim();

void test("the box image declarations equal canvas-loop's", async (t) => {
  const box = await readFile(join(PACKAGE_ROOT, "canvas-loop-images.d.ts"), "utf8");
  const canvasLoop = await readFile(join(PACKAGE_ROOT, "..", "canvas-loop", "src", "exports", "images.d.ts"), "utf8");
  t.check(declarations(box), declarations(canvasLoop));
});
