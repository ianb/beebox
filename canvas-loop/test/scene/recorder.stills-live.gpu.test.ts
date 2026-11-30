// A still drawn live (plan:canvas-loop-tiles, Track 1), on the GPU: a mark
// that crosses the still's rectangle is cut at its edge, and a `screen` blend,
// an erase and a smudge in the frame's foreground group read only the group's
// layer: the frame equals the group drawn over transparent, composited over
// the background and the still.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { Drawing, StillsDecl, View } from "../../src/core/tea.js";
import type { GpuHandle } from "../../src/device/open.js";
import { GpuRenderer } from "../../src/gpu/renderer.js";
import type { Pixels } from "../../src/gpu/renderer.js";
import { sharedGpu } from "../../src/headless/scene/surface.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";

let gpu: GpuHandle | undefined;
before(async () => {
  gpu = await sharedGpu();
});

const SIZE = { width: 120, height: 80 };
const STILLS: StillsDecl = {
  ground: {
    width: 80,
    height: 50,
    draw: (v) => [
      v.rect(0, 0, 80, 50, { fill: "#d8e4c8" }),
      v.line(0, 50, 80, 0, { stroke: "#2a5", weight: 4 }),
      // Crosses the right edge: cut there.
      v.circle(80, 25, 12, { fill: "#c33" }),
    ],
  },
};

async function render(draw: (v: View) => Drawing): Promise<Pixels> {
  if (gpu === undefined) throw new Error("no GPU");
  const renderer = new GpuRenderer(gpu);
  try {
    return await renderer.render(new SceneRecorder(SIZE, { stills: STILLS, colors: gpu.colors }).record(draw).scene, 1);
  } finally {
    renderer.destroy();
  }
}

const at = (px: Pixels, [x, y]: readonly [number, number]): number[] => [...px.data.subarray((y * px.width + x) * 4, (y * px.width + x) * 4 + 4)];
const under = (v: View): Drawing => v.at({ translate: [10, 10] }, v.place(v.still("ground"), 0, 0, { under: true }));

test("a mark that crosses the still's rectangle is cut at its edge", async (t) => {
  if (gpu === undefined) return t.skip("Dawn found no GPU adapter on this machine");
  const px = await render((v) => [v.background("#000000"), under(v)]);
  assert.deepEqual(at(px, [85, 35]), [204, 51, 51, 255], "inside the still, the circle");
  assert.deepEqual(at(px, [95, 35]), [0, 0, 0, 255], "past the still's right edge, the background");
});

test("a screen blend, an erase and a smudge in the group read only the group's layer", async (t) => {
  if (gpu === undefined) return t.skip("Dawn found no GPU adapter on this machine");
  const foreground = (v: View): Drawing => [
    v.rect(20, 20, 50, 30, { fill: "#3060a0" }),
    v.circle(40, 35, 14, { fill: "#a04020", blend: "screen" }),
    v.rect(55, 25, 10, 20, { fill: "#000", erase: true }),
    v.curve([[25, 50], [50, 45], [75, 50]], false, { stroke: "#000", weight: 10, brush: "smudge" }),
    v.circle(80, 45, 8, { fill: "#4060ff", blend: "screen" }),
  ];
  const frame = await render((v) => [v.background("#102030"), under(v), v.group({}, foreground(v))]);
  const back = await render((v) => [v.background("#102030"), under(v)]);
  const fore = await render((v) => v.group({}, foreground(v)));
  let worst = 0;
  for (let i = 0; i < frame.data.length; i += 4) {
    const alpha = (fore.data[i + 3] ?? 0) / 255;
    for (let k = 0; k < 4; k++) {
      const composited = (fore.data[i + k] ?? 0) + (back.data[i + k] ?? 0) * (1 - alpha);
      worst = Math.max(worst, Math.abs((frame.data[i + k] ?? 0) - composited));
    }
  }
  assert.ok(worst <= 2, `the frame differs from the group composited over the still by up to ${worst}/255`);
  // The erase cut the group's own blue, and the still shows through it.
  assert.deepEqual(at(frame, [60, 30]), at(back, [60, 30]));
});
