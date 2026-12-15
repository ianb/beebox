// Large glows, shadows and blurs drawn on a coarser grid (fx.ts `blurFx`)
// against the full-resolution path, the gate for that path: both factors run,
// and the halo stays close across subpixel motion, odd and negative origins,
// and an axis at each factor. The frozen Skia fixtures (renderer.gpu.test.ts)
// still check how effects look.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { TestContext } from "node:test";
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

const SIZE = { width: 160, height: 120 };

interface Case {
  readonly name: string;
  readonly ratio: number;
  readonly draw: (d: DrawTools, dx: number) => Drawing;
}

const disc = (d: DrawTools, at: { x: number; y: number }): Drawing => d.circle(at.x, at.y, 14, { fill: "#3a6ff0" });

const CASES: readonly Case[] = [
  { name: "glow σ 6 (half)", ratio: 1, draw: (d, dx) => d.group({ effects: { glow: { blur: 6, color: "#ffd84a", strength: 3 } } }, disc(d, { x: 80 + dx, y: 60 })) },
  { name: "glow σ 20 (quarter)", ratio: 1, draw: (d, dx) => d.group({ effects: { glow: { blur: 20, color: "#ffd84a", strength: 3 } } }, disc(d, { x: 80 + dx, y: 60 })) },
  { name: "shadow σ 10 at ratio 2 (quarter)", ratio: 2, draw: (d, dx) => d.group({ effects: { shadow: { x: 5, y: 7, blur: 10, color: "rgba(0,0,0,0.6)" } } }, d.rect(50 + dx, 35, 40, 30, { fill: "#f0f0e0" })) },
  { name: "blur σ 5 at ratio 2, odd origin", ratio: 2, draw: (d, dx) => d.group({ effects: { blur: 5 } }, d.rect(41.5 + dx, 33.5, 27, 31, { fill: "#d0402a" })) },
  { name: "glow off the top left (negative origin)", ratio: 1, draw: (d, dx) => d.group({ effects: { glow: { blur: 9, color: "#7fffd4" } } }, disc(d, { x: 3 + dx, y: 5 })) },
  { name: "x at ½, y full (scale 3 × 1)", ratio: 1, draw: (d, dx) => d.group({ scale: [3, 1], translate: [80 + dx, 60] }, d.group({ effects: { glow: { blur: 3, color: "#ff66cc", strength: 2 } } }, d.circle(0, 0, 6, { fill: "#222" }))) },
  { name: "x at ¼, y at ½ (scale 2 × 0.5)", ratio: 2, draw: (d, dx) => d.group({ scale: [2, 0.5], translate: [80 + dx, 60] }, d.group({ effects: { shadow: { x: 2, y: 4, blur: 9, color: "rgba(20,0,60,0.7)" } } }, d.rect(-12, -40, 24, 80, { fill: "#88aa22" }))) },
];

/** Subpixel steps the drawing moves by, in logical pixels. */
const STEPS = [0, 0.25, 0.5, 0.75, 1.3];

/** Over pixels where either render has some ink: the largest channel difference and the mean, in 255ths. */
function bandError(pair: { full: Pixels; down: Pixels }): { max: number; mean: number; n: number } {
  const { full, down } = pair;
  let max = 0;
  let sum = 0;
  let n = 0;
  for (let i = 0; i < full.data.length; i += 4) {
    if ((full.data[i + 3] ?? 0) === 0 && (down.data[i + 3] ?? 0) === 0) continue;
    let m = 0;
    for (let k = 0; k < 4; k++) m = Math.max(m, Math.abs((full.data[i + k] ?? 0) - (down.data[i + k] ?? 0)));
    max = Math.max(max, m);
    sum += m;
    n++;
  }
  return { max, mean: n === 0 ? 0 : sum / n, n };
}

function needGpu(t: TestContext): GpuHandle | undefined {
  if (gpu === undefined) t.skip("Dawn found no GPU adapter on this machine");
  return gpu;
}

test("reduced-resolution glow, shadow and blur stay close to full resolution", async (t) => {
  const handle = needGpu(t);
  if (handle === undefined) return;
  const down = new GpuRenderer(handle, { caches: false });
  const full = new GpuRenderer(handle, { caches: false, fullBlur: true });
  const factors = { f2: 0, f4: 0 };
  const worst: { name: string; max: number; mean: number }[] = [];
  try {
    for (const c of CASES) {
      let max = 0;
      let mean = 0;
      for (const dx of STEPS) {
        const scene = new SceneRecorder(SIZE).record((d) => c.draw(d, dx)).scene;
        const a = await full.render(scene, c.ratio);
        assert.deepEqual(full.stats.downBlurs, { f2: 0, f4: 0 }, "fullBlur draws everything at full resolution");
        const b = await down.render(scene, c.ratio);
        factors.f2 += down.stats.downBlurs.f2;
        factors.f4 += down.stats.downBlurs.f4;
        const e = bandError({ full: a, down: b });
        assert.ok(e.n > 100, `${c.name}: the halo is on the canvas`);
        max = Math.max(max, e.max);
        mean = Math.max(mean, e.mean);
      }
      worst.push({ name: c.name, max, mean });
      t.diagnostic(`${c.name.padEnd(42)} max ${max} mean ${mean.toFixed(2)} (255ths, worst of ${STEPS.length} positions)`);
    }
  } finally {
    down.destroy();
    full.destroy();
  }
  assert.ok(factors.f2 > 0, "the half-resolution path ran");
  assert.ok(factors.f4 > 0, "the quarter-resolution path ran");
  // Measured 2026-11-22 (Apple GPU, Dawn): worst max 7/255 (glow σ 20), worst mean 1.5/255. A halo that shifts,
  // spreads by a coarse texel, or shimmers between positions shows as a max of 15 or more (Skia's whole-texel boxes on
  // the coarse grid measured 19, mean 6.8).
  for (const w of worst) {
    assert.ok(w.max <= MAX_ERROR, `${w.name}: largest difference ${w.max}/255`);
    assert.ok(w.mean <= MEAN_ERROR, `${w.name}: mean difference ${w.mean.toFixed(2)}/255`);
  }
});

const MAX_ERROR = 9;
const MEAN_ERROR = 2;
