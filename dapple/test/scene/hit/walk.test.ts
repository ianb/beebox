// The hit walk (plan:dapple-layout-text-hits.subplan, chunk B1) on
// recorded scenes: topmost first, unnamed drawings never block, names nest
// innermost first, and each hit area is what the renderer draws (fills by
// nonzero winding, plain strokes by their stroke rings, brushed strokes by a
// strokeWidth / 2 band). No box rejection: a hit area outside any declared or
// estimated box is still found.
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

function scene(draw: (d: DrawTools) => Drawing): Scene {
  if (text === undefined) throw new Error("no text measurer");
  return new SceneRecorder({ width: 300, height: 200 }, { text }).record(draw).scene;
}

/** The targets at each point, as one list per point. */
function targetsAt(s: Scene, points: readonly (readonly [number, number])[]): string[][] {
  return points.map((p) => {
    const hit = hitTest(s, p);
    assert.equal(hit.target, hit.targets[0], "target is the first of targets");
    return [...hit.targets];
  });
}

test("none drops paint and its hits, while transparent keeps the painted area hittable", () => {
  const s = scene((d) => [
    d.circle(40, 40, 20, { fill: "none", stroke: "red", strokeWidth: 4, name: "rim" }),
    d.circle(100, 40, 20, { fill: "transparent", stroke: "none", strokeWidth: 10, name: "disc" }),
    d.line(140, 40, 180, 40, { stroke: "none", brush: "ink", strokeWidth: 10, name: "ink" }),
    d.text("Hello", { x: 200, y: 30 }, { fill: "none", name: "text" }),
  ]);
  assert.deepEqual(targetsAt(s, [[40, 40], [60, 40], [100, 40], [123, 40], [160, 40], [203, 34]]), [[], ["rim"], ["disc"], [], [], []]);
});

const FILL = { fill: "#888" } as const;

test("the topmost of two overlapping named circles wins; outside both, nothing", () => {
  const s = scene((d) => [d.circle(100, 100, 30, { ...FILL, name: "under" }), d.circle(120, 100, 30, { ...FILL, name: "over" })]);
  assert.deepEqual(targetsAt(s, [[110, 100], [75, 100], [145, 100], [10, 10]]), [["over"], ["under"], ["over"], []]);
});

test("an unnamed label drawn over a named pan does not block it", () => {
  const s = scene((d) => [d.rect(50, 50, 100, 40, { ...FILL, name: "pan" }), d.rect(60, 60, 80, 20, { fill: "#fff" }), d.text("Left", { x: 100, y: 70 }, { align: "center", valign: "middle" })]);
  assert.deepEqual(targetsAt(s, [[100, 70]]), [["pan"]]);
});

test("targets: a named shape inside a named at, innermost first; the at's own hit areas are its children's", () => {
  const s = scene((d) => d.group({ translate: [100, 100], name: "pan" }, [d.rect(-50, 0, 100, 10, FILL), d.circle(0, -10, 8, { ...FILL, name: "weight-7" })]));
  assert.deepEqual(targetsAt(s, [[100, 90], [60, 105], [100, 50]]), [["weight-7", "pan"], ["pan"], []]);
});

test("a ring: a stroke-only circle misses in its hole and hits with a transparent fill", () => {
  const ring = scene((d) => d.circle(100, 100, 40, { stroke: "#000", strokeWidth: 4, name: "ring" }));
  assert.deepEqual(targetsAt(ring, [[100, 100], [141, 100], [137, 100], [143, 100]]), [[], ["ring"], [], []]);
  const pad = scene((d) => d.circle(100, 100, 40, { fill: "transparent", stroke: "#000", strokeWidth: 4, name: "ring" }));
  assert.deepEqual(targetsAt(pad, [[100, 100]]), [["ring"]]);
});

test("a plain stroke: a band of weight / 2, its caps as drawn, and nothing in a dash gap", () => {
  const line = (style: object) => scene((d) => d.line(50, 100, 150, 100, { stroke: "#000", strokeWidth: 10, ...style, name: "l" }));
  assert.deepEqual(targetsAt(line({}), [[100, 104.9], [100, 95.1], [100, 105.5], [48, 100]]), [["l"], ["l"], [], []], "butt caps end at the points");
  assert.deepEqual(targetsAt(line({ strokeLinecap: "round" }), [[46, 100], [44, 100]]), [["l"], []]);
  assert.deepEqual(targetsAt(line({ strokeDasharray: [10, 10] }), [[55, 100], [65, 100], [75, 100]]), [["l"], [], ["l"]]);
  // A dash offset of 5 moves the pattern back 5 along the line: the gap is now 55..65.
  assert.deepEqual(targetsAt(line({ strokeDasharray: [10, 10], strokeDashoffset: 5 }), [[52, 100], [60, 100], [70, 100]]), [["l"], [], ["l"]]);
});

test("a brushed stroke: a band of weight / 2 either side of its path", () => {
  const s = scene((d) => d.line(50, 100, 150, 100, { stroke: "#000", strokeWidth: 10, brush: "ink", name: "b" }));
  assert.deepEqual(targetsAt(s, [[100, 104.9], [100, 105.5], [100, 100]]), [["b"], [], ["b"]]);
  // Under scale [4, 1] the renderer draws the tip round, 10 × √4 = 20 across: 8 below the path on the canvas is inside.
  const wide = scene((d) => d.group({ scale: [4, 1] }, d.line(10, 50, 60, 50, { stroke: "#000", strokeWidth: 10, brush: "ink", name: "w" })));
  assert.deepEqual(targetsAt(wide, [[100, 58], [100, 61]]), [["w"], []]);
});

test("fills use nonzero winding: the middle of a five-point star is inside", () => {
  const star = [0, 1, 2, 3, 4].map((i): [number, number] => {
    const a = -Math.PI / 2 + (i * 4 * Math.PI) / 5;
    return [100 + 50 * Math.cos(a), 100 + 50 * Math.sin(a)];
  });
  assert.deepEqual(targetsAt(scene((d) => d.polygon(star, { ...FILL, name: "star" })), [[100, 100], [100, 52], [10, 10]]), [["star"], ["star"], []]);
});

test("clips cut hit areas: a clip scope and a group's clip option", () => {
  const box: [number, number][] = [[0, 0], [100, 0], [100, 100], [0, 100]];
  const clipped = scene((d) => d.clip(box, d.rect(0, 0, 300, 200, { ...FILL, name: "big" })));
  assert.deepEqual(targetsAt(clipped, [[50, 50], [150, 50]]), [["big"], []]);
  const grouped = scene((d) => d.group({ name: "g", clip: box, isolate: true }, d.rect(0, 0, 300, 200, FILL)));
  assert.deepEqual(targetsAt(grouped, [[50, 50], [150, 50]]), [["g"], []]);
});

test("a rotated at: the point is tested in the shape's own coordinates", () => {
  // A 100 × 10 bar about its center, turned a quarter: it now runs down from y 50 to 150.
  const s = scene((d) => d.group({ translate: [100, 100], rotate: 90 }, d.rect(-50, -5, 100, 10, { ...FILL, name: "bar" })));
  assert.deepEqual(targetsAt(s, [[100, 140], [140, 100]]), [["bar"], []]);
});

test("a name inside a symbol placed twice returns the placement it is in", () => {
  const s = scene((d) => {
    const knob = d.symbol({ key: "knob", width: 20, height: 20 }, () => d.circle(10, 10, 8, { ...FILL, name: "knob" }));
    return [d.use(knob, 20, 20, { name: "slot-a" }), d.use(knob, 120, 20, { name: "slot-b" })];
  });
  assert.deepEqual(targetsAt(s, [[30, 30], [130, 30], [80, 30]]), [["knob", "slot-a"], ["knob", "slot-b"], []]);
});

test("a non-invertible at hits nothing", () => {
  const s = scene((d) => d.group({ scale: 0, name: "flat" }, d.rect(-500, -500, 1000, 1000, { ...FILL, name: "r" })));
  assert.deepEqual(targetsAt(s, [[0, 0], [100, 100]]), [[], []]);
});

test("erase shapes and mask artwork are not hit areas", () => {
  const erased = scene((d) => [d.rect(0, 0, 100, 100, { ...FILL, name: "under" }), d.rect(0, 0, 100, 100, { ...FILL, erase: true, name: "rubber" })]);
  assert.deepEqual(targetsAt(erased, [[50, 50]]), [["under"]]);
  const masked = scene((d) => d.mask(d.rect(0, 0, 300, 200, { ...FILL, name: "art" }), d.rect(0, 0, 100, 100, { ...FILL, name: "body" })));
  assert.deepEqual(targetsAt(masked, [[50, 50], [150, 50]]), [["body"], []]);
});

test("text by its box, a background by the canvas, a pixels placement by its box", () => {
  const s = scene((d) => {
    const dots = d.pixels({ key: "dots", width: 10, height: 10 }, () => {});
    return [d.group({ name: "ground" }, d.background("#eee")), d.text("Reset", { x: 20, y: 20 }, { fontSize: 20, name: "reset" }), d.use(dots, 200, 100, { name: "dots" })];
  });
  assert.deepEqual(targetsAt(s, [[25, 30], [205, 105], [250, 150], [-5, 10]]), [["reset"], ["dots"], ["ground"], []]);
});

test("no box rejection: a symbol body outside its box, a background under at in a symbol, a tall text line box", () => {
  const outside = scene((d) => d.use(d.symbol({ key: "spill", width: 20, height: 20 }, () => d.circle(60, 60, 5, { ...FILL, name: "spill" })), 100, 100));
  assert.deepEqual(targetsAt(outside, [[160, 160]]), [["spill"]]);
  // The renderer fills a body's background over the symbol's box, whatever `at` it is under.
  const ground = scene((d) => d.use(d.symbol({ key: "card", width: 50, height: 50 }, () => d.group({ translate: [200, 100], name: "card-ground" }, d.background("#eee"))), 10, 10));
  assert.deepEqual(targetsAt(ground, [[30, 30], [215, 115]]), [["card-ground"], []]);
  let mid: [number, number] = [0, 0];
  const tall = scene((d) => {
    const t = d.text("one two", { x: 10, y: 10, w: 30 }, { fontSize: 10, lineHeight: 4, name: "tall" });
    const b = d.bounds(t);
    if (b !== null) mid = [b.x + b.w / 2, b.y + b.h / 2];
    return t;
  });
  assert.ok(mid[1] > 30, `the line box reaches well below the first line: ${mid[1]}`);
  assert.deepEqual(targetsAt(tall, [mid]), [["tall"]]);
});

test("masks cut hits and padding by artwork geometry, opacity alone preserves buttons", () => {
  const s = scene((d) => {
    const button = (): Drawing => d.rect(0, 0, 40, 10, { ...FILL, name: "button", hitPad: 4 });
    return [
      d.group({ opacity: 0 }, d.rect(0, 0, 40, 10, { ...FILL, name: "under" })),
      d.group({ translate: [5, 0] }, d.mask(d.rect(0, 0, 10, 10, { ...FILL, hitPad: 10 }), button())),
      d.mask(d.group({ opacity: 0 }, button()), button()),
      d.mask([], button()),
    ];
  });
  assert.deepEqual(targetsAt(s, [[1, 2], [8, 2], [18, 2], [41, 2]]), [["under"], ["button"], ["under"], []]);
  const grid = hitGrid(s, { width: 50, height: 12 });
  for (let x = 0; x < 50; x++) assert.equal(grid.hits[100 + x]?.target, hitTest(s, [x, 2]).target);
});

test("nested named groups report each name once through transforms, isolation, hit padding and a local clip", () => {
  const s = scene((d) => {
    const outer = { name: "map", translate: [20, 10], scale: 2 } as const;
    const inner = { name: "pin", translate: [10, 5], opacity: 0.5, clip: "M0 0H10V10H0Z", hitPad: 3 } as const;
    assert.deepEqual(d.toCanvas([3, 4], [outer, inner]), [46, 28]);
    return d.group(outer, d.group(inner, d.rect(2, 0, 12, 10, { ...FILL, name: "flag" })));
  });
  const names = ["flag", "pin", "map"];
  assert.deepEqual(targetsAt(s, [[46, 28], [42, 28], [40, 28], [62, 28]]), [names, names, [], []]);
});

test("an eraser targets the current drawing surface and contributes no hit area", () => {
  for (const isolate of [false, true]) {
    const s = scene((d) => [
      d.rect(0, 0, 80, 80, { ...FILL, name: "earlier" }),
      d.group({ translate: [10, 10], name: "cut", isolate }, d.circle(5, 5, 4, { ...FILL, erase: true, name: "eraser" })),
    ]);
    const at = s.children[1];
    assert.ok(at?.kind === "at");
    assert.equal(at.children[0]?.kind, isolate ? "group" : "shape");
    assert.deepEqual(targetsAt(s, [[15, 15]]), [["earlier"]]);
  }
});
