// # Figure sketch check: the /motion helpers are not for box figures yet
//
// canvas-loop sketches may import pure helpers from
// `@ianbicking/canvas-loop/motion`, but the figure bundler has no mapping for
// them. The check refuses the import, so a figure never passes the check and
// then fails to build.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkFigureSketch } from "../../src/core/figure-sketch-check.js";

const MOTION_SKETCH = `import type { DeepReadonly, Msg, RootDrawing, View } from "@ianbicking/canvas-loop";
import { wave } from "@ianbicking/canvas-loop/motion";
export function init(): { t: number } { return { t: 0 }; }
export function update(m: DeepReadonly<{ t: number }>, msg: Msg): { t: number } { return msg.type === "tick" ? { t: msg.t } : { t: m.t }; }
export function draw(v: View, m: DeepReadonly<{ t: number }>): RootDrawing { return v.circle(50, 50 + wave(m.t, 2) * 10, 5, { fill: "red" }); }
`;

void test("A figure that imports the motion helpers is refused by the check, naming the module.", async (t) => {
  const box = await mkdtemp(join(tmpdir(), "figure-check-"));
  const entry = join(box, "sketch.ts");
  await writeFile(entry, MOTION_SKETCH);
  const result = await checkFigureSketch(box, entry);
  t.check(result.ok ? [] : result.lines.map((l) => l.replace(/^.*?error /u, "error ")), [
    "error TS2305: Module '\"@ianbicking/canvas-loop/motion\"' has no exported member 'wave'.",
    "@ianbicking/canvas-loop/motion is not available to box figures: write the timing by hand from msg.t (seconds).",
  ]);
});
