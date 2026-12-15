// Testing mode keeps one call site per place in the sketch and its callers
// (CallSites): a call made again from the same place shares the first one's
// stack, and a helper called from two places keeps two.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import type { Drawing, DrawTools } from "../../src/core/tea.js";
import { CallSites, sketchFrames } from "../../src/scene/call-site.js";
import type { CallSite } from "../../src/scene/call-site.js";
import { UnsupportedCallError } from "../../src/scene/errors.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";
import { tmpDir } from "../helpers.js";

/** The line of this file the caller is on. */
function here(): number {
  const m = /call-site\.interned\.test\.ts:(\d+):\d+/.exec(new Error("here").stack?.split("\n")[2] ?? "");
  return Number(m?.[1]);
}
const isHelper = (f: unknown): f is (d: DrawTools, y: number) => Drawing => typeof f === "function";
const lineOf = (at: string | undefined): number => Number(/call-site\.interned\.test\.ts:(\d+):\d+$/.exec(at ?? "")?.[1]);

test("a call made again from one place shares its site; another place has its own", () => {
  const sites = new CallSites();
  const again: CallSite[] = [];
  for (let i = 0; i < 3; i++) again.push(sites.here());
  const line = here() - 1;
  const other = sites.here();
  assert.ok(again[0] === again[1] && again[1] === again[2]);
  assert.notEqual(other, again[0]);
  assert.equal(lineOf(again[0]?.line), line);
  assert.equal(lineOf(other.line), line + 2);
  // The stack is the engine's own text, with absolute paths.
  assert.ok(again[0]?.stack?.includes(import.meta.filename), again[0]?.stack);
});

test("a library helper called from two sketch lines gives two off-canvas warnings, each naming its line", async () => {
  // A package's frames are not the sketch's: the warning names the sketch line that called it.
  const dir = join(tmpDir(), "node_modules", "offset-helper");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "index.mjs"), "export const offRect = (d, y) => d.rect(500, y, 10, 10, { fill: \"#000\" });\n");
  const mod: unknown = await import(pathToFileURL(join(dir, "index.mjs")).href);
  const offRect: unknown = typeof mod === "object" && mod !== null ? Reflect.get(mod, "offRect") : undefined;
  assert.ok(isHelper(offRect));
  const rec = new SceneRecorder({ width: 80, height: 60 }, { audit: true });
  const lines: number[] = [];
  for (let t = 0; t < 3; t++) {
    rec.record((d) => {
      const a = offRect(d, 10); lines[0] = here();
      const b = offRect(d, 30); lines[1] = here();
      return [a, b];
    });
  }
  const out = rec.offCanvasWarnings();
  assert.equal(out.length, 2, out.join("\n"));
  assert.deepEqual(out.map((w) => lineOf(/\(at (.+)\)$/.exec(w)?.[1])), lines);
});

test("a refusal found after draw, through a helper called from two lines, names the line that called it", () => {
  const helper = (d: DrawTools): Drawing => d.group({ effects: { blur: 2 } }, d.rect(0, 0, 1, 1, { fill: "#000" }));
  const inHelper = here() - 1;
  let caller = 0;
  const draw = (d: DrawTools): Drawing => {
    const plain = helper(d);
    const skewed = d.group({ skew: [0.4 * (180 / Math.PI), 0] }, helper(d)); caller = here();
    return [plain, skewed];
  };
  assert.throws(() => new SceneRecorder({ width: 100, height: 80 }, { audit: true }).record(draw), (e: unknown) => {
    assert.ok(e instanceof UnsupportedCallError, String(e));
    assert.deepEqual(sketchFrames(e.stack).slice(0, 2).map(lineOf), [inHelper, caller], e.stack);
    assert.ok(e.stack?.includes(import.meta.filename), e.stack);
    return true;
  });
});
