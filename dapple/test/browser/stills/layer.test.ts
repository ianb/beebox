// The under layer (plan:dapple-tiles, Track 4): where a still's image
// goes (`underTransform`) and that its rounding equals the renderer's; the
// foreground the canvas presents in the still's place; one transform per
// submitted frame, carrying the size that frame was drawn at, across queued
// cameras, a resize and a wake, and none for a frame that throws before
// submit; and, on the fake DOM, the layer's structure (a still's level
// containers and tiles, plan:dapple-tiles-phase2.subplan), hidden on a lost
// device and a failed frame, removed on teardown. The fake DOM does not
// composite: registration between tiles and canvas is checked in a live
// browser. tiles.test.ts covers levels, tile sets and loads.
import assert from "node:assert/strict";
import { test } from "node:test";
import { attachSketch } from "@ianb/dapple/browser";
import type { AttachedSketch } from "@ianb/dapple/browser";
import type { GpuLease } from "../../../src/browser/scene/shared-gpu.js";
import { SceneSurface } from "../../../src/browser/scene/surface.js";
import type { SurfaceRenderer } from "../../../src/browser/scene/surface.js";
import { asPlaygroundModule } from "../../../src/browser/sketch-types.js";
import type { StillsDecl, View } from "../../../src/core/tea.js";
import { openTextMeasurer } from "../../../src/device/open.js";
import { emptyWork } from "../../../src/gpu/renderer.js";
import type { SubmittedFrame } from "../../../src/gpu/renderer.js";
import { mul, snapPlacement } from "../../../src/scene/mat.js";
import type { Mat, Scene } from "../../../src/scene/nodes.js";
import { SceneRecorder } from "../../../src/scene/recorder/view.js";
import { UnderLayer } from "../../../src/browser/stills/layer.js";
import { foregroundOf, underTransform } from "../../../src/scene/stills/under-frame.js";
import type { SubmittedUnder } from "../../../src/scene/stills/under-frame.js";
import { FakeElement, asHTMLCanvas, fakeLease, loadWith, runFrames, settle } from "../../fake-dom.js";
import type { FakeLease } from "../../fake-dom.js";

const STILLS: StillsDecl = { ground: { width: 200, height: 100, scale: 2, draw: (v) => v.rect(0, 0, 200, 100, { fill: "#ccddee" }) } };
const SIZE = { width: 120, height: 80 };
const text = await openTextMeasurer();

interface Camera {
  readonly x: number;
  readonly y: number;
  readonly s: number;
  readonly bg?: string;
}

/** The under shape: background, the still under a camera, one group with a mark; at scale 0, the mark alone. */
const framed = (v: View, cam: Camera): unknown => cam.s === 0 ? [v.rect(10, 10, 5, 5, { fill: "#ff0000" })] : [
  v.background(cam.bg ?? "#dfe8d8"),
  v.at({ translate: [cam.x, cam.y], scale: cam.s }, v.place(v.still("ground"), 3, 2, { under: true })),
  v.group({}, [v.rect(10, 10, 5, 5, { fill: "#ff0000" })]),
];

const close = (actual: readonly number[], expected: readonly number[]): void => {
  assert.equal(actual.length, expected.length);
  for (const [i, x] of actual.entries()) assert.ok(Math.abs(x - (expected[i] ?? Number.NaN)) < 1e-9, `${String(actual)} ≈ ${String(expected)}`);
};

test("underTransform: fit-all, a fractional pinch, and a backing store that differs from the box shown", () => {
  // A 200×100 still at half size on a 120×80 canvas, drawn at 2 device px per logical px, shown at its logical size.
  const fit = underTransform({ matrix: [0.5, 0, 0, 0.5, 10, 5], backing: { width: 240, height: 160, ratio: 2 }, box: { width: 120, height: 80 }, still: { scale: 2 } });
  close(fit.translate, [10, 5]);
  close(fit.scale, [0.25, 0.25]);
  // A pinch: scale 1.37 at ratio 1.5; device translation 4.95 → 5 and −11.565 → −12, then shown 300/180 larger.
  const pinch = underTransform({ matrix: [1.37, 0, 0, 1.37, 3.3, -7.71], backing: { width: 180, height: 120, ratio: 1.5 }, box: { width: 300, height: 200 }, still: { scale: 2 } });
  close(pinch.translate, [5 * (300 / 180), -12 * (200 / 120)]);
  close(pinch.scale, [((1.5 * 1.37) / 2) * (300 / 180), ((1.5 * 1.37) / 2) * (200 / 120)]);
  // A backing store rounded off the canvas's shape: each axis maps by its own CSS pixels per device pixel.
  const odd = underTransform({ matrix: [1, 0, 0, 1, 0.3, 0.7], backing: { width: 566, height: 189, ratio: 1.7 }, box: { width: 333, height: 111 }, still: { scale: 4 } });
  close(odd.translate, [1 * (333 / 566), 1 * (111 / 189)]);
  close(odd.scale, [(1.7 / 4) * (333 / 566), (1.7 / 4) * (111 / 189)]);
});

test("underTransform's device translation equals the renderer's snapped placement for the recorded under matrix", () => {
  const recorder = new SceneRecorder(SIZE, { stills: STILLS, stillImages: new Set(["ground"]), seed: 1 });
  let checked = 0;
  for (const ratio of [1, 1.25, 1.5, 2, 2.6]) {
    for (let i = 0; i < 40; i++) {
      const cam = { x: -37.13 + i * 3.371, y: 11.7 - i * 1.913, s: 0.31 + i * 0.0517 };
      const under = recorder.record((v) => framed(v, cam)).under;
      assert.ok(under !== undefined);
      // As lowering composes it: the canvas's device scale, each v.at scope, then the placement, snapped.
      const scopes: Mat = mul([1, 0, 0, 1, cam.x, cam.y], [cam.s, 0, 0, cam.s, 0, 0]);
      const lowered = snapPlacement(mul([ratio, 0, 0, ratio, 0, 0], scopes), { x: 3, y: 2 });
      const backing = { width: Math.round(SIZE.width * ratio), height: Math.round(SIZE.height * ratio), ratio };
      const t = underTransform({ matrix: under.matrix, backing, box: backing, still: { scale: 2 } });
      assert.deepEqual([...t.translate], [lowered[4], lowered[5]], `ratio ${String(ratio)}, camera ${JSON.stringify(cam)}`);
      close([t.scale[0]], [lowered[0] / 2]);
      checked++;
    }
  }
  assert.equal(checked, 200);
});

test("foregroundOf: the group's children, with no background and no still placement", () => {
  const recorder = new SceneRecorder(SIZE, { stills: STILLS, stillImages: new Set(["ground"]), seed: 1 });
  const full = recorder.record((v) => framed(v, { x: 0, y: 0, s: 1 }));
  assert.ok(full.under !== undefined);
  assert.equal(full.under.background, "#dfe8d8");
  const shown = foregroundOf(full.scene, full.under);
  assert.deepEqual(shown.children.map((n) => n.kind), ["shape"]);
  assert.deepEqual([shown.width, shown.height], [120, 80]);
  const bare = recorder.record((v) => [v.place(v.still("ground"), 0, 0, { under: true })]);
  assert.ok(bare.under !== undefined);
  assert.deepEqual(foregroundOf(bare.scene, bare.under).children, []);
});

/** A renderer stand-in that hands each present's submitted frame on, after `gate`, unless the scene is marked to throw. */
function standIn(a: { gate: () => Promise<void>; throws: () => boolean; presented: Scene[]; prepared?: () => Promise<void> }): () => SurfaceRenderer {
  return () => ({
    prepare: async () => {
      await a.prepared?.();
      return [];
    },
    present: async (scene, o) => {
      await a.gate();
      if (a.throws()) throw new RangeError("encode failed before submit");
      a.presented.push(scene);
      o.submitted?.({ scene, width: o.target.width, height: o.target.height, ratio: o.ratio } satisfies SubmittedFrame);
    },
    release: () => {},
    destroy: () => {},
    held: { textures: 0, bytes: 0, inUse: 0, images: 0, imageBytes: 0, strokes: 0, geometry: 0, tiles: 0, tileBytes: 0, arenaBytes: 0, arenaCpu: 0, meshBuffers: 0, meshTargets: 0, meshCpu: 0, meshChunks: 0 },
    // eslint-disable-next-line no-restricted-syntax -- test stand-in: the surface reads only the new-picture costs, work counters and refused tiles of the stats it passes through
    stats: { pictures: [], work: emptyWork(), turns: { tilesRefused: 0 } } as unknown as SurfaceRenderer["stats"],
  });
}

function surface(a: { gate?: () => Promise<void>; throws?: () => boolean; prepared?: () => Promise<void> }): { s: SceneSurface; unders: (SubmittedUnder | undefined)[]; errors: unknown[]; presented: Scene[] } {
  const canvas = { width: SIZE.width, height: SIZE.height, style: {}, getContext: () => ({ configure: () => {}, unconfigure: () => {}, getCurrentTexture: () => ({ width: canvas.width, height: canvas.height }) }) };
  const unders: (SubmittedUnder | undefined)[] = [];
  const errors: unknown[] = [];
  const presented: Scene[] = [];
  const s = new SceneSurface({
    // eslint-disable-next-line no-restricted-syntax -- test stand-in: the surface uses getContext("webgpu"), style and the backing size
    canvas: canvas as unknown as HTMLCanvasElement,
    size: SIZE,
    ratio: 1,
    seed: 1,
    decl: {},
    // eslint-disable-next-line no-restricted-syntax -- test stand-in: the model is the camera this test passes to draw
    draw: (v, model) => framed(v as View, model as Camera),
    text,
    colors: () => [0, 0, 0, 1],
    lease: fakeLease(),
    onError: (e) => errors.push(e),
    stills: STILLS,
    stillImages: new Set(["ground"]),
    onUnder: (u) => unders.push(u),
    makeRenderer: standIn({ gate: a.gate ?? (async () => {}), throws: a.throws ?? (() => false), presented, ...(a.prepared === undefined ? {} : { prepared: a.prepared }) }),
  });
  return { s, unders, errors, presented };
}

const brief = (u: SubmittedUnder | undefined): string => (u === undefined ? "none" : `${u.still} x=${String(u.matrix[4])} ${String(u.width)}×${String(u.height)}@${String(u.ratio)} bg=${u.background ?? ""}`);

test("each submitted frame carries its own camera and the size it was drawn at, across a queued resize and a wake", async () => {
  let open: () => void = () => {};
  let held = true;
  const gate = (): Promise<void> => (held ? new Promise((r) => (open = r)) : Promise.resolve());
  const { s, unders, presented } = surface({ gate });
  s.draw({ x: 10, y: 0, s: 0.5 }, {});
  await settle();
  // Camera B and a resize queue behind camera A, which is still drawing; the surface already wants ratio 2.
  s.draw({ x: 20, y: 0, s: 0.5 }, {});
  void s.resize(2);
  assert.equal(s.ratio, 2);
  held = false;
  open();
  await s.settled();
  assert.deepEqual(unders.map(brief), [
    "ground x=11.5 120×80@1 bg=#dfe8d8",
    "ground x=21.5 120×80@1 bg=#dfe8d8",
    "ground x=21.5 240×160@2 bg=#dfe8d8",
  ]);
  // The canvas presents the foreground only: the group's mark, no background, no still.
  assert.deepEqual(presented.map((p) => p.children.map((n) => n.kind).join(",")), ["shape", "shape", "shape"]);
  await s.sleep();
  await s.wake();
  assert.equal(brief(unders.at(-1)), "ground x=21.5 240×160@2 bg=#dfe8d8", "waking presents the kept frame again, and the layer follows it");
  assert.equal(unders.length, 4);
});

test("a frame that throws before submit moves nothing; a frame with no under still hides the layer", async () => {
  const fail = { now: false };
  const { s, unders, errors } = surface({ throws: () => fail.now });
  s.draw({ x: 0, y: 0, s: 1 }, {});
  await s.settled();
  assert.equal(unders.length, 1);
  s.draw({ x: 0, y: 0, s: 0 }, {});
  await s.settled();
  assert.deepEqual(unders.map(brief), ["ground x=3 120×80@1 bg=#dfe8d8", "none"]);
  fail.now = true;
  s.draw({ x: 50, y: 0, s: 1 }, {});
  await s.settled();
  assert.equal(unders.length, 2, "no transform for a frame that failed before submit");
  assert.equal(errors.length, 1);
});

/** A figure attached to a canvas inside a stage, its renderer handing submitted frames on; `fail` makes presents throw. */
async function attached(a: { lease: FakeLease; fail: { now: boolean }; bg?: string }): Promise<{ stage: FakeElement; figure: AttachedSketch; errors: unknown[] }> {
  const stage = new FakeElement("div");
  stage.className = "dapple-stage";
  const canvas = new FakeElement("canvas");
  Object.assign(canvas, { clientWidth: 120, clientHeight: 80, offsetWidth: 120, offsetHeight: 80 });
  stage.append(canvas);
  canvas.getContext = () => ({ configure: () => {}, unconfigure: () => {}, getCurrentTexture: () => ({ width: canvas.width, height: canvas.height }) });
  const errors: unknown[] = [];
  const module = asPlaygroundModule({ canvas: SIZE, stills: STILLS, init: () => ({ x: 0, y: 0, s: 0.5, ...(a.bg === undefined ? {} : { bg: a.bg }) }), update: (m: Camera) => m, draw: (v: View, m: Camera) => framed(v, m) });
  const figure = attachSketch(asHTMLCanvas(canvas), {
    module,
    seed: 1,
    paused: true,
    onFrame: () => {},
    onError: (e) => errors.push(e),
    onNotice: () => {},
    stillImages: { ground: { tiles: "/stills/ground/" }, unknown: { tiles: "/stills/unknown/" } },
    gpu: { lease: async (): Promise<GpuLease> => a.lease, text, colors: () => [0, 0, 0, 1], makeRenderer: standIn({ gate: async () => {}, throws: () => a.fail.now, presented: [] }) },
  });
  await settle();
  return { stage, figure, errors };
}

test("the layer: the stage's first child, a still's one level clipped to its rectangle with one tile, moved per frame; hidden on loss and failure; removed on teardown", async () => {
  const lease = fakeLease();
  const fail = { now: false };
  const warned: string[] = [];
  const warn = console.warn;
  console.warn = (...args: unknown[]) => void warned.push(args.map(String).join(" "));
  const { stage, figure, errors } = await attached({ lease, fail });
  const failing = await attached({ lease: fakeLease(), fail });
  console.warn = warn;
  assert.deepEqual(warned, Array.from({ length: 2 }, () => 'dapple: stillImages names "unknown", which the sketch\'s stills do not declare; it is not shown'));
  const layer = stage.children[0];
  assert.ok(layer !== undefined);
  assert.equal(layer.className, "dapple-under");
  assert.deepEqual(stage.children.map((c) => c.tagName), ["div", "canvas"]);
  assert.ok(stage.classList.contains("dapple-stage-under"), "the canvas is transparent while the layer shows");
  assert.equal(Reflect.get(layer, "hidden"), false);
  assert.deepEqual([layer.style["left"], layer.style["top"], layer.style["width"], layer.style["height"], layer.style["backgroundColor"], layer.style["backgroundImage"]], ["0px", "0px", "120px", "80px", undefined, "linear-gradient(#dfe8d8, #dfe8d8)"]);
  const [still, ...others] = layer.children;
  assert.ok(still !== undefined && others.length === 0);
  assert.equal(still.className, "dapple-under-still");
  const [level, ...more] = still.children;
  assert.ok(level !== undefined && more.length === 0, "a still that fits one tile has one level");
  assert.deepEqual([level.className, level.getAttribute("data-level"), level.style["width"], level.style["height"]], ["dapple-under-level", "0", "400px", "200px"]);
  // Ratio 1, shown at its logical size: the still at (3, 2) × 0.5, 2 texels per unit.
  assert.equal(level.style["transform"], "translate(2px, 1px) scale(0.25, 0.25)");
  const [img] = level.children;
  assert.ok(img !== undefined);
  assert.deepEqual([img.tagName, Reflect.get(img, "src"), img.style["left"], img.style["top"], img.style["width"], img.style["height"], Reflect.get(img, "hidden")], ["img", "/stills/ground/0/0-0.webp", "0px", "0px", "400px", "200px", false]);
  lease.lose();
  assert.equal(Reflect.get(layer, "hidden"), true, "a lost device hides the layer");
  assert.ok(!stage.classList.contains("dapple-stage-under"), "and gives the canvas its background back");
  figure.teardown();
  assert.deepEqual(stage.children.map((c) => c.tagName), ["canvas"], "teardown removes the layer");
  assert.deepEqual(errors, []);
  // A frame that fails after the layer showed hides it too.
  const runtime = await failing.figure.ready;
  assert.ok(failing.stage.classList.contains("dapple-stage-under"));
  fail.now = true;
  runtime.invalidate();
  runFrames(2);
  await settle();
  assert.equal(failing.errors.length, 1);
  assert.equal(Reflect.get(failing.stage.children[0] ?? {}, "hidden"), true);
  assert.ok(!failing.stage.classList.contains("dapple-stage-under"));
  failing.figure.teardown();
});

test("a transparent frame background keeps the canvas's own backing color beneath the image, as drawing live does", async () => {
  const warn = console.warn;
  console.warn = () => {};
  const { stage, figure } = await attached({ lease: fakeLease(), fail: { now: false }, bg: "transparent" });
  console.warn = warn;
  const layer = stage.children[0];
  assert.ok(layer !== undefined && stage.classList.contains("dapple-stage-under"));
  // The frame's color is painted over the layer's CSS backing (#05070d), never in its place.
  assert.deepEqual([layer.style["backgroundColor"], layer.style["backgroundImage"]], [undefined, "linear-gradient(transparent, transparent)"]);
  figure.teardown();
});

test("a frame still preparing when the figure fails is not presented and does not show the layer again", async () => {
  let open: () => void = () => {};
  let held = true;
  const prepared = (): Promise<void> => (held ? new Promise((r) => (open = r)) : Promise.resolve());
  const { s, unders, presented } = surface({ prepared });
  s.draw({ x: 0, y: 0, s: 1 }, {});
  await settle();
  void s.fail();
  held = false;
  open();
  await s.settled();
  assert.deepEqual([unders.length, presented.length], [0, 0]);
});

test("a resize places the shown frame again for the new box, as the canvas stretches that frame, until the next frame drawn at the new size", () => {
  // The canvas shows its last frame stretched to a new box at once; the frame drawn at the new size comes later. The image follows the stretch in the same update.
  const fired: (() => void)[] = [];
  const had: unknown = Reflect.get(globalThis, "ResizeObserver");
  Object.assign(globalThis, {
    ResizeObserver: class {
      constructor(cb: () => void) {
        fired.push(cb);
      }
      observe(): void {}
      disconnect(): void {}
    },
  });
  const stage = new FakeElement("div");
  const canvas = new FakeElement("canvas");
  Object.assign(canvas, { clientWidth: 120, clientHeight: 80, offsetWidth: 120, offsetHeight: 80 });
  stage.append(canvas);
  const layer = UnderLayer.of(asHTMLCanvas(canvas), { stills: STILLS, images: { ground: { tiles: "/stills/ground/" } } });
  Object.assign(globalThis, { ResizeObserver: had });
  assert.ok(layer !== undefined && fired.length === 1);
  const resize = fired[0] ?? ((): void => {});
  const under = new SceneRecorder(SIZE, { stills: STILLS, stillImages: new Set(["ground"]), seed: 1 }).record((v) => framed(v, { x: 0, y: 0, s: 0.5 })).under;
  assert.ok(under !== undefined);
  layer.submitted({ ...under, width: 120, height: 80, ratio: 1 });
  const shown = stage.children[0];
  const level = shown?.children[0]?.children[0];
  assert.ok(shown !== undefined && level !== undefined);
  assert.equal(level.style["transform"], "translate(2px, 1px) scale(0.25, 0.25)");
  // The box doubles in width: the 120×80 frame is stretched 2× across, so the tiles are too.
  Object.assign(canvas, { clientWidth: 240, offsetWidth: 240 });
  resize();
  assert.deepEqual([shown.style["width"], level.style["transform"]], ["240px", "translate(4px, 1px) scale(0.5, 0.25)"]);
  // A hidden layer (a frame with no under still) stays hidden through a resize.
  layer.submitted(undefined);
  resize();
  assert.equal(Reflect.get(shown, "hidden"), true);
  layer.remove();
});

test("a multiply on the under placement is a multiply-blended color over the still's rectangle only, once its coarsest level has loaded; hidden when a frame sets none", async () => {
  let release: () => void = () => {};
  loadWith(() => new Promise<void>((r) => (release = r)));
  const stage = new FakeElement("div");
  const canvas = new FakeElement("canvas");
  Object.assign(canvas, { clientWidth: 120, clientHeight: 80, offsetWidth: 120, offsetHeight: 80 });
  stage.append(canvas);
  const layer = UnderLayer.of(asHTMLCanvas(canvas), { stills: STILLS, images: { ground: { tiles: "/stills/ground/" } } });
  assert.ok(layer !== undefined);
  const under = new SceneRecorder(SIZE, { stills: STILLS, stillImages: new Set(["ground"]), seed: 1 }).record((v) => [v.background("#dfe8d8"), v.at({ scale: 0.5 }, v.place(v.still("ground"), 3, 2, { under: true, multiply: "#404e96" })), v.group({}, [])]).under;
  assert.ok(under !== undefined);
  layer.submitted({ ...under, width: 120, height: 80, ratio: 1 });
  const shown = stage.children[0];
  // A cold open: the tile is still loading, so no color tints the bare background yet.
  assert.deepEqual(shown?.children.map((c) => c.className), ["dapple-under-still"]);
  release();
  await settle();
  loadWith(undefined);
  const [still, over, ...more] = shown?.children ?? [];
  const level = still?.children[0];
  assert.ok(still !== undefined && level !== undefined && over !== undefined && more.length === 0);
  assert.deepEqual([still.className, over.className], ["dapple-under-still", "dapple-under-multiply"], "the color goes over the still");
  assert.deepEqual([over.style["width"], over.style["height"], over.style["transform"], over.style["backgroundColor"]], [level.style["width"], level.style["height"], level.style["transform"], "#404e96"]);
  // The frame's background color stays on the layer, not multiplied, as the canvas draws it.
  assert.equal(shown?.style["backgroundImage"], "linear-gradient(#dfe8d8, #dfe8d8)");
  assert.notEqual(Reflect.get(over, "hidden"), true);
  layer.submitted({ ...under, multiply: undefined, width: 120, height: 80, ratio: 1 });
  assert.equal(Reflect.get(over, "hidden"), true);
  layer.remove();
});
