import assert from "node:assert/strict";
import { test } from "node:test";
import { createCanvas } from "@napi-rs/canvas";
import { KeptValues } from "../../src/gpu/geometry-cache.js";
import type { GlyphCell } from "../../src/gpu/glyphs.js";
import { GlyphCache } from "../../src/gpu/glyphs.js";
import { ImageCache } from "../../src/gpu/images.js";
import { packablesOf, postOrder } from "../../src/gpu/jobs.js";
import { Lowering } from "../../src/gpu/lower.js";
import { MeshCache } from "../../src/gpu/mesh-cache.js";
import { MeshPlacer } from "../../src/gpu/mesh-place.js";
import { placerMemo } from "../../src/gpu/placement-cache.js";
import { TexturePool } from "../../src/gpu/pool.js";
import { RasterCache } from "../../src/gpu/rasters.js";
import { WorkTally } from "../../src/gpu/work.js";
import { BrushExpander } from "../../src/scene/brush/expand.js";
import type { Scene } from "../../src/scene/nodes.js";
import { glyphScenes } from "./glyph-scenes.js";

Reflect.set(globalThis, "GPUTextureUsage", { TEXTURE_BINDING: 4, COPY_DST: 2 });

// Store exactly what the queue writes, including pooled overflow. Start
// dirty so a missing write of a transparent border also fails.
function fixture() {
  const textures = new Map<GPUTexture, Uint8Array>();
  let uploads = 0;
  let lose: () => void = assert.fail;
  const lost = new Promise<void>((resolve) => { lose = resolve; });
  const fake = {
    lost, limits: { maxTextureDimension2D: 8192 },
    createTexture({ size: [width, height], format }: { size: number[]; format: string }) {
      assert.ok(width && height);
      assert.equal(format, "r8unorm");
      // eslint-disable-next-line no-restricted-syntax -- CPU stand-in for R8 allocation and destruction
      const tex = { width, height, destroy: () => assert.ok(textures.delete(tex)) } as unknown as GPUTexture;
      textures.set(tex, new Uint8Array(width * height).fill(251));
      return tex;
    },
    queue: {
      writeTexture(...[dest, src, layout, size]: [{ texture: GPUTexture; origin: [number, number] }, Uint8Array, { bytesPerRow: number }, [number, number]]) {
        const { texture, origin: [x, y] } = dest;
        const [w, h] = size;
        const bytes = textures.get(texture);
        assert.ok(bytes && x >= 0 && y >= 0 && x + w <= texture.width && y + h <= texture.height);
        assert.equal(layout.bytesPerRow, w);
        for (let j = 0; j < h; j++) bytes.set(src.subarray(j * w, j * w + w), (y + j) * texture.width + x);
        uploads++;
      },
    },
  };
  // eslint-disable-next-line no-restricted-syntax -- only the above device calls are made by the atlas
  const device = fake as unknown as GPUDevice;
  const pool = new TexturePool(device);
  const glyphs = new GlyphCache(({ width, height }) => createCanvas(width, height).getContext("2d"));
  function frame(cells: GlyphCell[]) {
    const before = uploads;
    const pages = glyphs.build(cells, { device, pool });
    for (const { w, h, slot, alpha } of cells) {
      assert.ok(slot);
      const tex = pages[slot.page]?.tex;
      assert.ok(tex);
      const data = textures.get(tex);
      assert.ok(data);
      for (let j = 0; j < h; j++) {
        const i: number = (slot.y + j) * tex.width + slot.x;
        assert.deepEqual(data.subarray(i, i + w), alpha.subarray(j * w, j * w + w));
      }
    }
    glyphs.endFrame(true);
    pool.releaseAll();
    return uploads - before;
  }
  return { device, pool, glyphs, frame, textures, lose, lost };
}

test("pin later hits before eviction, forget overflow, drop pages on failure, release and loss", async () => {
  const { glyphs, pool, frame, textures, lose, lost } = fixture();
  const solid = (v: number, size?: [number, number]): GlyphCell => {
    const [w, h] = size ?? [1024, 1024];
    return { w, h, ax: 0, ay: 0, box: { x0: 0, y0: 0, x1: w, y1: h }, alpha: new Uint8Array(w * h).fill(v) };
  };
  const [one, two, three, four, five, huge] = [solid(1), solid(2), solid(3), solid(4), solid(5), solid(6, [1200, 40])];
  for (const c of [one, two, three]) frame([c]);
  assert.equal(glyphs.pageBytes, 3 * 1024 * 1024);
  assert.equal(frame([four, one]), 1);
  assert.equal(two.slot, undefined);
  assert.ok(one.slot);
  assert.equal(frame([one, three, four, five, huge]), 2);
  assert.equal(five.slot, undefined);
  assert.equal(huge.slot, undefined);
  pool.destroy();
  assert.equal(textures.size, 3);
  glyphs.endFrame(false);
  assert.equal(one.slot, undefined);
  assert.equal(textures.size, 0);
  const key = { ch: "A", font: "26px sans-serif", baseline: "middle", halo: 0, turn: 0, fx: 0, fy: 0 };
  const cell = glyphs.cell(key);
  assert.ok(cell);
  frame([cell]);
  glyphs.release({ keepCpu: true });
  assert.equal(glyphs.cell(key), cell);
  assert.equal(cell.slot, undefined);
  assert.equal(frame([cell]), 1);
  lose();
  await lost;
  assert.equal(textures.size, 0);
  assert.equal(cell.slot, undefined);
});

test("a kept mesh quad loses its evicted slot and uploads its coverage on revisit", async () => {
  const { glyphs, device, frame, textures } = fixture();
  const cache = new MeshCache(device, true);
  const memo = placerMemo();
  const rasters = new RasterCache(device, { enabled: true, tile: undefined, turns: true });
  const images = new ImageCache(device);
  const colors = (): [number, number, number, number] => [0, 0, 1, 1];
  function visit(scene: Scene) {
    cache.beginFrame({ w: 1040, h: 400 });
    const meshes = new MeshPlacer({ cache, colors, glyphs, memo, rasters, images });
    const root = new Lowering({
      width: scene.width, height: scene.height, ratio: 2, colors, rasters, meshes, glyphs,
      expander: new BrushExpander(), kept: new KeptValues(false), work: new WorkTally(), brushLimit: Infinity, shaderOk: () => true,
    }).lower(scene);
    const layer = root.items.find((it) => it.k === "layer" && it.job.mesh !== undefined);
    const quad = layer?.k === "layer" ? layer.job.mesh?.ops.find((op) => op.k === "glyphs")?.quads[0] : undefined;
    const uploads = frame([...new Set([...packablesOf(postOrder(root, [])).cells, ...meshes.cells])]);
    cache.endFrame(true);
    return { quad, uploads };
  }
  const { start, churn } = await glyphScenes();
  const { quad } = visit(start);
  assert.ok(quad?.cell.slot);
  assert.equal(visit(start).uploads, 0);
  for (const scene of churn) visit(scene);
  assert.equal(quad.cell.slot, undefined);
  const back = visit(start);
  assert.equal(back.quad, quad);
  assert.ok(back.uploads > 0 && quad.cell.slot);
  glyphs.release();
  assert.equal(textures.size, 0);
});
