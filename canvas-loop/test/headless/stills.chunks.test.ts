// The stills build's chunk grid (plan:canvas-loop-tiles, Track 2): squares of
// 1024 device pixels that cover the still's image exactly once, the last row
// and column cut short.
import assert from "node:assert/strict";
import { test } from "node:test";
import { STILL_CHUNK, chunksOf } from "../../src/headless/stills/chunks.js";

/** How many chunks cover each pixel of a `width` × `height` image. */
function coverage(chunks: ReturnType<typeof chunksOf>, size: { width: number; height: number }): Set<number> {
  const counts = new Uint8Array(size.width * size.height);
  for (const c of chunks) for (let y = c.y; y < c.y + c.height; y++) for (let x = c.x; x < c.x + c.width; x++) counts[y * size.width + x] = (counts[y * size.width + x] ?? 0) + 1;
  return new Set(counts);
}

test("a still smaller than a chunk is one chunk of its whole image", () => {
  assert.equal(STILL_CHUNK, 1024);
  assert.deepEqual(chunksOf({ width: 300, height: 200, scale: 2 }), [{ x: 0, y: 0, width: 600, height: 400 }]);
});

test("the map ground at scale 4 is 4 × 8 chunks, the last column and row cut short", () => {
  const chunks = chunksOf({ width: 960, height: 1960, scale: 4 });
  assert.equal(chunks.length, 4 * 8);
  assert.deepEqual(chunks[3], { x: 3072, y: 0, width: 768, height: 1024 });
  assert.deepEqual(chunks.at(-1), { x: 3072, y: 7168, width: 768, height: 672 });
});

test("the chunks cover a fractional-size image exactly once, up to a whole texel", () => {
  const still = { width: 100.3, height: 61.2, scale: 1.5, size: 64 };
  const size = { width: Math.ceil(100.3 * 1.5), height: Math.ceil(61.2 * 1.5) };
  assert.deepEqual(coverage(chunksOf(still), size), new Set([1]));
  assert.deepEqual(chunksOf({ width: 64, height: 64, scale: 1, size: 64 }), [{ x: 0, y: 0, width: 64, height: 64 }], "an exact fit leaves no empty chunk");
});
