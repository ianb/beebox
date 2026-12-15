import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

// Count marked checks, messages and tests by file so moving a line does not
// change the list. When migration ends keep the test with an empty inventory.
const inventory = {
  "facts/draw-basics.yaml": 2,
  "facts/input-messages.yaml": 1,
  "src/browser/mount.ts": 1,
  "src/core/regions.ts": 6,
  "src/headless/cli/args.ts": 4,
  "src/headless/moments.ts": 1,
  "src/headless/perf/script.ts": 1,
  "src/headless/sketch-types.ts": 26,
  "src/headless/tea-inputs.ts": 4,
  "src/headless/input-gate.ts": 1,
  "src/headless/tea-load.ts": 10,
  "src/react/SketchFigure/figure/view.tsx": 1,
  "src/scene/errors.ts": 10,
  "src/scene/recorder/children.ts": 2,
  "src/scene/recorder/removed.ts": 8,
  "src/scene/recorder/symbol-calls.ts": 1,
  "src/scene/recorder/view.ts": 2,
  "test/exports/regions.test.ts": 2,
  "test/gpu/dev-loop/cases.ts": 1,
  "test/headless/cli/main.failure.test.ts": 1,
  "test/headless/declared-inputs.test.ts": 1,
  "test/headless/moments.test.ts": 1,
  "test/headless/perf/script.test.ts": 1,
  "test/headless/sketch-types.html-hint.test.ts": 2,
  "test/headless/sketch-types.msg-migration.test.ts": 5,
  "test/headless/sketch-types.test.ts": 4,
  "test/headless/tea-inputs.test.ts": 2,
  "test/headless/tea-load.test.ts": 1,
  "test/scene/recorder.brushes.test.ts": 1,
  "test/scene/recorder.checks.test.ts": 1,
  "test/scene/recorder.images.test.ts": 1,
  "test/scene/recorder.returned.test.ts": 2,
};

test("MIGRATION-HINT inventory of temporary diagnostics and their tests", () => {
  const root = join(import.meta.dirname, "..");
  const found: Record<string, number> = {};
  for (const file of globSync(["{src,test}/**/*.{ts,tsx}", "facts/*.yaml"], { cwd: root })) {
    const path = join(root, file);
    if (path === import.meta.filename) continue;
    const count = readFileSync(path, "utf8").match(/MIGRATION-HINT/gu)?.length ?? 0;
    if (count) found[file] = count;
  }
  assert.deepEqual(found, inventory);
});
