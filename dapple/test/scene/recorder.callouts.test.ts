import assert from "node:assert/strict";
import { test } from "node:test";
import { openTextMeasurer } from "../../src/device/open.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";
import { inRect, rectOverlap, segmentIntersection } from "../../src/core/point-tests.js";
import type { Label, LabelLayout, LabelOptions, Vec2 } from "../../src/core/tea.js";
import { TeaUtil } from "../../src/headless/tea-util.js";
import { SeededRandom } from "../../src/core/prng.js";
import * as cell from "../../src/examples/callouts/figure.js";

const text = await openTextMeasurer();
const size = { width: 900, height: 520 };
const bounds = { x: 0, y: 50, w: 900, h: 420 };
const section = { x: 190, y: 50, w: 520, h: 420 };
const labels: readonly Label[] = [
  { text: "Ash cloud", anchor: [520, 82] },
  { text: "Crater", anchor: [452, 158] },
  { text: "Lava flow", anchor: [596, 237] },
  { text: "Magma chamber", anchor: [545, 412] },
  { text: "Conduit", anchor: [449, 210] },
  { text: "Side vent", anchor: [384, 264] },
  { text: "Layers of ash and lava", anchor: [300, 300] },
  { text: "Bedrock", anchor: [262, 444] },
];

function segments(line: readonly Vec2[]): [Vec2, Vec2][] {
  const result: [Vec2, Vec2][] = [];
  for (const [i, point] of line.entries()) {
    const next = line[i + 1];
    if (next) result.push([point, next]);
  }
  return result;
}

// Check the geometry independently of the layout's diagnostics.
function check(layout: LabelLayout, options: LabelOptions) {
  assert.deepEqual(layout.problems, []);
  const b = options.bounds;
  for (const [i, p] of layout.labels.entries()) {
    const r = p.bounds;
    assert.ok(r.x > b.x && r.x + r.w < b.x + b.w && r.y > b.y && r.y + r.h < b.y + b.h);
    assert.deepEqual(p.leader.at(-1), p.anchor);
    for (const avoid of options.avoid ?? []) assert.equal(rectOverlap(r, avoid), undefined);
    for (const other of layout.labels) assert.ok(!inRect(other.anchor, r.x, r.y, r.w, r.h));
    for (const other of layout.labels.slice(0, i)) {
      assert.equal(rectOverlap(r, other.bounds), undefined);
      for (const a of segments(p.leader)) {
        for (const line of segments(other.leader)) assert.equal(segmentIntersection(...a, ...line), undefined);
      }
    }
  }
}

test("the eight diagram anchors, no manual sides or rows, clear the cross-section", () => {
  const d = new SceneRecorder(size, { text });
  const options = { bounds, avoid: [section] };
  const original = structuredClone(labels);
  const layout = d.placeLabels(labels, options);
  check(layout, options);
  assert.deepEqual(layout.labels.map(l => l.anchor), labels.map(l => l.anchor));
  assert.deepEqual(layout.labels.map(l => l.text), labels.map(l => l.text));
  assert.deepEqual(d.placeLabels(labels, options), layout);
  assert.deepEqual(labels, original);
  for (const p of layout.labels) {
    const left = p.anchor[0] < 450;
    assert.equal(p.side, left ? "left" : "right");
    assert.equal(p.leader.length, 3);
    assert.equal(p.leader[0]?.[1], p.leader[1]?.[1]);
    const edge = left ? p.bounds.x + p.bounds.w : p.bounds.x;
    assert.ok(Math.abs(edge - (left ? 182 : 718)) < 0.001);
  }
});

test("close anchors fan out in the nearer column even in a short box", () => {
  const d = new SceneRecorder(size, { text });
  const items = Array.from({ length: 4 }, (_, i): Label => ({ text: String(i), anchor: [310, 102 + i * 4] }));
  const options = { bounds: { x: 30, y: 20, w: 700, h: 135 } };
  const layout = d.placeLabels(items, options);
  check(layout, options);
  assert.ok(layout.labels.every(l => l.side === "left"));
});

test("move around a title, every anchor and a pin supplied last, with a pill and custom font", () => {
  const d = new SceneRecorder(size, { text });
  const options = { bounds, avoid: [section, { x: 0, y: 50, w: 900, h: 55 }], fontSize: 18,
    fontFamily: "serif", box: { fill: "#eee", radius: "pill" }, gap: 10, leader: "straight", marker: "arrow" } as const;
  const items = [
    { text: "One", anchor: [300, 90] },
    { text: "Two", anchor: [140, 260] },
    { text: "Three", anchor: [430, 180], side: "right" },
    { text: "Pinned", anchor: [390, 310], position: [120, 324] },
  ] as const;
  const layout = d.placeLabels(items, options);
  check(layout, options);
  assert.deepEqual(layout.labels.at(-1)?.center, [120, 324]);
  assert.equal(layout.labels[2]?.side, "right");
  for (const p of layout.labels) {
    assert.equal(p.leader.length, 2);
    const measured = d.textBounds(p.text, { x: 0, y: 0 }, { fontSize: 18, fontWeight: "bold", fontFamily: "serif", halo: "#ffffff" });
    assert.equal(p.bounds.w, measured.w + 12);
    assert.equal(p.bounds.h, measured.h + 4);
  }
  const frame = d.record(v => v.callouts(layout));
  assert.deepEqual(frame.warnings, []);
  const group = frame.scene.children[0];
  assert.ok(group?.kind === "at");
  const tips = group.children.flatMap(n => n.kind === "shape" && n.geom.kind === "poly" && n.geom.closed ? [n.geom.points[0]] : []);
  assert.deepEqual(tips, items.map(l => l.anchor));
});

test("a blocked column yields to the other side and empty input is empty", () => {
  const d = new SceneRecorder(size, { text });
  const options = { bounds, avoid: [{ x: 0, y: 50, w: 600, h: 420 }] };
  const layout = d.placeLabels([{ text: "Left", anchor: [240, 200], side: "left" }], options);
  check(layout, options);
  assert.equal(layout.labels[0]?.side, "right");
  assert.deepEqual(d.placeLabels([], options).labels, []);
});

test("pins stay put and the recorder issues the returned problems once", () => {
  const d = new SceneRecorder(size, { text });
  const items = [
    { text: "Ash cloud", anchor: [300, 120], position: [20, 120] },
    { text: "Crater", anchor: [20, 120], position: [20, 123] },
  ] as const;
  const options = { bounds, avoid: [{ x: 0, y: 90, w: 50, h: 60 }] };
  const layout = d.placeLabels(items, options);
  assert.deepEqual(layout.labels.map(l => l.center), items.map(l => l.position));
  const problems = layout.problems.join("\n");
  assert.match(problems, /label "Crater" overlaps "Ash cloud"/);
  assert.match(problems, /anchor/);
  assert.ok(problems.includes("avoid[0]"));
  assert.match(problems, /bounds/);
  const render = () => d.record(v => v.callouts(items, options));
  const frame = render();
  for (const problem of layout.problems) assert.ok(frame.warnings.some(w => w.includes(problem)));
  assert.deepEqual(render().warnings, []);
});

test("pinned crossings and automatic overflow are reported", () => {
  const d = new SceneRecorder(size, { text });
  const layout = d.placeLabels([
    { text: "A", anchor: [360, 250], position: [110, 105] },
    { text: "B", anchor: [360, 105], position: [110, 250] },
  ], { bounds });
  assert.match(layout.problems.join(" "), /leaders.*cross/);
  const tight = d.placeLabels(labels, { bounds: { x: 0, y: 0, w: 75, h: 40 } });
  assert.equal(tight.labels.length, labels.length);
  assert.match(tight.problems.join(" "), /bounds/);
});

test("update and draw share metrics, and a saved layout draws the same nodes as the shorthand", () => {
  const d = new SceneRecorder(size, { text });
  const where = { transform: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }, pixelRatio: 1, canvas: size };
  const u = new TeaUtil({ random: new SeededRandom(1), getParams: () => ({}), today: "2026-01-01",
    onHandled() {}, log() {}, warn() {}, text: { width: text.width.bind(text),
      bounds: (...[s, box, options]) => text.place(s, { box, options: options ?? {}, where }).bounds } });
  const options = { bounds, marker: "none", halo: "none" } as const;
  const layout = u.placeLabels(labels, options);
  assert.deepEqual(layout, d.placeLabels(labels, options));
  const result = d.record(v => v.callouts(layout));
  assert.deepEqual(result.scene, d.record(v => v.callouts(labels, options)).scene);
  const group = result.scene.children[0];
  assert.ok(group?.kind === "at");
  assert.equal(group.children.length, labels.length * 2);
});

test("the example returns all drawings without warnings, including nine text labels", () => {
  const result = new SceneRecorder(cell.size, { text, audit: true }).record(cell.draw);
  assert.deepEqual(result.warnings, []);
  const group = result.scene.children.at(-1);
  assert.ok(group?.kind === "at");
  assert.equal(group.children.filter(n => n.kind === "text").length, 9);
});

test("reconsider a short label that took the only slot wide enough for the next one", () => {
  const d = new SceneRecorder(size, { text });
  const options = {
    bounds: { x: 0, y: 0, w: 500, h: 120 },
    avoid: [{ x: 145, y: 0, w: 355, h: 120 }, { x: 0, y: 0, w: 82, h: 40 }, { x: 0, y: 86, w: 145, h: 34 }],
  };
  const layout = d.placeLabels([{ text: "A", anchor: [200, 70] }, { text: "Longer caption", anchor: [210, 80] }], options);
  check(layout, options);
  assert.deepEqual(layout.labels.map(p => p.text), ["A", "Longer caption"]);
});
