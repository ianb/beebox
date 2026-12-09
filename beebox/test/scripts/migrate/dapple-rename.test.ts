// # `dapple-rename-2026-12`: canvas-loop became dapple in box files
//
// The drawing library was renamed. A figure card's `runtime: canvas-loop`
// becomes `runtime: dapple`; box TypeScript importing
// `@ianbicking/canvas-loop` (or a subpath) imports `@ianb/dapple` instead.
// Prose keeps the old name. Plan: `plan:dapple-split`.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { planFigureCard, planSource } from "../../../src/scripts/migrate/dapple-rename/plan.js";
import { runDappleRename } from "../../../src/scripts/migrate/dapple-rename/run.js";
import { makeTmpBox } from "../../helpers/test-helpers.js";

// ## A figure card's runtime
//
// Only the runtime changes; the comment, the other fields and the body stay.
void test("A canvas-loop figure card becomes a dapple one.", (t) => {
  t.check(
    planFigureCard("---\nruntime: canvas-loop # the drawing library\nentry: attach/sketch.ts\n---\nA canvas-loop orbit.\n"),
    { kind: "rewrite", after: "---\nruntime: dapple # the drawing library\nentry: attach/sketch.ts\n---\nA canvas-loop orbit.\n" },
  );
  t.check(planFigureCard("---\nruntime: p5js\nentry: attach/sketch.ts\n---\n"), { kind: "unchanged" });
  t.check(planFigureCard("---\nruntime: [unclosed\n---\n"), { kind: "refuse", reason: "frontmatter does not parse" });
  t.end();
});

// ## Imports in box TypeScript
//
// Root and subpath specifiers in either quote style change; a comment naming
// the old package keeps it, since it is not a specifier.
void test("Old specifiers become @ianb/dapple with the same subpath.", (t) => {
  t.check(
    planSource("import type { View } from \"@ianbicking/canvas-loop\";\nimport { sway } from '@ianbicking/canvas-loop/creature';\n// see @ianbicking/canvas-loop docs\n"),
    "import type { View } from \"@ianb/dapple\";\nimport { sway } from '@ianb/dapple/creature';\n// see @ianbicking/canvas-loop docs\n",
  );
  t.check(planSource("import { x } from \"./canvas-loop-helpers.js\";\n"), null);
  t.end();
});

// ## One box, end to end
//
// A dry run writes nothing; apply converts both files; a second apply finds
// nothing to do and verify passes.
void test("A box converts once and verifies.", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  await box.write("_content/figures/Orbit.figure.card", "---\nruntime: canvas-loop\nentry: Orbit.attach/sketch.ts\n---\nAn orbit.\n");
  await box.write("_content/figures/Orbit.attach/sketch.ts", "import type { View } from \"@ianbicking/canvas-loop\";\nexport const v: View | null = null;\n");
  const dry = await runDappleRename({ boxRoot: box.root, mode: "plan" });
  t.check(dry.lines[0], "dapple-rename: would rewrite 2 file(s) (dry run; pass --apply):");
  t.check(await box.read("_content/figures/Orbit.figure.card"), "---\nruntime: canvas-loop\nentry: Orbit.attach/sketch.ts\n---\nAn orbit.\n");
  t.check(await runDappleRename({ boxRoot: box.root, mode: "apply" }), { code: 0, lines: ["dapple-rename: rewrote 2 file(s)."] });
  t.check(await box.read("_content/figures/Orbit.figure.card"), "---\nruntime: dapple\nentry: Orbit.attach/sketch.ts\n---\nAn orbit.\n");
  t.check(await runDappleRename({ boxRoot: box.root, mode: "apply" }), { code: 0, lines: ["dapple-rename: already migrated."] });
  t.check(await runDappleRename({ boxRoot: box.root, mode: "verify" }), { code: 0, lines: ["dapple-rename: verified: no old runtime or import left."] });
});
