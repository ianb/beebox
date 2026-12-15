// Rows and columns (plan:dapple-layout-text-hits.subplan, chunk A2):
// `d.row` and `d.column` place each child by its layout box, `gap` apart, and
// return one `at` node holding a translating `at` per child. Each test reads
// where every child landed from the recorded scene.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { SketchUsageError } from "../../src/core/errors.js";
import type { Bounds, Drawing, DrawTools } from "../../src/core/tea.js";
import type { TextMeasurer } from "../../src/core/text/measure.js";
import { openTextMeasurer } from "../../src/device/open.js";
import type { SceneNode } from "../../src/scene/nodes.js";
import { layoutBox } from "../../src/scene/layout-box.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";

let text: TextMeasurer | undefined;
before(async () => {
  text = await openTextMeasurer();
});

const INK = { fill: "#000" } as const;

/** The one node `draw` returns. */
function recorded(draw: (d: DrawTools) => Drawing): SceneNode {
  if (text === undefined) throw new Error("no text measurer");
  const { scene } = new SceneRecorder({ width: 300, height: 200 }, { text }).record(draw);
  const [node] = scene.children;
  assert.ok(node !== undefined && scene.children.length === 1, "one node");
  return node;
}

/** Each child of a flow's `at` node: its layout box where the flow put it (null for one that takes no place). */
function placed(draw: (d: DrawTools) => Drawing): (Bounds | null)[] {
  const flow = recorded(draw);
  assert.ok(flow.kind === "at", "a flow is an at node");
  return flow.children.map((c) => layoutBox([c]));
}

/** `[x, y, w, h]` of each box, rounded to 1e-6. */
const xywh = (boxes: readonly (Bounds | null)[]): (number[] | null)[] => boxes.map((b) => (b === null ? null : [b.x, b.y, b.w, b.h].map((n) => Math.round(n * 1e6) / 1e6)));

const bars = (d: DrawTools): Drawing => [d.rect(0, 0, 10, 10, INK), d.rect(0, 0, 10, 20, INK), d.rect(0, 0, 10, 30, INK)];

test("row: valign top, middle and bottom line each child up at y", () => {
  assert.deepEqual(xywh(placed((d) => d.row({ y: 50, gap: 5 }, bars(d)))), [[0, 50, 10, 10], [15, 50, 10, 20], [30, 50, 10, 30]]);
  assert.deepEqual(xywh(placed((d) => d.row({ y: 50, gap: 5, valign: "middle" }, bars(d)))), [[0, 45, 10, 10], [15, 40, 10, 20], [30, 35, 10, 30]]);
  assert.deepEqual(xywh(placed((d) => d.row({ y: 50, gap: 5, valign: "bottom" }, bars(d)))), [[0, 40, 10, 10], [15, 30, 10, 20], [30, 20, 10, 30]]);
});

test("row: align left, center and right place the whole row about x", () => {
  const lefts = (align: "left" | "center" | "right"): (number | undefined)[] => placed((d) => d.row({ x: 100, gap: 5, align }, bars(d))).map((b) => b?.x);
  assert.deepEqual(lefts("left"), [100, 115, 130]);
  assert.deepEqual(lefts("center"), [80, 95, 110]);
  assert.deepEqual(lefts("right"), [60, 75, 90]);
});

test("row: valign baseline puts each text's baseline on y, and a box with no baseline by its bottom", () => {
  const boxes = placed((d) => d.row({ y: 80, gap: 4, valign: "baseline" }, [
    d.text("Small", { x: 0, y: 0 }, { fontSize: 12 }),
    d.text("Big", { x: 0, y: 0 }, { fontSize: 32, valign: "middle" }),
    d.rect(0, 0, 8, 8, INK),
  ]));
  assert.equal(boxes[0]?.baseline, 80);
  assert.equal(boxes[1]?.baseline, 80);
  assert.equal(boxes[2]?.baseline, null);
  assert.equal((boxes[2]?.y ?? 0) + (boxes[2]?.h ?? 0), 80);
});

test("column: align lines each child up at x; valign places the whole column about y", () => {
  const wide = (d: DrawTools): Drawing => [d.rect(0, 0, 10, 10, INK), d.rect(0, 0, 30, 10, INK)];
  assert.deepEqual(xywh(placed((d) => d.column({ x: 50, y: 0, gap: 2 }, wide(d)))), [[50, 0, 10, 10], [50, 12, 30, 10]]);
  assert.deepEqual(xywh(placed((d) => d.column({ x: 50, gap: 2, align: "center" }, wide(d)))), [[45, 0, 10, 10], [35, 12, 30, 10]]);
  assert.deepEqual(xywh(placed((d) => d.column({ x: 50, gap: 2, align: "right" }, wide(d)))), [[40, 0, 10, 10], [20, 12, 30, 10]]);
  assert.deepEqual(xywh(placed((d) => d.column({ y: 100, gap: 2, valign: "middle" }, wide(d)))), [[0, 89, 10, 10], [0, 101, 30, 10]]);
  assert.deepEqual(xywh(placed((d) => d.column({ y: 100, gap: 2, valign: "bottom" }, wide(d)))), [[0, 78, 10, 10], [0, 90, 30, 10]]);
});

test("a child drawn away from its origin lands where one at its origin does", () => {
  assert.deepEqual(xywh(placed((d) => d.row({ x: 10, y: 10 }, [d.rect(240, 80, 10, 10, INK), d.rect(0, 0, 10, 10, INK)]))), [[10, 10, 10, 10], [20, 10, 10, 10]]);
});

test("children that draw nothing a layout can place take no room and no gap, and stay in the drawing", () => {
  const flow = recorded((d) => d.row({ gap: 5 }, [d.rect(0, 0, 10, 10, INK), null, d.light({ kind: "point", at: [0, 0] }), d.group({}, []), d.rect(0, 0, 10, 10, INK)]));
  assert.ok(flow.kind === "at");
  assert.deepEqual(flow.children.map((c) => c.kind), ["at", "light", "at", "at"]);
  assert.deepEqual(xywh(flow.children.map((c) => layoutBox([c]))), [[0, 0, 10, 10], null, null, [15, 0, 10, 10]]);
  // An empty polygon has the empty box (infinite corners): without the null it would give its siblings NaN translations.
  assert.deepEqual(xywh(placed((d) => d.row({ gap: 5 }, [d.polygon([], INK), d.rect(0, 0, 10, 10, INK)]))), [null, [0, 0, 10, 10]]);
});

test("nested: a row in a row is one item, and a column's baseline is its first child's", () => {
  assert.deepEqual(xywh(placed((d) => d.row({ gap: 10 }, [d.row({ gap: 1 }, bars(d)), d.rect(0, 0, 5, 5, INK)]))), [[0, 0, 32, 30], [42, 0, 5, 5]]);
  const boxes = placed((d) => d.row({ y: 60, valign: "baseline" }, [
    d.text("a", { x: 0, y: 0 }, { fontSize: 14 }),
    d.column({ gap: 3 }, [d.text("top", { x: 0, y: 0 }, { fontSize: 20 }), d.text("under", { x: 0, y: 0 }, { fontSize: 20 })]),
  ]));
  assert.equal(boxes[0]?.baseline, 60);
  assert.equal(boxes[1]?.baseline, 60, "the column's first text sits on the row's baseline");
});

test("a component that returns two shapes is two items, or one when wrapped in d.group({}, …)", () => {
  const arrow = (d: DrawTools): Drawing => [d.line(0, 0, 30, 0, { stroke: "#000", strokeWidth: 2 }), d.polygon([[30, -4], [36, 0], [30, 4]], INK)];
  assert.equal(placed((d) => d.row({ gap: 10 }, [d.rect(0, 0, 5, 5, INK), arrow(d)])).length, 3, "unwrapped, the line and the head are two items with a gap between");
  const wrapped = placed((d) => d.row({ gap: 10 }, [d.rect(0, 0, 5, 5, INK), d.group({}, arrow(d))]));
  assert.deepEqual(xywh(wrapped), [[0, 0, 5, 5], [15, 0, 37, 8]], "the line's box starts half its weight left of 0");
});

test("flow options: unknown keys, bad numbers and alignments are refused naming the call and key", () => {
  const usage = (re: RegExp) => (e: unknown): boolean => e instanceof SketchUsageError && re.test(e.message);
  // Options as a sketch can pass them through a variable, past the types.
  const flow = (call: "row" | "column", options: object) => (d: DrawTools): Drawing => {
    Reflect.apply(d[call], d, [options, []]);
    return null;
  };
  const bad: [(d: DrawTools) => Drawing, RegExp][] = [
    [flow("row", { hit: true }), /row: unknown option "hit" \(x, y, gap, align, valign, name, hitPad\); there is no hit flag: every name is a target/],
    [flow("column", { gap: Number.NaN }), /column: option gap must be a finite number/],
    [flow("row", { align: "middle" }), /row: option align must be left, center, right/],
    [flow("column", { valign: "baseline" }), /column: option valign must be top, middle, bottom .*baseline is its first child's/],
  ];
  for (const [draw, re] of bad) assert.throws(() => recorded(draw), usage(re));
});

test("bounds and flows use the group's local clip before its transform", () => {
  const pair = (d: DrawTools): Drawing => {
    const clipped = d.group({ translate: [30, 40], scale: 2, clip: "M2 3H7V9H2Z", effects: { blur: 3 } }, d.rect(0, 0, 20, 20, INK));
    assert.deepEqual(d.bounds(clipped), { x: 34, y: 46, w: 10, h: 12, baseline: null });
    return [clipped, d.group({ scale: 3 }, d.rect(10, 10, 2, 2, INK))];
  };
  assert.deepEqual(xywh(placed((d) => d.row({ gap: 2 }, pair(d)))), [[0, 0, 10, 12], [12, 0, 6, 6]]);
  assert.deepEqual(xywh(placed((d) => d.column({ gap: 2 }, pair(d)))), [[0, 0, 10, 12], [0, 14, 6, 6]]);
});
