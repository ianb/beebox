// The owner's review sheet doubles as a pixel fixture. Sample the bodies
// away from the caps, pressure ramps, lettering and orange ground patches.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { GpuHandle } from "../../src/device/open.js";
import { openTextMeasurer } from "../../src/device/open.js";
import { sharedGpu } from "../../src/headless/scene/surface.js";
import { draw, size } from "./brush-review/figure.js";
import { renderOnce, rgbaAt } from "./render.js";

let gpu: GpuHandle | undefined;
before(async () => { gpu = await sharedGpu(); });

test("marker darkens for three passes and stops", async t => {
  if (!gpu) return t.skip("Dawn found no GPU adapter");
  const px = await renderOnce(gpu, {
    size: { width: 160, height: 40 },
    draw: d => [
      d.background("#fff"),
      ...Array.from({ length: 5 }, (_, i) => d.line(5 + i * 30, 20, 155, 20, {
        stroke: "#2a3550", strokeWidth: 16, brush: "marker", gesture: { pressure: "even" },
      })),
    ],
  });
  for (const channel of [0, 1, 2]) {
    const [a = 0, b = 0, c = 0, d = 0, e = 0] = [20, 50, 80, 110, 140].map(x => rgbaAt(px, [x, 20])[channel]);
    assert.ok(a < 220 && a > b + 20 && b > c + 10, `dye channel ${channel}: ${a}, ${b}, ${c}`);
    assert.ok(Math.abs(c - d) <= 1 && Math.abs(c - e) <= 1, `saturation: ${c}, ${d}, ${e}`);
  }
});

test("graphite covers the core, chalk skips valleys, wash feathers out and acrylic closes", async t => {
  if (!gpu) return t.skip("Dawn found no GPU adapter");
  const px = await renderOnce(gpu, { size, draw, ratio: 2, text: await openTextMeasurer() });
  const red = (x: number, y: number) => rgbaAt(px, [Math.floor(2 * x), Math.floor(2 * y)])[0] ?? NaN;
  const paper = 244;
  assert.equal(red(10, 10), paper);
  for (let x = 136; x < 220; x += 0.5) {
    for (let y = 379; y < 381; y += 0.5) assert.ok(red(x, y) < paper, `bare graphite at ${x}, ${y}`);
  }
  const gaps = (left: number) => {
    let bare = 0;
    for (let x = left + 10; x < left + 70; x += 0.5) {
      for (let y = 1601; y < 1611; y += 0.5) if (red(x, y) === paper) bare++;
    }
    return bare / 2400;
  };
  const light = gaps(1032);
  const heavy = gaps(1260);
  assert.ok(light > 0.05 && light < 0.95 && heavy < light, `bare chalk: ${light} light, ${heavy} heavy`);

  const core = red(160, 830);
  assert.ok(core > 100 && core < 210, `translucent wash: ${core}`);
  for (let x = 140; x < 215; x += 0.5) {
    for (let y = 826; y < 834; y += 0.5) assert.ok(Math.abs(red(x, y) - core) <= 2, "wash has a level interior");
    for (const side of [-1, 1]) {
      let previous = core;
      let feather = 0;
      for (let dy = 0; dy <= 18; dy += 0.5) {
        const value = red(x, 830 + dy * side);
        assert.ok(value >= previous - 1, `dark rim at ${x}, ${dy * side}`);
        if (value > core + 5 && value < paper - 5) feather++;
        previous = value;
      }
      assert.ok(previous === paper && feather >= 8, "wash fades over several pixels");
    }
  }

  // Follow the full circumference, including the seam at three o'clock.
  for (let i = 0; i < 720; i++) {
    const a = i * Math.PI / 360;
    const ring = (r: number) => red(1340 + r * Math.cos(a), 1286 + r * Math.sin(a));
    assert.ok(ring(40) < 230, `acrylic gap at ${i / 2} degrees`);
    assert.equal(ring(25), paper);
  }
});
