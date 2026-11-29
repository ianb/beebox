// Turned pictures' canonical layers (gpu/turns.ts), run by renderer.gpu.test.ts:
// one target frame agrees byte for byte after any history (identity first,
// another turn first, eviction, waking, caches off) with each frame's draws
// counted; a turning, scaling picture draws once per ladder step; a washed
// picture's layer does not depend on what can be seen; a turn through zero
// while panning; uneven and oversized placements fall back, named; the frame's
// memory budget; mask artwork and a blend through a turned layer; and a thin
// nested feature that snaps in the layer's space.
import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import type { Drawing, Picture, View } from "../../src/core/tea.js";
import type { GpuHandle } from "../../src/device/open.js";
import { CostWatch, GpuRenderer } from "../../src/gpu/renderer.js";
import type { Pixels } from "../../src/gpu/renderer.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";
import type { Scene } from "../../src/scene/nodes.js";
import { sameWarmColdOff } from "./cache-cases.js";
import { alphaAt, renderOnce, shiftedDiff } from "./render.js";

const same = (a: Pixels, b: Pixels): boolean => Buffer.from(a.data).equals(Buffer.from(b.data));

/** A postcard-like picture: paper, a washed scene in a clip, text, a brushed line. */
function card(v: View): Picture {
  return v.picture({ key: "card", width: 120, height: 90 }, () => [
    v.roundRect(0, 0, 120, 90, 8, { fill: "#efe6d2" }),
    v.clip([[8, 8], [112, 8], [112, 60], [8, 60]], v.group({ effects: { wash: { granulate: 0.4, edges: 0.4, blotch: 0.2 } } }, [
      v.rect(8, 8, 104, 30, { fill: "#d98c4a" }),
      v.circle(70, 40, 16, { fill: "#f2c14e" }),
      v.rect(8, 38, 104, 22, { fill: "#4a6a8a" }),
    ])),
    v.curve([[12, 72], [60, 66], [108, 74]], false, { stroke: "#7a2f2f", weight: 3, brush: "ink" }),
  ]);
}

/** The card at (x, y), turned by `angle` and scaled by `scale`. */
const cardAt = (...[v, at]: [View, { x: number; y: number; angle: number; scale: number }]): Drawing => v.at({ translate: [at.x, at.y], rotate: at.angle, scale: at.scale }, v.place(card(v), -60, -45));

/** One target frame after five histories: each agrees with the others byte for byte, and each frame's layer draws are what the history implies. */
export async function turnHistories(handle: GpuHandle): Promise<void> {
  const size = { width: 260, height: 200 };
  const rec = new SceneRecorder(size);
  const frame = (draw: (v: View) => Drawing): Scene => rec.record(draw).scene;
  const target = frame((v) => [v.background("#203040"), cardAt(v, { x: 130, y: 100, angle: 0.3, scale: 0.9 })]);
  const identity = frame((v) => [v.background("#203040"), v.place(card(v), 20, 20)]);
  const other = frame((v) => [v.background("#203040"), cardAt(v, { x: 120, y: 90, angle: -0.5, scale: 0.88 })]);
  // 1900 px pictures (14 MB each at ratio 1) placed in turn: once three are idle with the card, the card's layer, the
  // least recently placed, leaves the 32 MB idle budget.
  const big = (i: number): Scene => frame((v) => v.place(v.picture({ key: `big${i}`, width: 1900, height: 1900 }, () => v.rect(0, 0, 1900, 1900, { fill: `#${i}0${i}0${i}0` })), -i, 0));
  const histories: { name: string; scenes: Scene[]; caches?: boolean; wake?: boolean; drawn: number[] }[] = [
    { name: "identity first", scenes: [identity, target], drawn: [0, 1] },
    { name: "another turn first", scenes: [other, target], drawn: [1, 0] },
    { name: "evicted", scenes: [target, big(1), big(2), big(3), big(4), big(5), target], drawn: [1, 0, 0, 0, 0, 0, 1] },
    { name: "woken", scenes: [target, target], wake: true, drawn: [1, 1] },
    { name: "caches off", scenes: [target, other, target], caches: false, drawn: [1, 1, 1] },
  ];
  let reference: Pixels | undefined;
  let area = 0;
  for (const h of histories) {
    const r = new GpuRenderer(handle, { meshes: false, caches: h.caches ?? true });
    try {
      let out: Pixels | undefined;
      for (const [i, scene] of h.scenes.entries()) {
        if (h.wake === true && i > 0) r.release({ keepCpu: true });
        out = await r.render(scene, 1);
        const turns = r.stats.turns;
        assert.equal(turns.drawn, h.drawn[i], `${h.name}, frame ${i}: canonical layers drawn`);
        if (scene === target && turns.drawn === 1) {
          // A miss draws the whole layer, its pixels charged to the picture; a hit draws none.
          const tiles = r.stats.work.totals.tileArea;
          if (area === 0) area = tiles;
          assert.equal(tiles, area, `${h.name}, frame ${i}: the layer's pixels`);
        }
        if (scene === target && turns.drawn === 0) assert.equal(r.stats.work.totals.tileArea, 0, `${h.name}, frame ${i}: a kept layer draws nothing`);
      }
      assert.ok(out !== undefined);
      reference ??= out;
      assert.ok(same(out, reference), `${h.name}: the target frame differs from the first history's`);
    } finally {
      r.destroy();
    }
  }
}

/** A card turning for 60 frames while its scale grows from 0.9 to 1.3: one layer per ladder step it passes (1, 2^¼, 2^½), at ratios 1 and 2. */
export async function turningOncePerStep(handle: GpuHandle, t: TestContext): Promise<void> {
  for (const ratio of [1, 2]) {
    const rec = new SceneRecorder({ width: 300, height: 240 });
    const r = new GpuRenderer(handle, { meshes: false });
    try {
      let drawn = 0;
      let reused = 0;
      for (let f = 0; f < 60; f++) {
        await r.measure(rec.record((v) => cardAt(v, { x: 150, y: 120, angle: 0.05 + f * 0.04, scale: 0.9 + (0.4 * f) / 59 })).scene, ratio);
        drawn += r.stats.turns.drawn;
        reused += r.stats.turns.reused;
      }
      t.diagnostic(`ratio ${ratio}: ${drawn} layers drawn, ${reused} reused`);
      assert.equal(drawn, 3, `ratio ${ratio}: one layer per step`);
      assert.equal(reused, 57);
    } finally {
      r.destroy();
    }
  }
}

/** A washed picture partly off the canvas: the part that shows equals the same placement fully on a wider canvas, shifted. */
export async function washReadDomain(handle: GpuHandle): Promise<void> {
  const draw = (x: number) => (v: View): Drawing => cardAt(v, { x, y: 60, angle: 0.25, scale: 1 });
  for (const ratio of [1, 2]) {
    const cut = await renderOnce(handle, { size: { width: 120, height: 120 }, draw: draw(10), ratio });
    const whole = await renderOnce(handle, { size: { width: 320, height: 120 }, draw: draw(210), ratio });
    const d = shiftedDiff({ a: cut, b: whole }, { rect: [0, 0, 120 * ratio, 120 * ratio], dx: 200 * ratio, dy: 0 });
    assert.equal(d.differ, 0, `ratio ${ratio}: the visible part differs in ${d.differ} pixels (largest ${d.max})`);
    assert.ok(alphaAt(cut, [5 * ratio, 60 * ratio]) > 0, "the card shows at the left edge");
  }
}

/** A turn through zero at a step's scale while panning the picture across its raster grid's origin: equal bytes warm, cold and uncached; the exact frame draws one layer of its own. */
export async function turnThroughZero(handle: GpuHandle): Promise<void> {
  const rec = new SceneRecorder({ width: 200, height: 160 });
  const angles = [-0.02, -0.01, 0, 0.01, 0.02, 0.01, 0, -0.01];
  const scenes = angles.map((angle, f) => rec.record((v) => [v.background("#203040"), cardAt(v, { x: 160 - f * 30, y: 80, angle, scale: 1 })]).scene);
  const used = await sameWarmColdOff(handle, { scenes, ratio: 1, what: "a turn through zero while panning" });
  assert.ok(used.tiles > 0);
  const r = new GpuRenderer(handle, { meshes: false });
  try {
    const drawn: number[] = [];
    for (const s of scenes) {
      await r.render(s, 1);
      drawn.push(r.stats.tilesDrawn);
    }
    // The turned frames share one canonical layer; the zero-turn frames draw the exact path's layer for what is
    // visible, which depends on the grid tiles the panned placement can be seen in.
    assert.deepEqual(drawn.slice(0, 2), [1, 0], "the turned frames share one layer");
    assert.equal(drawn.reduce((a, b) => a + b, 0), 1 + (drawn[2] ?? 0) + (drawn[6] ?? 0), `layers drawn per frame: ${drawn.join(", ")}`);
  } finally {
    r.destroy();
  }
}

/** `diag(1, 0.01)` keeps its exact transform; a picture whose turned layer would pass the size limit is refused and named with its size. */
export async function unevenAndOversized(handle: GpuHandle): Promise<void> {
  const rec = new SceneRecorder({ width: 200, height: 120 });
  const r = new GpuRenderer(handle, { meshes: false });
  try {
    await r.render(rec.record((v) => v.at({ translate: [20, 50], scale: [1, 0.01] }, v.place(card(v), 0, 0))).scene, 2);
    // The card's wash reads its surroundings, so at its exact transform it is one fixed whole layer (not a turned one).
    assert.deepEqual(r.stats.turns, { drawn: 0, reused: 0, pixels: 0, refused: 0, fixed: 1, tilesRefused: 0 }, "an uneven placement keeps its exact transform");
    assert.ok(r.held.tileBytes < 1024 * 1024, `no large layer kept (${r.held.tileBytes} bytes)`);
    const huge = (v: View): Picture => v.picture({ key: "mural", width: 2400, height: 300 }, () => v.rect(0, 0, 2400, 300, { fill: "#8a4f9a" }));
    await r.render(rec.record((v) => v.at({ translate: [100, 60], rotate: 0.1 }, v.place(huge(v), -1200, -150))).scene, 2);
    assert.equal(r.stats.turns.refused, 1);
    assert.equal(r.stats.turns.drawn, 0, "no canonical layer is made for it");
    const said = new CostWatch("every frame").check(r.stats.work, { frame: 3, ratio: 2 });
    assert.equal(said.length, 1, said.join("\n"));
    assert.match(said[0] ?? "", /^frame 3: picture "mural" is turned or scaled, but its turned layer would be 4832×632 device px, over the limit of 4096 px a side/u);
  } finally {
    r.destroy();
  }
}

/** Eight turned 1400 px pictures in one frame pass a 1280×800 canvas's budget (16 backing stores, 62.5 MB): the last ones keep their exact transforms, named; warm, cold and uncached agree. */
export async function frameBudget(handle: GpuHandle): Promise<void> {
  const rec = new SceneRecorder({ width: 1280, height: 800 });
  const sheet = (v: View, i: number): Picture => v.picture({ key: `sheet${i}`, width: 1400, height: 1400 }, () => [v.rect(0, 0, 1400, 1400, { fill: "#d8c890" }), v.circle(700, 700, 600, { fill: `#${i}a4${i}6a` })]);
  const scenes = [0.1, 0.2, 0.1].map((angle) => rec.record((v) => Array.from({ length: 8 }, (_, i) => v.at({ translate: [50 * i, 150], rotate: angle + i * 0.01, scale: 0.1 }, v.place(sheet(v, i), -700, -700)))).scene);
  // At scale 0.1 each layer is small: the budget is judged at ratio 1 against a larger scale below.
  const big = [0.1, 0.2].map((angle) => rec.record((v) => Array.from({ length: 8 }, (_, i) => v.at({ translate: [50 * i, 150], rotate: angle + i * 0.01 }, v.place(sheet(v, i), -700, -700)))).scene);
  const [small, wide, wider] = [scenes[0], big[0], big[1]];
  assert.ok(small !== undefined && wide !== undefined && wider !== undefined);
  const r = new GpuRenderer(handle, { meshes: false });
  try {
    await r.render(small, 1);
    assert.equal(r.stats.turns.refused, 0, "small layers fit");
    await r.render(wide, 1);
    const { drawn, refused } = r.stats.turns;
    assert.ok(drawn >= 5 && refused >= 1 && drawn + refused === 8, `drawn ${drawn}, refused ${refused}`);
    const said = new CostWatch("every frame").check(r.stats.work, { frame: 1, ratio: 1 });
    assert.ok(said.some((s) => /turned layers would take \d+ MB, over the \d+ MB a frame may use/u.test(s)), said.join("\n"));
    // The next frame, all eight kept or not, is judged the same way: the same ones are refused.
    await r.render(wider, 1);
    assert.equal(r.stats.turns.refused, refused, "the same placements are refused whatever is kept");
    // Sheets clipped out of sight are not drawn and take none of the budget.
    await r.render(rec.record((v) => [
      v.clip([[0, 0], [10, 0], [10, 10], [0, 10]], Array.from({ length: 7 }, (_, i) => v.at({ translate: [250 + 15 * i, 250], rotate: 0.3 + i * 0.01, scale: 0.05 }, v.place(sheet(v, i), -700, -700)))),
      v.at({ translate: [200, 150], rotate: 0.3 }, v.place(sheet(v, 7), -700, -700)),
    ]).scene, 1);
    assert.deepEqual([r.stats.turns.drawn + r.stats.turns.reused, r.stats.turns.refused], [1, 0], "one layer, none refused");
  } finally {
    r.destroy();
  }
  await sameWarmColdOff(handle, { scenes: [small, wide, wider, wide], ratio: 1, what: "turned layers past the frame budget" });
}

/** Mean absolute channel difference of two renders, and the share of pixels within `tol`. */
function closeness(...[a, b, tol]: [Pixels, Pixels, number]): { mean: number; within: number } {
  let sum = 0;
  let ok = 0;
  const n = a.width * a.height;
  for (let i = 0; i < n; i++) {
    let m = 0;
    for (let k = 0; k < 4; k++) {
      const d = Math.abs((a.data[i * 4 + k] ?? 0) - (b.data[i * 4 + k] ?? 0));
      sum += d;
      m = Math.max(m, d);
    }
    if (m <= tol) ok++;
  }
  return { mean: sum / (n * 4), within: ok / n };
}

/**
 * Mask artwork with a turned picture, an erase and a second turned picture over the first: soft alpha along the
 * rotated edges, close to the same artwork drawn as groups. A multiply-blended turned picture copies its backdrop.
 */
export async function turnedMaskAndBlend(handle: GpuHandle): Promise<void> {
  const size = { width: 160, height: 120 };
  const disc = (v: View): Drawing => v.rect(0, 0, 60, 40, { fill: "#fff" });
  const art = (inner: (v: View, d: Drawing) => Drawing) => (v: View): Drawing => [
    v.background("#ffffff"),
    v.mask([
      v.at({ translate: [70, 60], rotate: 0.35 }, inner(v, disc(v))),
      v.rect(60, 50, 20, 20, { fill: "#000", erase: true }),
      v.at({ translate: [100, 70], rotate: -0.6 }, inner(v, disc(v))),
    ], v.rect(0, 0, 160, 120, { fill: "#1d3557" })),
  ];
  const placed = await renderOnce(handle, { size, draw: art((v, d) => v.place(v.picture({ key: "art", width: 60, height: 40 }, () => d), -30, -20)), ratio: 2 });
  const grouped = await renderOnce(handle, { size, draw: art((v, d) => v.at({ translate: [-30, -20] }, v.group({}, d))), ratio: 2 });
  const c = closeness(placed, grouped, 64);
  assert.ok(c.mean < 1 && c.within > 0.995, `masked through turned pictures: mean ${c.mean.toFixed(3)}, within ${(c.within * 100).toFixed(2)}%`);
  let soft = 0;
  for (let i = 0; i < placed.width * placed.height; i++) {
    const red = placed.data[i * 4] ?? 0;
    if (red > 40 && red < 220) soft++;
  }
  assert.ok(soft > 100, `soft samples along the rotated edges (${soft})`);
  // The erase cuts the first picture: its center shows the white background.
  assert.ok((placed.data[(120 * placed.width + 140) * 4] ?? 0) > 240, "the erase cut the mask");
  const blend = (inner: (v: View, d: Drawing) => Drawing) => (v: View): Drawing => [
    v.rect(0, 0, 160, 120, { fill: "#f2c14e" }),
    v.at({ translate: [80, 60], rotate: 0.4 }, inner(v, v.circle(0, 0, 30, { fill: "#4a90c2" }))),
  ];
  const r = new GpuRenderer(handle, { meshes: false });
  try {
    const rec = new SceneRecorder(size);
    const multiplied = await r.render(rec.record(blend((v, d) => v.place(v.picture({ key: "dot" }, () => d), 0, 0, { blend: "multiply" }))).scene, 2);
    assert.equal(r.stats.turns.drawn, 1);
    assert.ok(r.stats.copies >= 1, "the blend copies its backdrop");
    const ref = await renderOnce(handle, { size, draw: blend((v, d) => v.group({ blend: "multiply" }, d)), ratio: 2 });
    const b = closeness(multiplied, ref, 64);
    assert.ok(b.mean < 1 && b.within > 0.995, `multiply through a turned picture: mean ${b.mean.toFixed(3)}, within ${(b.within * 100).toFixed(2)}%`);
  } finally {
    r.destroy();
  }
}

/** A thin line in a nested picture at offset (4.49, −0.49), turned 45°: it snaps in the layer's space, within 1.5 device px of where the group draws it. */
export async function nestedThinFeature(handle: GpuHandle): Promise<void> {
  const size = { width: 120, height: 120 };
  const line = (v: View): Drawing => v.line(0, 0, 0, 30, { stroke: "#000", weight: 1 });
  const placed = (v: View): Drawing => v.at({ translate: [60, 40], rotate: Math.PI / 4 }, v.place(v.picture({ key: "outer", width: 40, height: 40 }, () => [v.rect(0, 0, 40, 40, { fill: "#fff" }), v.place(v.picture({ key: "thin", width: 2, height: 30 }, () => line(v)), 4.49, -0.49)]), 0, 0));
  const grouped = (v: View): Drawing => v.at({ translate: [60, 40], rotate: Math.PI / 4 }, [v.rect(0, 0, 40, 40, { fill: "#fff" }), v.at({ translate: [4.49, -0.49] }, line(v))]);
  const centroid = (p: Pixels): [number, number] => {
    let [sx, sy, w] = [0, 0, 0];
    for (let y = 0; y < p.height; y++) {
      for (let x = 0; x < p.width; x++) {
        const i = (y * p.width + x) * 4;
        const ink = (p.data[i + 3] ?? 0) - (p.data[i] ?? 0);
        if (ink <= 0) continue;
        sx += x * ink;
        sy += y * ink;
        w += ink;
      }
    }
    return [sx / w, sy / w];
  };
  for (const ratio of [1, 2]) {
    const a = centroid(await renderOnce(handle, { size, draw: placed, ratio }));
    const b = centroid(await renderOnce(handle, { size, draw: grouped, ratio }));
    const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    assert.ok(d <= 1.5, `ratio ${ratio}: the thin line's ink is ${d.toFixed(2)} device px from the group's`);
  }
}

/** A blurred group in a picture placed under a mild skew (within 2:1) now draws: its effect runs unskewed in the layer, then the layer is skewed. */
export async function mildSkewDraws(handle: GpuHandle): Promise<void> {
  const px = await renderOnce(handle, { size: { width: 80, height: 60 }, draw: (v) => v.at({ skew: [0.4, 0] }, v.place(v.picture({ key: "badge", width: 20, height: 20 }, () => v.group({ effects: { blur: 2 } }, v.rect(4, 4, 12, 12, { fill: "#2a9d8f" }))), 10, 10)) });
  assert.ok(alphaAt(px, [24, 20]) > 200, "the skewed, blurred badge draws");
}
