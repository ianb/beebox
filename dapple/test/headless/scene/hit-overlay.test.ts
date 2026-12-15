// The `--hits` overlay from a hand-built hit map, without a GPU: tint where the first pass hits, a hatch on pad-only
// points, the edge on all four sides, one label per path inside the image, a hidden label marked in the line, and
// images of at most 2048 px a side.
import assert from "node:assert/strict";
import { test } from "node:test";
import { EDGE, HATCH, LABEL_HEIGHT, TINT, colorOf, hitOverlay, labelWidth } from "../../../src/headless/scene/hit-overlay.js";
import type { HitMap, OverlayChunk } from "../../../src/headless/scene/hit-overlay.js";
import type { Hit } from "../../../src/scene/hit/walk.js";

/** A map of `width` × `height` where `at(x, y)` gives each point's path (innermost first) and whether only the pad caught it. */
function map(size: { width: number; height: number }, at: (x: number, y: number) => { targets: string[]; padded?: boolean } | undefined): HitMap {
  const hits: (Hit | undefined)[] = [];
  const padded = new Uint8Array(size.width * size.height);
  for (let y = 0; y < size.height; y++) {
    for (let x = 0; x < size.width; x++) {
      const p = at(x, y);
      hits.push(p === undefined ? undefined : { target: p.targets[0], targets: p.targets });
      if (p?.padded === true) padded[y * size.width + x] = 1;
    }
  }
  return { ...size, hits, padded };
}

const rgbaAt = (c: OverlayChunk, [x, y]: readonly [number, number]): number[] => [...c.data.subarray(((y - c.y) * c.width + x - c.x) * 4, ((y - c.y) * c.width + x - c.x) * 4 + 4)];
const hex = (color: string): number[] => [1, 3, 5].map((i) => Number.parseInt(color.slice(i, i + 2), 16));

test("a tint where the first pass hits, a hatch on pad-only points, and the edge on all four sides", () => {
  // "a" at x, y 3..5; its pad from 1 to 7.
  const m = map({ width: 40, height: 20 }, (x, y) => {
    if (x < 1 || x > 7 || y < 1 || y > 7) return;
    return { targets: ["a"], padded: !(x >= 3 && x <= 5 && y >= 3 && y <= 5) };
  });
  const { chunks, labels, line } = hitOverlay(m, { ms: 3.2 });
  const [c] = chunks;
  assert.ok(c !== undefined && chunks.length === 1);
  const color = hex(colorOf('"a"'));
  assert.deepEqual(rgbaAt(c, [4, 4]), [...color, TINT], "a first-pass point");
  assert.deepEqual(rgbaAt(c, [2, 2]), [...color, TINT], `a pad point on a hatch diagonal (x + y a multiple of ${HATCH})`);
  assert.equal(rgbaAt(c, [2, 3])[3], 0, "a pad point off the hatch");
  for (const [x, y] of [[1, 4], [7, 4], [4, 1], [4, 7]] as const) assert.deepEqual(rgbaAt(c, [x, y]), [...color, EDGE], `the edge at (${x}, ${y})`);
  assert.equal(rgbaAt(c, [0, 4])[3], 0, "outside the area");
  assert.deepEqual(labels, [{ text: '"a"', x: 1, y: 0, width: labelWidth('"a"'), color: colorOf('"a"') }], "one label, above the region's top-left point, inside the image");
  assert.equal(line, 'hits: "a" 9 px (+40 by hitPad); map 3 ms');
});

test("a nested path is named innermost first", () => {
  const { line } = hitOverlay(map({ width: 120, height: 20 }, (x) => (x < 5 ? { targets: ["button", "panel"] } : undefined)), { ms: 1 });
  assert.equal(line, 'hits: "button" in "panel" 100 px; map 1 ms');
});

test("nothing named: no image, and the line says so", () => {
  const { chunks, labels, line } = hitOverlay(map({ width: 4, height: 4 }, () => {}), { ms: 0.4 });
  assert.deepEqual([chunks, labels, line], [[], [], "hits: none; map 0 ms"]);
});

test("labels: largest region first; two in a top-right corner do not overlap; one with no place is hidden", () => {
  // Two 10 px squares in the top-right corner of a 100 px image.
  const corner = hitOverlay(map({ width: 100, height: 100 }, (x, y) => (y < 10 && x >= 80 ? { targets: [x < 90 ? "left" : "right"] } : undefined)), { ms: 1 });
  const [a, b] = corner.labels;
  assert.ok(a !== undefined && b !== undefined && corner.labels.length === 2);
  assert.deepEqual(corner.labels.map((l) => l.text), ['"left"', '"right"']);
  for (const l of corner.labels) assert.ok(l.x >= 0 && l.y >= 0 && l.x + l.width <= 100 && l.y + LABEL_HEIGHT <= 100, `inside the image: ${JSON.stringify(l)}`);
  assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + LABEL_HEIGHT <= b.y || b.y + LABEL_HEIGHT <= a.y, `apart: ${JSON.stringify(corner.labels)}`);
  // An image one label high and 50 px wide: "big" (34 px) takes the left; "small" (45 px) cannot move down or right.
  const crowded = hitOverlay(map({ width: 50, height: 12 }, (x) => ({ targets: [x < 30 ? "big" : "small"] })), { ms: 1 });
  assert.deepEqual(crowded.labels.map((l) => l.text), ['"big"']);
  assert.equal(crowded.line, 'hits: "big" 360 px; "small" 240 px (label hidden); map 1 ms');
});

test("a label with no room below or right takes the free place above; a measured label wider than the image is hidden", () => {
  // Two 3 px squares at the bottom-right corner of a 200 × 100 image.
  const corner = hitOverlay(map({ width: 200, height: 100 }, (x, y) => (y >= 97 && x >= 194 ? { targets: [x < 197 ? "a" : "b"] } : undefined)), { ms: 1 });
  assert.deepEqual(corner.labels.map((l) => l.text).toSorted(), ['"a"', '"b"']);
  const wide = hitOverlay(map({ width: 80, height: 20 }, (x) => (x < 5 ? { targets: ["WWWWWWWWWW"] } : undefined)), { ms: 1, measure: () => 101.5 });
  assert.deepEqual([wide.labels, wide.line], [[], 'hits: "WWWWWWWWWW" 100 px (label hidden); map 1 ms']);
});

test("a label that fits only flush under another is placed there", () => {
  // 80 × 24: "WWWW" (51 px) takes y 0..12; "WWWM" (50 px) prefers y 6 and fits only at y 12.
  const m = map({ width: 80, height: 24 }, (x, y) => (y === 0 && x < 2 ? { targets: ["WWWW"] } : x === 0 && y === 18 ? { targets: ["WWWM"] } : undefined));
  const { labels, line } = hitOverlay(m, { ms: 1, measure: (t) => (t === '"WWWW"' ? 50.85 : 49.75) });
  assert.deepEqual(labels.map((l) => [l.text, l.x, l.y]), [['"WWWW"', 0, 0], ['"WWWM"', 0, 12]]);
  assert.doesNotMatch(line, /label hidden/);
});

test("a 4,200 px wide map is drawn as images of at most 2048 px a side", () => {
  const { chunks } = hitOverlay(map({ width: 4200, height: 3 }, (x) => (x > 4100 ? { targets: ["far"] } : undefined)), { ms: 1 });
  assert.deepEqual(chunks.map((c) => [c.x, c.width]), [[0, 2048], [2048, 2048], [4096, 104]]);
  const last = chunks[2];
  assert.ok(last !== undefined);
  assert.deepEqual(rgbaAt(last, [4150, 1]), [...hex(colorOf('"far"')), TINT]);
});
