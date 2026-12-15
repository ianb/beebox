// Layout boxes (plan:dapple-layout-text-hits.subplan, chunk A1): `d.bounds`
// measures any drawing in the coordinates where it is returned. Text is its
// `textBounds` rectangle with its first baseline; a shape is its geometry plus
// half its stroke; a placement is its declared box. Measuring does not count
// as returning, and a node from an earlier draw is refused.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { SketchUsageError } from "../../src/core/errors.js";
import type { Bounds, DrawingNode, TextOptions, DrawTools } from "../../src/core/tea.js";
import type { TextMeasurer } from "../../src/core/text/measure.js";
import { openTextMeasurer } from "../../src/device/open.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";

let text: TextMeasurer | undefined;
before(async () => {
  text = await openTextMeasurer();
});

function recorder(audit?: boolean): SceneRecorder {
  if (text === undefined) throw new Error("no text measurer");
  return new SceneRecorder({ width: 300, height: 200 }, { text, audit: audit === true });
}

/** What `measure` returns inside one `draw`. */
function measured<T>(measure: (d: DrawTools) => T): T {
  let got: T | undefined;
  recorder().record((d) => {
    got = measure(d);
    return null;
  });
  if (got === undefined) throw new Error("draw did not run");
  return got;
}

function near(got: Bounds | null, want: { x: number; y: number; w: number; h: number; tol?: number }): void {
  assert.ok(got !== null, "a box");
  const t = want.tol ?? 1e-9;
  for (const k of ["x", "y", "w", "h"] as const) assert.ok(Math.abs(got[k] - want[k]) <= t, `${k}: got ${got[k]}, want ${want[k]} (${JSON.stringify(got)})`);
}

const STROKE = { stroke: "#000", strokeWidth: 4 } as const;

test("text: d.bounds is textBounds' rectangle, for one line, a wrapped box and fit", () => {
  const cases: [string, { x: number; y: number; w?: number; h?: number }, TextOptions][] = [
    ["Hello", { x: 40, y: 30 }, { fontSize: 18, align: "center", valign: "middle" }],
    ["one two three four five", { x: 10, y: 10, w: 60 }, { fontSize: 14 }],
    ["a long label that must shrink", { x: 10, y: 10, w: 80, h: 20 }, { fontSize: 20, fit: true }],
  ];
  for (const [s, box, o] of cases) {
    const [b, t] = measured((d) => [d.bounds(d.text(s, box, o)), d.textBounds(s, box, o)] as const);
    near(b, t);
  }
});

test("text baseline: on y with valign baseline, below the top otherwise", () => {
  const [onY, top] = measured((d) => [d.bounds(d.text("Hg", { x: 0, y: 50 }, { fontSize: 24, valign: "baseline" })), d.bounds(d.text("Hg", { x: 0, y: 50 }, { fontSize: 24 }))]);
  assert.equal(onY?.baseline, 50);
  const b = top?.baseline ?? Number.NaN;
  assert.ok(b > 50 + 12 && b < 50 + 24, `a 24px baseline below the top at 50: ${b}`);
  const boxed = measured((d) => d.bounds(d.text("one two three", { x: 0, y: 0, w: 40 }, { fontSize: 12, valign: "baseline" })));
  assert.equal(boxed?.baseline, 0, "boxed text on the baseline puts the first line's baseline on y");
});

test("a stroked rect grows by half its weight; a fill-only one does not", () => {
  const [stroked, filled] = measured((d) => [d.bounds(d.rect(10, 20, 30, 40, STROKE)), d.bounds(d.rect(10, 20, 30, 40, { fill: "#000" }))]);
  near(stroked, { x: 8, y: 18, w: 34, h: 44 });
  near(filled, { x: 10, y: 20, w: 30, h: 40 });
  assert.equal(filled?.baseline, null);
});

test("an ellipse under a rotated at is the box around the rotated box's corners, without a baseline", () => {
  const got = measured((d) => d.bounds(d.group({ translate: [100, 100], rotate: 45 }, d.ellipse(0, 0, 20, 10, { fill: "#000" }))));
  const half = (30 * Math.SQRT2) / 2;
  near(got, { x: 100 - half, y: 100 - half, w: 2 * half, h: 2 * half });
  assert.equal(got?.baseline, null);
  const turned = measured((d) => d.bounds(d.group({ rotate: 0.3 * (180 / Math.PI) }, d.text("A", { x: 0, y: 0 }))));
  assert.equal(turned?.baseline, null, "a rotation drops the baseline");
  const moved = measured((d) => [d.bounds(d.text("A", { x: 0, y: 0 })), d.bounds(d.group({ translate: [5, 7], scale: 2 }, d.text("A", { x: 0, y: 0 })))] as const);
  assert.equal(moved[1]?.baseline, 7 + 2 * (moved[0]?.baseline ?? Number.NaN), "a translate and scale move the baseline");
});

test("a path with a bezier is bounded by its curve, not its control points", () => {
  const got = measured((d) => d.bounds(d.path([["M", 0, 0], ["C", 0, 100, 100, 100, 100, 0]], { fill: "#000" })));
  // The curve peaks at y = 75 (3/4 of the control height) at t = 0.5.
  near(got, { x: 0, y: 0, w: 100, h: 75, tol: 0.1 });
});

test("a use is its symbol's declared box; a background, a light and an erase shape add nothing", () => {
  const got = measured((d) => {
    const pic = d.symbol({ key: "p", width: 30, height: 20 }, () => d.rect(-50, -50, 500, 500, { fill: "#000" }));
    return [d.bounds(d.use(pic, 5, 6)), d.bounds([d.background("#fff"), d.light({ kind: "point", at: [0, 0] }), d.rect(0, 0, 9, 9, { fill: "#000", erase: true })])];
  });
  near(got[0] ?? null, { x: 5, y: 6, w: 30, h: 20 });
  assert.equal(got[1], null);
});

test("a clip cuts its children's box; a list is the union; nothing is null", () => {
  const [clipped, both, empty, none] = measured((d) => [
    d.bounds(d.clip([[0, 0], [10, 0], [10, 10], [0, 10]], d.rect(5, 5, 20, 20, { fill: "#000" }))),
    d.bounds([d.rect(0, 0, 10, 10, { fill: "#000" }), d.text("x", { x: 20, y: 0 }, { valign: "baseline" })]),
    d.bounds([]),
    d.bounds([null, false, undefined]),
  ]);
  near(clipped, { x: 5, y: 5, w: 5, h: 5 });
  assert.equal(both?.x, 0);
  assert.equal(both?.baseline, 0, "the list's baseline is its first text's");
  assert.equal(empty, null);
  assert.equal(none, null);
});

test("d.bounds does not count as returning: testing mode still warns of a node only measured", () => {
  const { warnings } = recorder(true).record((d) => {
    d.bounds(d.rect(0, 0, 5, 5, { fill: "#000" }));
    return null;
  });
  assert.equal(warnings.length, 1);
  assert.ok(warnings[0]?.startsWith("d.rect made a drawing that was not returned"), warnings[0]);
  const measuredThenReturned = recorder(true).record((d) => {
    const r = d.rect(0, 0, 5, 5, { fill: "#000" });
    d.bounds(r);
    return r;
  });
  assert.deepEqual(measuredThenReturned.warnings, []);
});

test("a node made in an earlier draw is refused, naming bounds", () => {
  const rec = recorder();
  let kept: DrawingNode | undefined;
  rec.record((d) => {
    kept = d.rect(0, 0, 1, 1, { fill: "#000" });
    return kept;
  });
  assert.throws(() => rec.record((d) => (d.bounds(kept ?? null), null)), (e: unknown) => e instanceof SketchUsageError && /bounds: this drawing was made in an earlier draw/.test(e.message));
});
