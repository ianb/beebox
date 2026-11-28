// The scene surface after a lost device: a figure torn down while its new
// device is still opening stays torn down, and a failed reopen can be tried
// again. A colour the page cannot parse fails at the call. The GPU, canvas,
// lease and colour parser are stand-ins.
import assert from "node:assert/strict";
import { test } from "node:test";
import { openTextMeasurer } from "../../../src/device/open.js";
import type { GpuHandle } from "../../../src/device/open.js";
import type { GpuLease } from "../../../src/browser/scene/shared-gpu.js";
import { SceneSurface } from "../../../src/browser/scene/surface.js";
import { emptyWork } from "../../../src/gpu/renderer.js";
import type { SurfaceRenderer, SceneSurfaceDeps } from "../../../src/browser/scene/surface.js";
import type { ColorParser } from "../../../src/scene/colors.js";
import { SketchUsageError } from "../../../src/core/errors.js";

class NoAdapterError extends Error {
  name = "NoAdapterError";
  constructor() {
    super("no adapter");
  }
}

Object.assign(globalThis, { GPUTextureUsage: Reflect.get(globalThis, "GPUTextureUsage") ?? { RENDER_ATTACHMENT: 16, COPY_DST: 2 } });

interface FakeLease extends GpuLease {
  /** Release is idempotent, as the shared device's is. */
  released: boolean;
  lose(): void;
}

function fakeLease(): FakeLease {
  let listener: ((info: GPUDeviceLostInfo) => void) | undefined;
  const lease: FakeLease = {
    // eslint-disable-next-line no-restricted-syntax -- test stand-in: the surface reads only `device` off the handle, and only for its own getter
    gpu: { device: {} } as GpuHandle,
    released: false,
    onLost: (l) => {
      listener = l;
    },
    release: () => {
      lease.released = true;
      listener = undefined;
    },
    // eslint-disable-next-line no-restricted-syntax -- test stand-in: the listener reads only `reason` and `message`
    lose: () => listener?.({ reason: "unknown", message: "driver reset" } as GPUDeviceLostInfo),
  };
  return lease;
}

const renderer = (): SurfaceRenderer => ({
  prepare: async () => [],
  present: async () => {},
  release: () => {},
  destroy: () => {},
  held: { textures: 0, bytes: 0, inUse: 0, images: 0, imageBytes: 0, strokes: 0, geometry: 0, tiles: 0, tileBytes: 0, meshBuffers: 0, meshTargets: 0, meshCpu: 0, meshChunks: 0 },
  // eslint-disable-next-line no-restricted-syntax -- test stand-in: the surface reads only the new-picture costs, work counters and refused tiles of the stats it passes through
  stats: { pictures: [], work: emptyWork(), turns: { tilesRefused: 0 } } as unknown as SurfaceRenderer["stats"],
});

// The page's parser knows six-digit hex colours only.
const colors: ColorParser = (css) => {
  if (!/^#[\da-f]{6}$/i.test(css)) throw new SketchUsageError({ detail: `"${css}" is not a CSS colour` });
  return [0, 0, 0, 1];
};

async function surface(openLease: () => Promise<GpuLease>, draw?: SceneSurfaceDeps["draw"]): Promise<{ s: SceneSurface; first: FakeLease; unconfigured: () => number }> {
  let unconfigured = 0;
  const ctx = { configure: () => {}, unconfigure: () => unconfigured++, getCurrentTexture: () => ({}) };
  // eslint-disable-next-line no-restricted-syntax -- test stand-in: the surface uses only getContext("webgpu") and style
  const canvas = { getContext: () => ctx, style: {} } as unknown as HTMLCanvasElement;
  const first = fakeLease();
  const s = new SceneSurface({ canvas, size: { width: 40, height: 30 }, ratio: 1, seed: 1, decl: {}, draw: draw ?? (() => {}), text: await openTextMeasurer(), colors, lease: first, onError: () => {}, openLease, makeRenderer: renderer });
  return { s, first, unconfigured: () => unconfigured };
}

test("a figure torn down while its new device is opening ends torn down, and lets the new device go", async () => {
  let resolve: (lease: GpuLease) => void = () => {};
  const second = fakeLease();
  const { s, first, unconfigured } = await surface(() => new Promise((r) => (resolve = r)));
  first.lose();
  assert.equal(s.state, "lost");
  const waking = s.wake();
  await new Promise((r) => setImmediate(r));
  const destroying = s.destroy();
  resolve(second);
  await Promise.all([waking, destroying]);
  assert.equal(s.state, "destroyed");
  assert.equal(second.released, true);
  assert.equal(first.released, true);
  assert.equal(unconfigured(), 1);
});

test("a reopen that fails leaves the figure lost, and the next wake tries again", async () => {
  let attempts = 0;
  const { s, first } = await surface(async () => {
    attempts++;
    if (attempts === 1) throw new NoAdapterError();
    return fakeLease();
  });
  first.lose();
  await assert.rejects(s.wake(), NoAdapterError);
  assert.equal(s.state, "lost");
  await s.wake();
  assert.equal(attempts, 2);
  assert.equal(s.state, "awake");
  await s.destroy();
});

test("a colour the page cannot parse fails at the call, naming the call and the field (dev-loop: browser colours)", async () => {
  const { s } = await surface(async () => fakeLease(), (v) => v.rect(0, 0, 10, 10, { fill: "#ggg" }));
  assert.throws(() => s.draw({}, {}), (e: unknown) => e instanceof SketchUsageError && /rect fill "#ggg" is not a CSS colour/.test(e.message));
  await s.destroy();
});

test("a surface torn down while a frame draws does not unconfigure a newer surface on the same canvas", async () => {
  const counts = { configured: 0, unconfigured: 0 };
  const ctx = { configure: () => void counts.configured++, unconfigure: () => void counts.unconfigured++, getCurrentTexture: () => ({}) };
  // eslint-disable-next-line no-restricted-syntax -- test stand-in: the surface uses only getContext("webgpu") and style
  const canvas = { getContext: () => ctx, style: {} } as unknown as HTMLCanvasElement;
  let finish: () => void = () => {};
  const held = (): SurfaceRenderer => ({ ...renderer(), present: () => new Promise((r) => (finish = () => r(undefined))) });
  const deps = { canvas, size: { width: 40, height: 30 }, ratio: 1, seed: 1, decl: {}, draw: () => null, text: await openTextMeasurer(), colors, onError: () => {} };
  const old = new SceneSurface({ ...deps, lease: fakeLease(), makeRenderer: held });
  old.draw({}, {});
  await new Promise((r) => setImmediate(r));
  const destroying = old.destroy();
  const next = new SceneSurface({ ...deps, lease: fakeLease(), makeRenderer: renderer });
  finish();
  await destroying;
  assert.equal(counts.unconfigured, 0, "the old surface leaves the canvas to the new one");
  await next.destroy();
  assert.equal(counts.unconfigured, 1);
});

test("a resize waits for the frame drawing, then draws the kept frame again at the new ratio; asleep, waking applies it", async () => {
  const ctx = { configure: () => {}, unconfigure: () => {}, getCurrentTexture: () => ({}) };
  const canvas = { getContext: () => ctx, style: {}, width: 40, height: 30 };
  const ratios: number[] = [];
  let finish: () => void = () => {};
  const held = (): SurfaceRenderer => ({
    ...renderer(),
    present: (_scene, a) => {
      ratios.push(a.ratio);
      // The canvas's size when the frame was handed over.
      ratios.push(canvas.width);
      return new Promise((r) => (finish = () => r(undefined)));
    },
  });
  // eslint-disable-next-line no-restricted-syntax -- test stand-in: the surface uses only getContext("webgpu"), style and the backing size
  const s = new SceneSurface({ canvas: canvas as unknown as HTMLCanvasElement, size: { width: 40, height: 30 }, ratio: 1, seed: 1, decl: {}, draw: () => null, text: await openTextMeasurer(), colors, lease: fakeLease(), onError: () => {}, makeRenderer: held });
  s.draw({}, {});
  await new Promise((r) => setImmediate(r));
  const resizing = s.resize(2);
  await new Promise((r) => setImmediate(r));
  assert.equal(canvas.width, 40, "the frame in flight keeps its canvas size");
  finish();
  await new Promise((r) => setImmediate(r));
  finish();
  await resizing;
  assert.deepEqual(ratios, [1, 40, 2, 80]);
  assert.deepEqual([canvas.width, canvas.height, s.ratio], [80, 60, 2]);
  await s.sleep();
  await s.resize(0.5);
  assert.deepEqual([canvas.width, ratios.length], [80, 4], "asleep: nothing changes (a new size would clear the canvas), nothing is drawn");
  const waking = s.wake();
  await new Promise((r) => setImmediate(r));
  finish();
  await waking;
  assert.deepEqual(ratios.slice(4), [0.5, 20]);
  await s.destroy();
});

test("of resizes queued behind a frame, the last wins, even when it returns to the size drawn now", async () => {
  const ctx = { configure: () => {}, unconfigure: () => {}, getCurrentTexture: () => ({}) };
  const canvas = { getContext: () => ctx, style: {}, width: 40, height: 30 };
  let finish: () => void = () => {};
  const held = (): SurfaceRenderer => ({ ...renderer(), present: () => new Promise((r) => (finish = () => r(undefined))) });
  // eslint-disable-next-line no-restricted-syntax -- test stand-in: the surface uses only getContext("webgpu"), style and the backing size
  const s = new SceneSurface({ canvas: canvas as unknown as HTMLCanvasElement, size: { width: 40, height: 30 }, ratio: 1, seed: 1, decl: {}, draw: () => null, text: await openTextMeasurer(), colors, lease: fakeLease(), onError: () => {}, makeRenderer: held });
  s.draw({}, {});
  await new Promise((r) => setImmediate(r));
  const toTwo = s.resize(2);
  const back = s.resize(1);
  assert.equal(s.ratio, 1, "the figure reports the size it was last asked for");
  finish();
  await Promise.all([toTwo, back]);
  assert.equal(canvas.width, 40, "never resized to 2, nor cleared");
  await s.destroy();
});

test("a wake after sleep refills the caches without a cost warning; the next drawn frame is still judged, tagged with its own frame", async () => {
  const w = emptyWork();
  const poster = { source: { key: "poster", label: 'picture "poster"' }, amount: 600_000 };
  const work = { ...w, totals: { ...w.totals, tileArea: 600_000 }, by: { ...w.by, tileArea: [poster] } };
  const logged: { args: readonly unknown[]; frame: number | undefined; level: string | undefined }[] = [];
  const ctx = { configure: () => {}, unconfigure: () => {}, getCurrentTexture: () => ({}) };
  // eslint-disable-next-line no-restricted-syntax -- test stand-in: the surface uses only getContext("webgpu") and style
  const canvas = { getContext: () => ctx, style: {} } as unknown as HTMLCanvasElement;
  // eslint-disable-next-line no-restricted-syntax -- test stand-in: the surface reads only the new-picture costs, work counters and refused tiles of the stats it passes through
  const busy = (): SurfaceRenderer => ({ ...renderer(), stats: { pictures: [], work, turns: { tilesRefused: 0 } } as unknown as SurfaceRenderer["stats"] });
  const s = new SceneSurface({ canvas, size: { width: 40, height: 30 }, ratio: 1, seed: 1, decl: {}, draw: () => null, text: await openTextMeasurer(), colors, lease: fakeLease(), onError: () => {}, openLease: async () => fakeLease(), makeRenderer: busy, costWarnings: true });
  let frame = 7;
  s.bind((...[args, at]) => void logged.push({ args, frame: at?.frame, level: at?.level }), () => frame);
  const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
  s.draw({}, {});
  await settle();
  assert.equal(logged.length, 0, "the first frame fills the caches");
  await s.sleep();
  frame = 40;
  await s.wake();
  await settle();
  assert.equal(logged.length, 0, "waking redraws into emptied caches: not the drawing's cost");
  frame = 41;
  s.draw({}, {});
  frame = 45;
  await settle();
  assert.equal(logged.length, 1);
  assert.equal(logged[0]?.frame, 41, "tagged with the frame that drew it, not the one presenting it");
  assert.equal(logged[0]?.level, "warn");
  assert.match(String(logged[0]?.args[0]), /^warning: slow frame 41: 0\.6 M device pixels of picture tiles redrawn/u);
  await s.destroy();
});

test("a published figure (no costWarnings) logs no cost warning", async () => {
  const w = emptyWork();
  const poster = { source: { key: "poster", label: 'picture "poster"' }, amount: 600_000 };
  const work = { ...w, totals: { ...w.totals, tileArea: 600_000 }, by: { ...w.by, tileArea: [poster] } };
  const logged: unknown[] = [];
  const ctx = { configure: () => {}, unconfigure: () => {}, getCurrentTexture: () => ({}) };
  // eslint-disable-next-line no-restricted-syntax -- test stand-in: the surface uses only getContext("webgpu") and style
  const canvas = { getContext: () => ctx, style: {} } as unknown as HTMLCanvasElement;
  // eslint-disable-next-line no-restricted-syntax -- test stand-in: the surface reads only the new-picture costs, work counters and refused tiles of the stats it passes through
  const busy = (): SurfaceRenderer => ({ ...renderer(), stats: { pictures: [], work, turns: { tilesRefused: 0 } } as unknown as SurfaceRenderer["stats"] });
  const s = new SceneSurface({ canvas, size: { width: 40, height: 30 }, ratio: 1, seed: 1, decl: {}, draw: () => null, text: await openTextMeasurer(), colors, lease: fakeLease(), onError: () => {}, openLease: async () => fakeLease(), makeRenderer: busy });
  s.bind((...[args]) => void logged.push(args), () => 0);
  for (let i = 0; i < 3; i++) {
    s.draw({}, {});
    await new Promise((r) => setTimeout(r, 0));
  }
  assert.equal(logged.length, 0);
  await s.destroy();
});

test("a frame that refused a picture tile is presented again without a new draw, until none is refused", async () => {
  let presents = 0;
  let draws = 0;
  const ctx = { configure: () => {}, unconfigure: () => {}, getCurrentTexture: () => ({}) };
  // eslint-disable-next-line no-restricted-syntax -- test stand-in: the surface uses only getContext("webgpu") and style
  const canvas = { getContext: () => ctx, style: {} } as unknown as HTMLCanvasElement;
  // The first two presents each refuse a tile; the third refuses none.
  const refusing = (): SurfaceRenderer => {
    const base = renderer();
    return {
      ...base,
      present: async () => {
        presents++;
      },
      get stats() {
        // eslint-disable-next-line no-restricted-syntax -- test stand-in: the surface reads only the new-picture costs, work counters and refused tiles of the stats it passes through
        return { pictures: [], work: emptyWork(), turns: { tilesRefused: presents < 3 ? 1 : 0 } } as unknown as SurfaceRenderer["stats"];
      },
    };
  };
  const s = new SceneSurface({ canvas, size: { width: 40, height: 30 }, ratio: 1, seed: 1, decl: {}, draw: () => {
    draws++;
    return null;
  }, text: await openTextMeasurer(), colors, lease: fakeLease(), onError: () => {}, openLease: async () => fakeLease(), makeRenderer: refusing });
  s.draw({}, {});
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
  assert.equal(presents, 3, "presented until no tile was refused, then stopped");
  assert.equal(draws, 1, "the sketch's draw ran once");
  await s.destroy();
});

test("a scene that refuses a tile on every present is presented again 30 times, then once drawing everything", async () => {
  let presents = 0;
  const completes: boolean[] = [];
  let draws = 0;
  const ctx = { configure: () => {}, unconfigure: () => {}, getCurrentTexture: () => ({}) };
  // eslint-disable-next-line no-restricted-syntax -- test stand-in: the surface uses only getContext("webgpu") and style
  const canvas = { getContext: () => ctx, style: {} } as unknown as HTMLCanvasElement;
  // Every present refuses a tile (work it draws is never kept).
  const refusing = (): SurfaceRenderer => {
    const base = renderer();
    return {
      ...base,
      present: async (...[, o]: Parameters<SurfaceRenderer["present"]>) => {
        presents++;
        completes.push(o.complete === true);
      },
      get stats() {
        // eslint-disable-next-line no-restricted-syntax -- test stand-in: the surface reads only the new-picture costs, work counters and refused tiles of the stats it passes through
        return { pictures: [], work: emptyWork(), turns: { tilesRefused: 1 } } as unknown as SurfaceRenderer["stats"];
      },
    };
  };
  const s = new SceneSurface({ canvas, size: { width: 40, height: 30 }, ratio: 1, seed: 1, decl: {}, draw: () => {
    draws++;
    return null;
  }, text: await openTextMeasurer(), colors, lease: fakeLease(), onError: () => {}, openLease: async () => fakeLease(), makeRenderer: refusing });
  s.draw({}, {});
  for (let i = 0; i < 80; i++) await new Promise((r) => setTimeout(r, 0));
  assert.equal(presents, 32, "the first present, 30 retries, and one complete present");
  assert.deepEqual(completes.map((c, i) => (c ? i : -1)).filter((i) => i >= 0), [31], "only the last present draws everything");
  assert.equal(draws, 1, "the sketch's draw ran once");
  await s.destroy();
});
