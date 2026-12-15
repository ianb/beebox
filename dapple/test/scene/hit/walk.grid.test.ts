// The hit grid (`hitGrid`, the `--hits` overlay): the same walk as a click, over every integer point. On scenes with
// every kind of hit area, the grid agrees with `hitTest` at every point, and its pad flag with a walk with pads off,
// so its enumeration of points near each box drops nothing; and pinned expectations hold the shared tests
// themselves. The grid's timing checks are in walk.timing.test.ts.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { Drawing, DrawTools } from "../../../src/core/tea.js";
import type { TextMeasurer } from "../../../src/core/text/measure.js";
import { openTextMeasurer } from "../../../src/device/open.js";
import { hitGrid, hitTest } from "../../../src/scene/hit/walk.js";
import type { Scene } from "../../../src/scene/nodes.js";
import { SceneRecorder } from "../../../src/scene/recorder/view.js";

let text: TextMeasurer | undefined;
before(async () => {
  text = await openTextMeasurer();
});

const SIZE = { width: 120, height: 90 };

function record(draw: (d: DrawTools) => Drawing, size?: { width: number; height: number }): Scene {
  if (text === undefined) throw new Error("no text measurer");
  return new SceneRecorder(size ?? SIZE, { text }).record(draw).scene;
}

/** Each scene takes its pads through `p`: recorded again with `p` giving 0, a click on it is the walk's unpadded pass alone. */
type Pad = (n: number) => number;
const SCENES: Record<string, (d: DrawTools, p: Pad) => Drawing> = {
  "rotated at": (d, p) => d.group({ rotate: 0.6 * (180 / Math.PI), translate: [60, 10], name: "turned" }, [d.rect(0, 0, 40, 12, { fill: "#888", name: "bar" }), d.circle(30, 40, 9, { fill: "#888", name: "dot", hitPad: p(3) })]),
  "group clip and d.clip": (d, p) => [
    d.group({ clip: [[[10, 10], [70, 10], [40, 70]]], name: "tri" }, d.rect(0, 0, 120, 90, { fill: "#888", name: "under-tri" })),
    d.clip(Array.from({ length: 24 }, (_, k): [number, number] => [90 + 20 * Math.cos(k / 3.82), 45 + 20 * Math.sin(k / 3.82)]), [d.rect(60, 0, 60, 20, { fill: "#888", name: "in-circle" }), d.rect(85, 40, 10, 10, { fill: "#888", name: "small", hitPad: p(4) })]),
  ],
  "text and a dashed stroke with hitPad": (d, p) => [
    d.text("Hit me", { x: 8, y: 6 }, { fontSize: 14, name: "label", hitPad: p(2) }),
    d.path([["M", 10, 60], ["L", 110, 40], ["L", 100, 80]], { stroke: "#000", strokeWidth: 2, strokeDasharray: [6, 5], name: "dashes", hitPad: p(2) }),
  ],
  "a ring with a hole": (d) => d.path([["M", 20, 10], ["L", 100, 10], ["L", 100, 80], ["L", 20, 80], ["Z"], ["M", 40, 30], ["L", 40, 60], ["L", 80, 60], ["L", 80, 30], ["Z"]], { fill: "#888", stroke: "#000", strokeWidth: 3, name: "ring" }),
  "a brushed stroke under a non-uniform scale": (d, p) => d.group({ scale: [2.5, 0.5] }, d.curve([[5, 20], [20, 150], [40, 40]], false, { stroke: "#000", strokeWidth: 6, brush: "ink", name: "brushed", hitPad: p(2) })),
  "a placed symbol with a named background, a pixels placement": (d, p) => {
    const card = d.symbol({ key: "card", width: 40, height: 30 }, () => [d.group({ translate: [5, 5], name: "card-ground" }, d.background("#eee")), d.circle(20, 15, 6, { fill: "#888", name: "pip" })]);
    const dots = d.pixels({ key: "dots", width: 10, height: 10 }, () => {});
    return [d.use(card, 10, 10, { name: "card" }), d.use(card, 60, 40, { name: "card-2", hitPad: p(3) }), d.use(dots, 100, 5, { name: "dots", hitPad: p(2) })];
  },
  "erasing, unnamed over named, nested names": (d, p) => [
    d.group({ name: "outer" }, d.group({ name: "inner", isolate: true }, d.rect(10, 10, 60, 60, { fill: "#888", name: "leaf" }))),
    d.rect(20, 20, 20, 20, { fill: "#fff" }),
    d.rect(30, 30, 20, 20, { fill: "#fff", erase: true, name: "rubber" }),
    d.circle(90, 60, 15, { stroke: "#000", strokeWidth: 4, name: "hoop", hitPad: p(5) }),
  ],
};

for (const [what, draw] of Object.entries(SCENES)) {
  test(`${what}: the grid agrees with a click at every point, and its pad flag with a walk with pads off`, () => {
    const scene = record((d) => draw(d, (n) => n));
    const bare = record((d) => draw(d, () => 0));
    const { hits, padded } = hitGrid(scene, SIZE);
    const wrong: string[] = [];
    let named = 0;
    let pads = 0;
    for (let y = 0; y < SIZE.height; y++) {
      for (let x = 0; x < SIZE.width; x++) {
        const i = y * SIZE.width + x;
        const click = hitTest(scene, [x, y]);
        const got = hits[i]?.targets ?? [];
        const pad = click.target !== undefined && hitTest(bare, [x, y]).target === undefined;
        if (got.join("/") !== click.targets.join("/") || (padded[i] === 1) !== pad) wrong.push(`(${x}, ${y}): grid ${got.join("/")}${padded[i] === 1 ? " padded" : ""}, click ${click.targets.join("/")}${pad ? " padded" : ""}`);
        if (got.length > 0) named++;
        if (pad) pads++;
      }
    }
    assert.deepEqual(wrong.slice(0, 8), []);
    assert.ok(named > 200, `${named} named points`);
    if (/hitPad|placed|nested|clip|rotated|brushed/u.test(what)) assert.ok(pads > 10, `${pads} padded points`);
  });
}

const gridAt = (scene: Scene, size: { width: number; height: number }) => {
  const g = hitGrid(scene, size);
  return (x: number, y: number): { target: string | undefined; padded: boolean } => ({ target: g.hits[y * Math.ceil(size.width) + x]?.target, padded: g.padded[y * Math.ceil(size.width) + x] === 1 });
};

test("pinned: a pad under a non-uniform scale is canvas pixels, a sub-pixel rect shows at its point, a translated background and an edge at x = 1", () => {
  const scaled = gridAt(record((d) => d.group({ scale: [0.25, 1] }, d.rect(40, 10, 4, 20, { fill: "#888", name: "thin", hitPad: 2 }))), SIZE);
  assert.deepEqual([scaled(12, 20), scaled(13, 20), scaled(14, 20)], [{ target: "thin", padded: true }, { target: "thin", padded: true }, { target: undefined, padded: false }]);
  assert.deepEqual(scaled(10, 20), { target: "thin", padded: false });
  const tiny = gridAt(record((d) => d.rect(9.9, 9.9, 0.2, 0.2, { fill: "#888", name: "tiny" })), SIZE);
  assert.equal(tiny(10, 10).target, "tiny");
  const ground = gridAt(record((d) => d.use(d.symbol({ key: "card", width: 50, height: 50 }, () => d.group({ translate: [200, 100], name: "card-ground" }, d.background("#eee"))), 10, 10), { width: 300, height: 200 }), { width: 300, height: 200 });
  assert.deepEqual([ground(30, 30).target, ground(215, 115).target], ["card-ground", undefined]);
  const edge = gridAt(record((d) => d.group({ translate: [-0.7, 0] }, d.group({ scale: [0.1, 1] }, d.rect(17, 10, 100, 20, { fill: "#888", name: "edge" })))), SIZE);
  assert.equal(edge(1, 20).target, hitTest(record((d) => d.group({ translate: [-0.7, 0] }, d.group({ scale: [0.1, 1] }, d.rect(17, 10, 100, 20, { fill: "#888", name: "edge" })))), [1, 20]).target);
  assert.equal(edge(2, 20).target, "edge");
  // Ill-conditioned scopes: a near-singular matrix, and translations that cancel at 1e18. The grid tests every point there.
  const big = { width: 200, height: 200 };
  for (const draw of [(d: DrawTools): Drawing => d.group({ matrix: [1, 1, 1, 1 + Number.EPSILON, 0, 0] }, d.rect(128, 0, 1, 1, { fill: "#888", name: "skewed" })), (d: DrawTools): Drawing => d.group({ translate: [1e18, 0] }, d.group({ translate: [-1e18, 0] }, d.rect(150, 150, 20, 20, { fill: "#888", name: "far" })))]) {
    const scene = record(draw, big);
    const grid = gridAt(scene, big);
    for (const [x, y] of [[160, 160], [155, 165], [10, 10]] as const) assert.equal(grid(x, y).target, hitTest(scene, [x, y]).target, `(${x}, ${y})`);
  }
});
