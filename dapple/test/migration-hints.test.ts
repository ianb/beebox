import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

// Count marked checks, messages and tests by file so moving a line does not
// change the list. When migration ends keep the test with an empty inventory.
const inventory = {};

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
