// The hit grid (`hitGrid`, the `--hits` overlay): the same walk as a click, over every integer point. On scenes with
// every kind of hit area, the grid agrees with `hitTest` at every point, and its pad flag with a walk with pads off,
// so its enumeration of points near each box drops nothing; and pinned expectations hold the shared tests
// themselves. The grid's timing checks are in walk.timing.test.ts.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { Drawing, View } from "../../../src/core/tea.js";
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

function record(draw: (v: View) => Drawing, size?: { width: number; height: number }): Scene {
  if (text === undefined) throw new Error("no text measurer");
  return new SceneRecorder(size ?? SIZE, { text }).record(draw).scene;
}

/** Each scene takes its pads through `p`: recorded again with `p` giving 0, a click on it is the walk's unpadded pass alone. */
type Pad = (n: number) => number;
const SCENES: Record<string, (v: View, p: Pad) => Drawing> = {
  "rotated at": (v, p) => v.at({ rotate: 0.6, translate: [60, 10], name: "turned" }, [v.rect(0, 0, 40, 12, { fill: "#888", name: "bar" }), v.circle(30, 40, 9, { fill: "#888", name: "dot", hitPad: p(3) })]),
  "group clip and v.clip": (v, p) => [
    v.group({ clip: [[[10, 10], [70, 10], [40, 70]]], name: "tri" }, v.rect(0, 0, 120, 90, { fill: "#888", name: "under-tri" })),
    v.clip(Array.from({ length: 24 }, (_, k): [number, number] => [90 + 20 * Math.cos(k / 3.82), 45 + 20 * Math.sin(k / 3.82)]), [v.rect(60, 0, 60, 20, { fill: "#888", name: "in-circle" }), v.rect(85, 40, 10, 10, { fill: "#888", name: "small", hitPad: p(4) })]),
  ],
  "text and a dashed stroke with hitPad": (v, p) => [
    v.text("Hit me", { x: 8, y: 6 }, { size: 14, name: "label", hitPad: p(2) }),
    v.path([["move", 10, 60], ["line", 110, 40], ["line", 100, 80]], { stroke: "#000", weight: 2, dash: [6, 5], name: "dashes", hitPad: p(2) }),
  ],
  "a ring with a hole": (v) => v.path([["move", 20, 10], ["line", 100, 10], ["line", 100, 80], ["line", 20, 80], ["close"], ["move", 40, 30], ["line", 40, 60], ["line", 80, 60], ["line", 80, 30], ["close"]], { fill: "#888", stroke: "#000", weight: 3, name: "ring" }),
  "a brushed stroke under a non-uniform scale": (v, p) => v.at({ scale: [2.5, 0.5] }, v.curve([[5, 20], [20, 150], [40, 40]], false, { stroke: "#000", weight: 6, brush: "ink", name: "brushed", hitPad: p(2) })),
  "a placed picture with a named background, a pixels placement": (v, p) => {
    const card = v.picture({ key: "card", width: 40, height: 30 }, () => [v.at({ translate: [5, 5], name: "card-ground" }, v.background("#eee")), v.circle(20, 15, 6, { fill: "#888", name: "pip" })]);
    const dots = v.pixels({ key: "dots", width: 10, height: 10 }, () => {});
    return [v.place(card, 10, 10, { name: "card" }), v.place(card, 60, 40, { name: "card-2", hitPad: p(3) }), v.place(dots, 100, 5, { name: "dots", hitPad: p(2) })];
  },
  "erasing, unnamed over named, nested names": (v, p) => [
    v.at({ name: "outer" }, v.group({ name: "inner" }, v.rect(10, 10, 60, 60, { fill: "#888", name: "leaf" }))),
    v.rect(20, 20, 20, 20, { fill: "#fff" }),
    v.rect(30, 30, 20, 20, { fill: "#fff", erase: true, name: "rubber" }),
    v.circle(90, 60, 15, { stroke: "#000", weight: 4, name: "hoop", hitPad: p(5) }),
  ],
};

for (const [what, draw] of Object.entries(SCENES)) {
  test(`${what}: the grid agrees with a click at every point, and its pad flag with a walk with pads off`, () => {
    const scene = record((v) => draw(v, (n) => n));
    const bare = record((v) => draw(v, () => 0));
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
  const scaled = gridAt(record((v) => v.at({ scale: [0.25, 1] }, v.rect(40, 10, 4, 20, { fill: "#888", name: "thin", hitPad: 2 }))), SIZE);
  assert.deepEqual([scaled(12, 20), scaled(13, 20), scaled(14, 20)], [{ target: "thin", padded: true }, { target: "thin", padded: true }, { target: undefined, padded: false }]);
  assert.deepEqual(scaled(10, 20), { target: "thin", padded: false });
  const tiny = gridAt(record((v) => v.rect(9.9, 9.9, 0.2, 0.2, { fill: "#888", name: "tiny" })), SIZE);
  assert.equal(tiny(10, 10).target, "tiny");
  const ground = gridAt(record((v) => v.place(v.picture({ key: "card", width: 50, height: 50 }, () => v.at({ translate: [200, 100], name: "card-ground" }, v.background("#eee"))), 10, 10), { width: 300, height: 200 }), { width: 300, height: 200 });
  assert.deepEqual([ground(30, 30).target, ground(215, 115).target], ["card-ground", undefined]);
  const edge = gridAt(record((v) => v.at({ translate: [-0.7, 0] }, v.at({ scale: [0.1, 1] }, v.rect(17, 10, 100, 20, { fill: "#888", name: "edge" })))), SIZE);
  assert.equal(edge(1, 20).target, hitTest(record((v) => v.at({ translate: [-0.7, 0] }, v.at({ scale: [0.1, 1] }, v.rect(17, 10, 100, 20, { fill: "#888", name: "edge" })))), [1, 20]).target);
  assert.equal(edge(2, 20).target, "edge");
  // Ill-conditioned scopes: a near-singular matrix, and translations that cancel at 1e18. The grid tests every point there.
  const big = { width: 200, height: 200 };
  for (const draw of [(v: View): Drawing => v.at({ matrix: [1, 1, 1, 1 + Number.EPSILON, 0, 0] }, v.rect(128, 0, 1, 1, { fill: "#888", name: "skewed" })), (v: View): Drawing => v.at({ translate: [1e18, 0] }, v.at({ translate: [-1e18, 0] }, v.rect(150, 150, 20, 20, { fill: "#888", name: "far" })))]) {
    const scene = record(draw, big);
    const grid = gridAt(scene, big);
    for (const [x, y] of [[160, 160], [155, 165], [10, 10]] as const) assert.equal(grid(x, y).target, hitTest(scene, [x, y]).target, `(${x}, ${y})`);
  }
});
