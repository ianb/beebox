// # Figure sketch check: box figures may use canvas-loop's helper modules
//
// canvas-loop's pure helpers (`/motion`, `/random`, `/geometry`, `/color`,
// `/creature`) are importable as values by a figure. The check maps each name
// as the figure bundler does, so a figure that uses them passes.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkFigureSketch } from "../../src/core/figure-sketch-check.js";

const HELPERS_SKETCH = `import type { DeepReadonly, Msg, RootDrawing, View } from "@ianbicking/canvas-loop";
import { wave } from "@ianbicking/canvas-loop/motion";
import { hash } from "@ianbicking/canvas-loop/random";
import { polar } from "@ianbicking/canvas-loop/geometry";
import { oklch } from "@ianbicking/canvas-loop/color";
import { blink } from "@ianbicking/canvas-loop/creature";
export function init(): { t: number } { return { t: 0 }; }
export function update(m: DeepReadonly<{ t: number }>, msg: Msg): { t: number } { return msg.type === "tick" ? { t: msg.t } : { t: m.t }; }
export function draw(v: View, m: DeepReadonly<{ t: number }>): RootDrawing {
  const [x, y] = polar([50, 50], 20 + wave(m.t, 2) * 5, hash(1) * 6);
  return v.circle(x, y, 5 - blink(m.t, { seed: 1 }) * 4, { fill: oklch([0.6, 0.15, 30]) });
}
`;

void test("A figure that imports every helper subpath passes the check.", async (t) => {
  const box = await mkdtemp(join(tmpdir(), "figure-check-"));
  const entry = join(box, "sketch.ts");
  await writeFile(entry, HELPERS_SKETCH);
  t.check(await checkFigureSketch(box, entry), { ok: true });
});
