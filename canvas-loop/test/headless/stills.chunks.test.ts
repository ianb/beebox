// The stills build's chunk grid (plan:canvas-loop-tiles-phase2.subplan, Track 1): a
// level cut into squares of 1024 device pixels at a 1024 stride, each reading
// one texel more right and down where another chunk follows; the tiles each
// chunk holds whole, so every tile, overlap included, is cut from one chunk.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ChunkSizeError, STILL_CHUNK, chunksOf, tilesIn } from "../../src/headless/stills/chunks.js";
import { stillLevels, tileRect } from "../../src/scene/stills/decl.js";
import type { StillLevel } from "../../src/scene/stills/decl.js";

/** How many chunk strides cover each texel of a level (the overlap texel left out). */
function coverage(level: StillLevel, size: number): Set<number> {
  const counts = new Uint8Array(level.width * level.height);
  for (const c of chunksOf(level, size)) {
    for (let y = c.y; y < Math.min(c.y + size, level.height); y++) for (let x = c.x; x < Math.min(c.x + size, level.width); x++) counts[y * level.width + x] = (counts[y * level.width + x] ?? 0) + 1;
  }
  return new Set(counts);
}

const levelOf = (decl: { width: number; height: number; scale: number }): StillLevel => {
  const level = stillLevels(decl)[0];
  assert.ok(level !== undefined);
  return level;
};

test("a level smaller than a chunk is one chunk of its whole raster, with no overlap", () => {
  assert.equal(STILL_CHUNK, 1024);
  assert.deepEqual(chunksOf(levelOf({ width: 300, height: 200, scale: 2 })), [{ x: 0, y: 0, width: 600, height: 400 }]);
});

test("the map ground at scale 4 is 4 × 8 chunks at a 1024 stride, reading one texel on where a chunk follows", () => {
  const chunks = chunksOf(levelOf({ width: 960, height: 1960, scale: 4 }));
  assert.equal(chunks.length, 4 * 8);
  assert.deepEqual(chunks[0], { x: 0, y: 0, width: 1025, height: 1025 });
  assert.deepEqual(chunks[3], { x: 3072, y: 0, width: 768, height: 1025 });
  assert.deepEqual(chunks.at(-1), { x: 3072, y: 7168, width: 768, height: 672 });
});

test("the strides cover a fractional-size level exactly once; an exact fit leaves no empty chunk", () => {
  assert.deepEqual(coverage(levelOf({ width: 2100.3, height: 1061.2, scale: 1 }), 1024), new Set([1]));
  assert.deepEqual(coverage(levelOf({ width: 1025, height: 513, scale: 1 }), 512), new Set([1]));
  assert.deepEqual(chunksOf({ width: 1024, height: 1024 }), [{ x: 0, y: 0, width: 1024, height: 1024 }]);
});

test("each tile, overlap included, lies whole in exactly one chunk", () => {
  for (const [decl, size] of [[{ width: 1025, height: 2049, scale: 1 }, 1024], [{ width: 3000, height: 1700, scale: 1 }, 1024], [{ width: 1300, height: 700, scale: 1 }, 512]] as const) {
    for (const level of stillLevels(decl)) {
      const seen = new Map<string, number>();
      for (const c of chunksOf(level, size)) {
        for (const at of tilesIn(level, { chunk: c, size })) {
          const r = tileRect(level, at);
          assert.ok(r.x >= c.x && r.y >= c.y && r.x + r.width <= c.x + c.width && r.y + r.height <= c.y + c.height, `tile ${JSON.stringify(at)} inside chunk ${JSON.stringify(c)}`);
          seen.set(`${String(at.col)}-${String(at.row)}`, (seen.get(`${String(at.col)}-${String(at.row)}`) ?? 0) + 1);
        }
      }
      assert.equal(seen.size, level.cols * level.rows, `level ${String(level.k)} of ${JSON.stringify(decl)}`);
      assert.deepEqual(new Set(seen.values()), new Set([1]));
    }
  }
});

test("a chunk size that is not a whole number of tiles is refused", () => {
  assert.throws(() => chunksOf({ width: 10, height: 10 }, 300), ChunkSizeError);
});
