// View-sized cache budgets (plan:dapple-memory, Track 8): a symbol 20
// views wide panned across and back keeps its mesh buffers and its tiles
// within six views' worth (or the floor), drops what it panned away from, and
// draws the same bytes as a fresh renderer when it comes back.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { TestContext } from "node:test";
import type { Drawing, DrawTools } from "../../src/core/tea.js";
import type { GpuHandle } from "../../src/device/open.js";
import { GpuRenderer } from "../../src/gpu/renderer.js";
import { viewBudget } from "../../src/gpu/view-budget.js";
import { sharedGpu } from "../../src/headless/scene/surface.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";

let gpu: GpuHandle | undefined;
before(async () => {
  gpu = await sharedGpu();
});

const SIZE = { width: 400, height: 300 };
const RATIO = 2;
const SCREENS = 20;

/** 20 views of circles, in order along x, so each run of nodes (a chunk) lies in one place. */
const strip = (d: DrawTools): Drawing => [
  d.rect(0, 0, SIZE.width * SCREENS, SIZE.height, { fill: "#f4efe4" }),
  Array.from({ length: SCREENS * 300 }, (_, i) => d.circle(i * (SIZE.width / 300) + 3, 20 + ((i * 53) % 260), 5 + (i % 4), { fill: ["#5a4", "#a54", "#45a"][i % 3] ?? "#000", stroke: "#222", strokeWidth: 1 })),
];

async function panAndBack(...[t, meshes]: [TestContext, boolean]): Promise<void> {
  if (gpu === undefined) {
    t.skip("Dawn found no GPU adapter on this machine");
    return;
  }
  const handle = gpu;
  const rec = new SceneRecorder(SIZE);
  const at = (x: number) => rec.record((d) => [d.background("#fff"), d.group({ translate: [-x, 0] }, d.use(d.symbol({ key: "strip", width: SIZE.width * SCREENS, height: SIZE.height }, () => strip(d)), 0, 0))]).scene;
  const budget = viewBudget({ w: SIZE.width * RATIO, h: SIZE.height * RATIO }, Infinity);
  const r = new GpuRenderer(handle, { meshes });
  try {
    const first = await r.render(at(0), RATIO);
    let most = 0;
    let made = 0;
    const xs = Array.from({ length: SCREENS }, (_, i) => i * SIZE.width);
    for (const x of [...xs, ...xs.toReversed()]) {
      await r.render(at(x + 0.5), RATIO);
      // The mesh cache trims as a frame begins: what it kept into the frame, without the frame's own uploads, is held to the budget.
      made += meshes ? r.stats.meshes.uploaded : r.stats.tilesDrawn * SIZE.height * RATIO * 2048 * 4;
      most = Math.max(most, meshes ? r.held.meshBuffers - r.stats.meshes.uploaded : r.held.tileBytes);
    }
    t.diagnostic(`${meshes ? "mesh buffers" : "tiles"}: made ${(made / 1048576).toFixed(1)} MB over the pan, held at most ${(most / 1048576).toFixed(1)} MB, budget ${(budget / 1048576).toFixed(1)} MB`);
    assert.ok(made > 2 * budget, "the pan makes more than the budget holds");
    assert.ok(most <= budget, `held at most ${String(most)} bytes, within the budget ${String(budget)}`);
    const back = await r.render(at(0), RATIO);
    assert.deepEqual(back.data, first.data, "back where it started, the same bytes as the first frame");
    const fresh = new GpuRenderer(handle, { meshes });
    try {
      assert.deepEqual((await fresh.render(at(0), RATIO)).data, first.data, "and as a fresh renderer's");
    } finally {
      fresh.destroy();
    }
  } finally {
    r.destroy();
  }
}

test("a symbol 20 views wide panned across and back keeps its mesh buffers within the view's budget", (t) => panAndBack(t, true));
test("a symbol 20 views wide panned across and back keeps its tiles within the view's budget", (t) => panAndBack(t, false));
