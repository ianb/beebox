// `run --detail` (src/headless/scene/detail.ts): shapes counted by the
// sketch line that drew them, a symbol's body once per use, with
// their size on screen.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createCanvas } from "@napi-rs/canvas";
import type { Ctx2D } from "../../../src/core/ctx2d.js";
import { openTextMeasurer } from "../../../src/device/open.js";
import { detailReport } from "../../../src/headless/scene/detail.js";
import { colorsFrom } from "../../../src/scene/colors.js";
import { SceneRecorder } from "../../../src/scene/recorder/view.js";

// eslint-disable-next-line no-restricted-syntax -- structural-context boundary: SKRSContext2D is a superset of Ctx2D, as in src/device/open.ts
const colors = colorsFrom(createCanvas(1, 1).getContext("2d") as unknown as Ctx2D);

test("shapes by line, a symbol's per use, off the canvas and under a pixel", async () => {
  const rec = new SceneRecorder({ width: 100, height: 100 }, { colors, text: await openTextMeasurer(), audit: true });
  const { scene, sites } = rec.record((d) => {
    const dot = d.symbol({ key: "dot" }, () => d.circle(0, 0, 0.2, { fill: "#000" }));
    return [
      d.rect(10, 10, 20, 20, { fill: "#f00" }),
      [10, 20, 30, 500].map((x) => d.use(dot, x, 50)),
    ];
  });
  const text = detailReport(scene, { sites, ratio: 2 });
  assert.match(text, /^detail: 5 shapes drawn .* 20% off the canvas; of those on it, 75% under 1 device px, 75% under 3/);
  assert.match(text, /symbols: total shapes, uses, versions, shapes per use/u);
  const rows = text.split("\n").filter((l) => /detail\.test\.ts:\d+$/.test(l));
  assert.equal(rows.length, 2);
  assert.match(rows[0] ?? "", /^\s+4\s+80%\s+25%\s+100%\s+100%/);
  assert.match(text, /\n\s+4\s+4\s+1\s+1 {2}dot$/m);
});
