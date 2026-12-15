// Cache equivalence (draft section 6), run by renderer.gpu.test.ts: the same recorded
// frames rendered by a renderer that keeps what it may (warm), by one that
// keeps nothing (caches off), and by a fresh renderer for each frame (cold, as
// after waking) give the same bytes. The frames move things by whole and by
// fractional device pixels, come back to earlier positions, and use every
// kept thing: coverage geometry, brush expansions, symbol tiles, clip pages.
import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import type { TextMeasurer } from "../../src/core/text/measure.js";
import type { Drawing, DrawTools } from "../../src/core/tea.js";
import type { GpuHandle } from "../../src/device/open.js";
import { GpuRenderer } from "../../src/gpu/renderer.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";
import type { Scene } from "../../src/scene/nodes.js";
import type { Vec2 } from "../../src/core/paint.js";
import { SeededRandom } from "../../src/core/prng.js";
import { TeaUtil } from "../../src/headless/tea-util.js";
import type { ParamsDecl } from "../../src/core/tea.js";

/** Render each scene warm, with caches off, and cold; assert equal bytes. Returns what the warm renderer reused. */
export async function sameWarmColdOff(handle: GpuHandle, a: { scenes: readonly Scene[]; ratio: number; what: string }): Promise<{ kept: number; tiles: number; strokes: number }> {
  const warm = new GpuRenderer(handle);
  const off = new GpuRenderer(handle, { caches: false });
  const used = { kept: 0, tiles: 0, strokes: 0 };
  try {
    for (const [i, scene] of a.scenes.entries()) {
      const w = await warm.render(scene, a.ratio);
      used.kept += warm.stats.keptHits;
      used.tiles += warm.stats.tileHits;
      used.strokes += warm.stats.cacheHits;
      const o = await off.render(scene, a.ratio);
      const fresh = new GpuRenderer(handle);
      let c;
      try {
        c = await fresh.render(scene, a.ratio);
      } finally {
        fresh.destroy();
      }
      assert.ok(Buffer.from(w.data).equals(Buffer.from(o.data)), `${a.what}, frame ${i}: warm and caches-off renders differ`);
      assert.ok(Buffer.from(w.data).equals(Buffer.from(c.data)), `${a.what}, frame ${i}: warm and cold renders differ`);
    }
  } finally {
    warm.destroy();
    off.destroy();
  }
  return used;
}

const star: Vec2[] = Array.from({ length: 10 }, (_, i): Vec2 => [40 + (i % 2 === 0 ? 30 : 12) * Math.cos(-Math.PI / 2 + (Math.PI * i) / 5), 40 + (i % 2 === 0 ? 30 : 12) * Math.sin(-Math.PI / 2 + (Math.PI * i) / 5)]);

/** A wide still drawing: shapes, a gradient, brushes, a blurred group, a nested clip, text, a nested symbol. */
function room(d: DrawTools, text: boolean): Drawing {
  const out: Drawing[] = [];
  out.push(d.rect(0, 0, 1400, 220, { fill: d.linearGradient(0, 0, 1400, 0, [[0, "#e8dcc0"], [1, "#9ab0c8"]]) }));
  for (let x = 20; x < 1400; x += 90) {
    out.push(d.roundRect(x, 40, 60, 120, 8, { fill: "#6a5040", stroke: "#2a1a10", strokeWidth: 2 }));
    out.push(d.curve([[x, 175], [x + 30, 160], [x + 60, 178]], false, { stroke: "#1d2a44", strokeWidth: 3, brush: "ink" }));
  }
  out.push(d.clip(d.curvePath(star, true), [
    d.rect(0, 0, 90, 90, { fill: "#c04a7a" }),
    d.clip([[[20, 20], [60, 20], [60, 60], [20, 60]], [[50, 50], [80, 50], [80, 80], [50, 80]]], d.circle(45, 45, 40, { fill: "#2f6b3a" })),
  ]));
  out.push(d.group({ effects: { blur: 3, shadow: { x: 4, y: 4, blur: 3, color: "rgba(0,0,0,0.5)" } } }, d.circle(700, 100, 40, { fill: "#e0b02a" })));
  out.push(d.curve([[300, 200], [700, 190], [1100, 205]], false, { stroke: "#b0563a", strokeWidth: 10, brush: "chalk" }));
  if (text) out.push(d.text("kept tiles", { x: 1000, y: 20 }, { fontSize: 18, fill: "#1a1410", align: "left", valign: "top" }));
  out.push(d.use(d.symbol({ key: "badge", width: 40, height: 40 }, () => d.circle(20, 20, 16, { fill: "#3a6a9a", stroke: "#fff", strokeWidth: 3 })), 1200, 120));
  return out;
}

/** A sketch-like sequence: a still room panned by whole and by fractional pixels and back, live shapes moving over it, a smudge in a clip. */
export function movingFrames(a: { text: TextMeasurer | undefined }): Scene[] {
  const size = { width: 400, height: 260 };
  const rec = new SceneRecorder(size, a.text === undefined ? {} : { text: a.text });
  const pans = [0, -3, -3, -3.25, -40, -0.5, -3.25, -3, -900, -900.5];
  return pans.map((pan, f) => rec.record((d) => {
    const out: Drawing[] = [];
    out.push(d.background("#20242a"));
    const pic = d.symbol({ key: "room", width: 1400, height: 220 }, () => room(d, a.text !== undefined));
    out.push(d.group({ translate: [pan, 20] }, d.use(pic, 0, 0)));
    out.push(d.group({ translate: [100 + f * 7.5, 120] }, [
      d.circle(0, 0, 18, { fill: "#d8a070", stroke: "#1e1812", strokeWidth: 2 }),
      d.curve([[-20, 30], [0, 50], [20, 30]], false, { stroke: "#1e1812", strokeWidth: 3, brush: "ink" }),
    ]));
    out.push(d.line(10, 240, 10 + f * 30, 240, { stroke: "#e8b83a", strokeWidth: 4, brush: "pencil" }));
    out.push(d.clip([[200, 150], [390, 150], [390, 250], [200, 250]], [
      d.rect(200, 150, 190, 100, { fill: "#3a7a7a" }),
      d.rect(200, 180, 190, 20, { fill: "#e8d8b0" }),
      d.curve([[210, 170], [300, 200], [380, 230]], false, { stroke: "#000", strokeWidth: 16, brush: "smudge", gesture: { pressure: "even", wobble: 0 } }),
    ]));
    return out;
  }).scene);
}

export async function cacheEquivalence(handle: GpuHandle, a: { t: TestContext; text: TextMeasurer | undefined }): Promise<void> {
  const scenes = movingFrames({ text: a.text });
  for (const ratio of [1, 2]) {
    const used = await sameWarmColdOff(handle, { scenes, ratio, what: `moving frames at ratio ${ratio}` });
    a.t.diagnostic(`ratio ${ratio}: warm renderer reused ${used.kept} geometry entries, ${used.tiles} symbol tiles, ${used.strokes} brush expansions`);
    assert.ok(used.kept > 0 && used.tiles > 0 && used.strokes > 0, "the warm renderer reused geometry, tiles and expansions");
  }
}

interface PortModule {
  readonly size: { readonly width: number; readonly height: number };
  readonly accepts: { readonly params: ParamsDecl };
  init(...a: never[]): unknown;
  update(...a: never[]): unknown;
  draw(...a: never[]): void;
}

/** A ported sketch's frames `at` (ticks run for the frames between), recorded as the browser records them, with default params except `params`. */
export function portFrames(mod: PortModule, a: { at: readonly number[]; text: TextMeasurer; params?: Readonly<Record<string, number | boolean | string>> }): Scene[] {
  const params: Record<string, number | boolean | string> = {};
  for (const [k, p] of Object.entries(mod.accepts.params)) if (p.type !== "button") params[k] = p.default;
  Object.assign(params, a.params);
  const where = { transform: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }, pixelRatio: 1, canvas: mod.size };
  const text = { width: a.text.width.bind(a.text), bounds: (...[content, box, options]: Parameters<TeaUtil<ParamsDecl>["textBounds"]>) => a.text.place(content, { box, options: options ?? {}, where }).bounds };
  const util = new TeaUtil({ random: new SeededRandom(42), getParams: () => params, today: "2026-01-01", onHandled: () => {}, log: () => {}, warn: () => {}, text });
  const rec = new SceneRecorder(mod.size, { text: a.text, seed: 42, params: { decl: mod.accepts.params, values: () => params } });
  const call = (n: "init" | "update" | "draw", args: unknown[]): unknown => Reflect.apply(mod[n], undefined, args);
  let model = call("init", [util]);
  const out: Scene[] = [];
  const last = Math.max(...a.at);
  for (let f = 0; f <= last; f++) {
    model = call("update", [model, { type: "tick", tick: f, t: f / 60 }, util]);
    const m = model;
    if (a.at.includes(f)) out.push(rec.record((d) => call("draw", [d, m, params])).scene);
  }
  return out;
}

/**
 * A visible σ 20 halo (a quarter-resolution blur, its grid anchored in the symbol's raster) in a kept symbol moved
 * by one device pixel: the tile is reused, and warm, caches-off and cold renders agree byte for byte.
 */
export async function haloMovedOnePixel(handle: GpuHandle): Promise<void> {
  const recorder = new SceneRecorder({ width: 160, height: 120 });
  const at = (x: number): Scene => recorder.record((d) => {
    const halo = d.symbol({ key: "halo", width: 60, height: 60 }, () => d.circle(30, 30, 12, { fill: "#f4a261", effects: { glow: { blur: 20, color: "#e9c46a", strength: 3 } } }));
    return [d.background("#203040"), d.use(halo, x, 30)];
  }).scene;
  const used = await sameWarmColdOff(handle, { scenes: [at(50), at(51), at(53)], ratio: 1, what: "a σ 20 halo moved by whole device pixels" });
  assert.ok(used.tiles > 0, `the moved symbol's tiles are reused (${used.tiles})`);
}

/**
 * A symbol that reads its surroundings (a wash) draws its whole extent once, keyed by its transform: moved 2 px
 * either way across its own origin, it is reused, not drawn again; warm, caches-off and cold renders agree.
 */
export async function washMovedAcrossOrigin(handle: GpuHandle): Promise<void> {
  const recorder = new SceneRecorder({ width: 400, height: 300 });
  const at = (dx: number): Scene => recorder.record((d) => {
    const pic = d.symbol({ key: "wash" }, () => d.group({ effects: { wash: { bleed: 2 } } }, [d.rect(40, 60, 320, 180, { fill: "#48c" })]));
    return [d.background("#fff"), d.group({ translate: [dx, 0] }, d.use(pic, 0, 0))];
  }).scene;
  for (const ratio of [1, 2]) {
    const used = await sameWarmColdOff(handle, { scenes: [at(0), at(2), at(-2), at(0)], ratio, what: `a washed symbol moved 2 px at ratio ${ratio}` });
    assert.equal(used.tiles, 3, `the layer drawn once is reused by the three moves (ratio ${ratio})`);
  }
}
