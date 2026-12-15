// Real PNGs for the positions checked through the CPU fold in scheduling.test.ts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { DrawTools, Msg } from "../../src/core/tea.js";
import { readIndex } from "../../src/headless/animation/index.js";
import { toTeaModule } from "../../src/headless/tea-load.js";
import { teaRun } from "../../src/headless/tea-runtime/runner.js";
import { teaRunOptions, tmpDir } from "../helpers.js";

function image(dir: string, at: number): Buffer {
  const entry = readIndex(dir)?.captures.find(c => c.position <= at && c.through >= at);
  assert.ok(entry, `no capture for ${at}`);
  return readFileSync(join(dir, entry.file));
}

const box = {
  size: { width: 24, height: 24 },
  init: () => 0,
  draw: (d: DrawTools, left: number) => d.rect(0, Math.min(left, 8 - left), 16, 16, { fill: "#357", name: "dip" + left }),
};

test("pressing the moving button halfway through a dip gives the same PNGs as a timeline replay", async () => {
  const module = toTeaModule({
    ...box, accepts: { time: "request", pointer: ["down"] },
    wake: (left: number) => left ? "next" : "never",
    update: (left: number, msg: Msg) => msg.type === "tick" ? left - 1 : 8,
  });
  const sequence = tmpDir();
  const timeline = tmpDir();
  const a = await teaRun(teaRunOptions(module, { outDir: sequence, ticks: 12, every: 1, inputs: [
    { type: "mousedown", target: "dip0" }, { type: "advance", ticks: 4, label: "halfway" },
    { type: "mousedown", target: "dip4" }, { type: "rest", label: "done" },
  ] }));
  const b = await teaRun(teaRunOptions(module, { outDir: timeline, ticks: 12, every: 1, inputs: [
    { type: "mousedown", tick: 0, x: 8, y: 8 }, { type: "mousedown", tick: 4, x: 8, y: 12 },
  ] }));
  assert.deepEqual([...a.errors, ...b.errors], []);
  assert.deepEqual(a.captures.filter(c => c.labels.length).map(c => [c.tick, c.labels]), [[3, ["halfway"]], [11, ["done"]]]);
  assert.ok(!image(sequence, 3).equals(image(sequence, 11)));
  for (let i = 0; i < 12; i++) assert.ok(image(sequence, i).equals(image(timeline, i)), `tick ${i}`);
});

test("a held PNG covers the full sleep and the alarm changes the last image", async () => {
  const module = toTeaModule({
    ...box, accepts: { time: "request" },
    wake: (left: number) => left ? "never" : { at: 36000 },
    update: () => 4,
  });
  const dir = tmpDir();
  const result = await teaRun(teaRunOptions(module, { outDir: dir, ticks: 36001, every: 1 }));
  assert.deepEqual(result.errors, []);
  assert.equal(result.imageCount, 2);
  assert.ok(image(dir, 0).equals(image(dir, 35999)));
  assert.ok(!image(dir, 0).equals(image(dir, 36000)));
});
