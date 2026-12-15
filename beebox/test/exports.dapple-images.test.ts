// # Box code's image declarations match dapple's
//
// tsconfig.base.json names `dapple-images.d.ts` beside it, so a box's tsc
// types `import photo from "./photo.png"` as bytes; dapple's
// `src/exports/images.d.ts` is what its own checks and the figure check use.
// The module declarations must be the same.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { PACKAGE_ROOT } from "../src/lib/package-root.js";

/** The declarations without their comments (line comments and `/** … *\/` blocks). */
const declarations = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//gu, "").split("\n").filter((l) => !l.startsWith("//")).join("\n").trim();

void test("the box image declarations equal dapple's", async (t) => {
  const box = await readFile(join(PACKAGE_ROOT, "dapple-images.d.ts"), "utf8");
  const dapple = await readFile(join(PACKAGE_ROOT, "..", "dapple", "src", "exports", "images.d.ts"), "utf8");
  t.check(declarations(box), declarations(dapple));
});
