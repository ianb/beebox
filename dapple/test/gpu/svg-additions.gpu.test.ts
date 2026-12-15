import assert from "node:assert/strict";
import { test } from "node:test";
import { GpuRenderer, type Pixels } from "../../src/gpu/renderer.js";
import { sharedGpu } from "../../src/headless/scene/surface.js";
import type { PixelsVersion } from "../../src/scene/nodes.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";

const red = [255, 0, 0, 255];
const blue = [0, 0, 255, 255];
const white = [255, 255, 255, 255];
const ring = "M2 2H38V38H2 M10 10H30V30H10";

function pixel(p: Pixels, xy: [number, number]): number[] {
  const i = (xy[0] + xy[1] * p.width) * 4;
  return [...p.data.subarray(i, i + 4)];
}

for (const meshes of [false, true]) test(`open strokes, parity, nested clips and image fitting through ${meshes ? "meshes" : "tiles"}`, async (t) => {
  const gpu = await sharedGpu();
  if (gpu === undefined) return t.skip("Dawn found no GPU adapter");
  const renderer = new GpuRenderer(gpu, { meshes });
  const data = new Uint8Array([red, red, blue, blue, red, red, blue, blue].flat());
  const photo: PixelsVersion = { kind: "pixels", key: "wide", asset: true, width: 4, height: 2, deps: undefined, data };
  const rec = new SceneRecorder({ width: 160, height: 80 }, { images: new Map([["wide", photo]]) });
  const scene = rec.record((d) => [d.background("#fff"), d.use(d.symbol({ key: "sheet" }, () => [
    d.path(ring, { fill: "#f00", fillRule: "evenodd" }),
    d.group({ translate: [40, 0] }, d.path(ring, { fill: "#f00" })),
    d.group({ translate: [80, 0] }, d.clip("M0 0H35V40H0Z", d.clip([ring, "M4 4H16V16H4Z"], d.rect(0, 0, 40, 40, { fill: "#00f" }), { clipRule: "evenodd" }))),
    d.polyline([[124, 4], [156, 4], [156, 36]], { fill: "#f00", stroke: "#00f", strokeWidth: 6 }),
    d.image("wide", { y: 40, width: 40, height: 40 }),
    d.image("wide", { x: 40, y: 40, width: 40, height: 40, preserveAspectRatio: "xMaxYMid slice" }),
    d.image("wide", { x: 80, y: 40, width: 40, height: 40, preserveAspectRatio: "none" }),
    d.polygon([[122, 42], [158, 42], [158, 78], [122, 78], [122, 42], [158, 42], [158, 78], [122, 78]], { fill: "#f00", fillRule: "evenodd" }),
  ]), 0, 0)]).scene;
  try {
    const p = await renderer.render(scene, 1);
    assert.equal(renderer.stats.meshes.placements, meshes ? 1 : 0);
    for (const [x, y, expected] of [
      [5, 20, red], [20, 20, white], [60, 20, red],
      [86, 6, blue], [93, 13, blue], [100, 20, white], [116, 20, white],
      [142, 20, red], [140, 21, white], [156, 20, blue],
      [10, 44, white], [10, 60, red], [30, 60, blue], [35, 44, white],
      [54, 44, blue], [90, 44, red], [110, 74, blue], [140, 60, white],
    ] as const) assert.deepEqual(pixel(p, [x, y]), expected, `pixel at ${x},${y}`);
  } finally {
    renderer.destroy();
  }
});

test("group clip parity, equal-area bow tie and fractional overlap on tiles", async (t) => {
  const gpu = await sharedGpu();
  if (gpu === undefined) return t.skip("Dawn found no GPU adapter");
  const renderer = new GpuRenderer(gpu);
  const rec = new SceneRecorder({ width: 120, height: 40 });
  const scene = rec.record((d) => [
    d.background("#fff"),
    d.group({ clip: ring, clipRule: "evenodd", isolate: true }, d.rect(0, 0, 40, 40, { fill: "#f00" })),
    d.polygon([[42, 2], [78, 38], [42, 38], [78, 2]], { fillRule: "evenodd", fill: "#00f" }),
    d.path("M82 2H110V38H82 M90.5 2H118V38H90.5", { fillRule: "evenodd", fill: "#f00" }),
  ]).scene;
  try {
    const p = await renderer.render(scene, 1);
    assert.deepEqual(pixel(p, [20, 20]), white);
    assert.deepEqual(pixel(p, [6, 20]), red);
    assert.deepEqual(pixel(p, [60, 8]), blue);
    assert.deepEqual(pixel(p, [60, 32]), blue);
    assert.deepEqual(pixel(p, [100, 20]), white);
    assert.deepEqual(pixel(p, [115, 20]), red);
    assert.ok(Math.abs((pixel(p, [90, 20])[1] ?? 0) - 128) <= 1);
  } finally {
    renderer.destroy();
  }
});

test("a plain group erases earlier artwork and multiplies against it until isolation is requested", async (t) => {
  const gpu = await sharedGpu();
  if (gpu === undefined) return t.skip("Dawn found no GPU adapter");
  const renderer = new GpuRenderer(gpu);
  const rec = new SceneRecorder({ width: 100, height: 20 });
  try {
    for (const opacity of [0.999, 1]) {
      const { scene } = rec.record((d) => {
        const erase = d.rect(0, 0, 20, 20, { fill: "#000", erase: true });
        const multiply = d.rect(0, 0, 20, 20, { fill: "#f00", blend: "multiply" });
        return [
          d.rect(0, 0, 100, 20, { fill: "#00f" }),
          d.group({}, erase),
          d.group({ translate: [20, 0], isolate: true }, erase),
          d.group({ translate: [40, 0], opacity }, multiply),
          d.group({ translate: [60, 0], opacity, isolate: true }, multiply),
          d.group({ translate: [80, 0], clip: "M0 0H10V20H0Z" }, multiply),
        ];
      });
      const p = await renderer.render(scene, 1);
      assert.equal(pixel(p, [10, 10])[3], 0);
      assert.deepEqual(pixel(p, [30, 10]), blue);
      assert.deepEqual(pixel(p, [50, 10]), opacity === 1 ? [0, 0, 0, 255] : pixel(p, [70, 10]));
      assert.ok((pixel(p, [70, 10])[0] ?? 0) >= 254);
      assert.deepEqual(pixel(p, [85, 10]), red);
      assert.deepEqual(pixel(p, [95, 10]), blue);
    }
  } finally {
    renderer.destroy();
  }
});
