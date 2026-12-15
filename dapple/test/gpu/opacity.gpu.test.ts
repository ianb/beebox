import assert from "node:assert/strict";
import { test } from "node:test";
import { sharedGpu } from "../../src/headless/scene/surface.js";
import { alphaAt, renderOnce } from "./render.js";

test("shape opacity fades the overlap once and multiplies paint, brush and group alpha", async t => {
  const gpu = await sharedGpu();
  if (!gpu) return t.skip("no GPU adapter");
  const px = await renderOnce(gpu, { size: { width: 100, height: 80 }, draw: d => [
    d.rect(10, 10, 40, 30, { fill: "red", stroke: "blue", strokeWidth: 10, opacity: 0.5 }),
    d.group({ opacity: 0.5 }, d.rect(60, 10, 20, 30, { fill: "rgba(0,0,255,0.5)", opacity: 0.5 })),
    d.line(5, 60, 95, 60, { stroke: "red", strokeWidth: 12, brush: { preset: "ink", opacity: 0.5 }, opacity: 0.5 }),
  ] });
  for (const [x, y, expected] of [[7, 20, 128], [12, 20, 128], [25, 20, 128], [70, 20, 32], [50, 60, 64]] as const) {
    assert.ok(Math.abs(alphaAt(px, [x, y]) - expected) <= 1, `alpha at ${x},${y}`);
  }
});
