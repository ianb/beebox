import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { registerSketchImports } from "../../src/headless/sketch-imports.js";
import { checkSketchTypes } from "../../src/headless/sketch-types.js";
import { bundleEntry } from "../../src/browser/bundle.js";

// A sketch helper outside this package, with no node_modules above it, that
// imports the pure helpers as values, as dapple-pieces sketches do.
function outsideSketch(): string {
  const dir = mkdtempSync(join(tmpdir(), "sketch-imports-"));
  const file = join(dir, "far-tea.ts");
  writeFileSync(
    file,
    [
      'import type { DeepReadonly, Msg, RootDrawing, Vec2, DrawTools } from "@ianb/dapple";',
      'import { lerp, series } from "@ianb/dapple/motion";',
      'import { hash } from "@ianb/dapple/random";',
      'import { dist } from "@ianb/dapple/geometry";',
      'import { oklch } from "@ianb/dapple/color";',
      'import { blink } from "@ianb/dapple/creature";',
      "export const USED = [hash(1), dist([0, 0], [3, 4]), oklch([0.5, 0.1, 30]), blink(0, { seed: 1 })];",
      'export const DAY = series(0, [["a", 2], ["b", 3]]);',
      "export const MID: Vec2 = [lerp(0, 10, 0.5), DAY.b.end];",
      'export const accepts = { time: "always" } as const;',
      "export function init(): { t: number } { return { t: 0 }; }",
      'export function update(m: DeepReadonly<{ t: number }>, msg: Msg<typeof accepts>): { t: number } { return msg.type === "tick" ? { t: msg.t } : { t: m.t }; }',
      'export function draw(d: DrawTools, m: DeepReadonly<{ t: number }>): RootDrawing { return d.circle(MID[0], MID[1] + m.t, 3, { fill: "red" }); }',
    ].join("\n"),
  );
  return file;
}

test("a sketch outside the package type-checks, loads, and bundles with value imports from /motion", async () => {
  const file = outsideSketch();
  assert.deepEqual(await checkSketchTypes([file]), [], "type check resolves both names");
  registerSketchImports();
  const loaded: Record<string, unknown> = await import(pathToFileURL(file).href);
  assert.deepEqual(loaded.MID, [5, 5], "the CLI's loader resolves the value import");
  const used = loaded.USED;
  assert.ok(Array.isArray(used));
  assert.deepEqual(used.slice(1, 3), [5, "oklch(0.500 0.100 30.0)"], "and every helper subpath");
  const js = await bundleEntry(file);
  assert.ok(js.length > 0, "the page bundler resolves it too");
});
