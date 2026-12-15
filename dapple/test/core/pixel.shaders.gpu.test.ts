// The /pixel shaders on Dawn: a full-size snap palette stays under the loop
// limit and lands on the nearest color, and a ramp shader maps gray to its
// steps and follows an `inputs` value from frame to frame.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { TestContext } from "node:test";
import type { Oklch } from "../../src/core/color.js";
import { toSrgb } from "../../src/core/color.js";
import { gray, MAX_PALETTE, ramp, rampShader, snapShader } from "../../src/core/pixel.js";
import type { Drawing, DrawTools } from "../../src/core/tea.js";
import type { GpuHandle } from "../../src/device/open.js";
import { GpuRenderer } from "../../src/gpu/renderer.js";
import type { Pixels } from "../../src/gpu/renderer.js";
import { sharedGpu } from "../../src/headless/scene/surface.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";

let gpu: GpuHandle | undefined;
before(async () => {
  gpu = await sharedGpu();
});

async function render(handle: GpuHandle, draw: (d: DrawTools) => Drawing): Promise<Pixels> {
  const renderer = new GpuRenderer(handle);
  try {
    return await renderer.render(new SceneRecorder({ width: 40, height: 20 }).record(draw).scene, 1);
  } finally {
    renderer.destroy();
  }
}

const rgbaAt = (px: Pixels, at: readonly [number, number]): number[] => [...px.data.subarray((at[1] * px.width + at[0]) * 4, (at[1] * px.width + at[0]) * 4 + 4)];
const bytes = (c: Oklch): number[] => toSrgb(c).map((x) => Math.round(x * 255));
const css = (rgb: readonly number[]): string => `rgb(${rgb.join(",")})`;
const near = (a: readonly number[], b: readonly number[]): boolean => a.slice(0, 3).every((x, i) => Math.abs(x - (b[i] ?? -99)) <= 1);

function needGpu(t: TestContext): GpuHandle | undefined {
  if (gpu === undefined) t.skip("Dawn found no GPU adapter on this machine");
  return gpu;
}

test("a 240-color snap shader runs to the end of its palette and picks the nearest color", async (t) => {
  const handle = needGpu(t);
  if (handle === undefined) return;
  const palette = Array.from({ length: MAX_PALETTE }, (_, i): Oklch => [0.25 + (0.6 * i) / MAX_PALETTE, 0.06 + 0.04 * (i % 3), (i * 47) % 360]);
  const last = bytes(palette[MAX_PALETTE - 1]!);
  const px = await render(handle, (d) => d.group({ effects: { shader: { code: snapShader(palette) } } }, d.rect(0, 0, 40, 20, { fill: css(last) })));
  // The last color is reached only if the loop ran all 240 iterations.
  assert.ok(near(rgbaAt(px, [20, 10]), last), `got ${rgbaAt(px, [20, 10]).join(",")}, want ${last.join(",")}`);
});

test("a ramp shader maps the drawn gray to a step, and an input moves it", async (t) => {
  const handle = needGpu(t);
  if (handle === undefined) return;
  const r = ramp({ dark: 0.3, light: 0.8, chroma: 0.06, hue: 200 });
  const code = rampShader(r, { dither: 0, light: "inputs.lift" });
  const at = async (lift: number): Promise<number[]> => rgbaAt(await render(handle, (d) => d.group({ effects: { shader: { code, inputs: { lift } } } }, d.rect(0, 0, 40, 20, { fill: gray(0.33) }))), [20, 10]);
  // gray(0.33) is 84/255 = 0.329: 0.329 × 10 − 0.5 = 2.79, step 3. With 0.2 added: 4.79, step 5.
  assert.ok(near(await at(0), bytes(r[3]!)), "step 3 without lift");
  assert.ok(near(await at(0.2), bytes(r[5]!)), "step 5 with lift 0.2");
});

test("the dither repeats every 4 pixels across a group's origin, so negative coordinates do not band", async (t) => {
  const handle = needGpu(t);
  if (handle === undefined) return;
  const r = ramp({ dark: 0.3, light: 0.8, chroma: 0.06, hue: 200, steps: 2 });
  // gray(0.5) sits on the edge between the two steps, so the dither decides every pixel.
  const px = await render(handle, (d) => d.group({ translate: [20, 10] }, d.group({ effects: { shader: { code: rampShader(r) } } }, d.rect(-20, -10, 40, 20, { fill: gray(0.5) }))));
  for (const x of [1, 2, 3, 6]) {
    assert.deepEqual(rgbaAt(px, [20 - 4 + x, 12]), rgbaAt(px, [20 + x, 12]), `local x ${x - 4} matches local x ${x}`);
  }
});
