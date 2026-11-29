// Stroke details on the CPU: where a dash pattern starts (dashOffset), when a corner takes a miter (miterLimit), the
// reach rules that keep a long miter's tip, and roundRect's per-corner radii.
import assert from "node:assert/strict";
import { test } from "node:test";
import { SketchUsageError } from "../../../src/core/errors.js";
import type { PathCommand, Vec2 } from "../../../src/core/paint.js";
import { inPath } from "../../../src/core/regions.js";
import type { Drawing, View } from "../../../src/core/tea.js";
import { dashPolys } from "../../../src/scene/geometry/dash.js";
import type { Poly } from "../../../src/scene/geometry/flatten.js";
import { strokeRings } from "../../../src/scene/geometry/stroke.js";
import type { ShapeStyle } from "../../../src/scene/nodes.js";
import { SceneRecorder } from "../../../src/scene/recorder/view.js";

const style = (s: Partial<ShapeStyle>): ShapeStyle => ({ fill: undefined, stroke: "#000", weight: 2, cap: "butt", join: "miter", dash: undefined, dashOffset: 0, miterLimit: 10, blend: "normal", erase: false, effects: undefined, brush: undefined, material: undefined, effectsPaper: undefined, ...s });
const line: Poly = { pts: [0, 0, 40, 0], closed: false };

test("dashOffset: a dotted [0, 8] line keeps its dot at the start for offset 0 and 8; an offset of the pattern length is offset 0", () => {
  for (const offset of [0, 8]) {
    const { dots } = dashPolys(line, { dash: [0, 8], offset });
    assert.deepEqual(dots[0]?.p, [0, 0], `offset ${offset}`);
  }
  assert.deepEqual(dashPolys(line, { dash: [6, 4], offset: 10 }), dashPolys(line, { dash: [6, 4], offset: 0 }));
  assert.deepEqual(dashPolys(line, { dash: [6, 4], offset: -10 }), dashPolys(line, { dash: [6, 4], offset: 0 }));
  // Offset 3 into [6, 4]: the first dash is the 3 left of the first entry.
  assert.deepEqual(dashPolys(line, { dash: [6, 4], offset: 3 }).pieces[0]?.pts, [0, 0, 3, 0]);
  // Offset 8 starts in the gap: the first dash starts at 2.
  assert.deepEqual(dashPolys(line, { dash: [6, 4], offset: 8 }).pieces[0]?.pts, [2, 0, 8, 0]);
});

test("dashOffset on a closed square: a dash through the seam joins only when the path starts inside a dash", () => {
  const square: Poly = { pts: [0, 0, 20, 0, 20, 20, 0, 20], closed: true };
  // Perimeter 80, pattern [12, 8]: offset 0 starts in a dash and ends in one (80 = 4 × 20, so the last dash is a whole
  // one ending at the seam and none runs on). Offset 14 starts in a gap: no join across the seam.
  const inGap = dashPolys(square, { dash: [12, 8], offset: 14 });
  const first = inGap.pieces[0]?.pts;
  assert.deepEqual(first?.slice(0, 2), [6, 0], "the first dash starts where the gap ends");
  const inDash = dashPolys(square, { dash: [12, 8], offset: 6 });
  // Starting 6 into a dash: the last dash (from 74) runs on through the seam into the first, one piece.
  assert.equal(inDash.pieces.length, 4);
  assert.deepEqual(inDash.pieces[0]?.pts.slice(0, 2), [0, 6], "the joined dash begins 74 along, on the closing side");
});

test("miterLimit: a 90° corner is mitered at √2 and bevelled at 1.41; a reversal at a huge limit takes a bevel and no NaN", () => {
  const corner: Poly = { pts: [0, 0, 10, 0, 10, 10], closed: false };
  const join = (miterLimit: number): number => strokeRings(corner, { style: style({ miterLimit }), scale: 1 }).filter((r) => r.length === 8 && r[0] === 10 && r[1] === 0).length;
  assert.equal(join(Math.SQRT2), 1, "a miter is a four-point ring at the corner");
  assert.equal(join(1.41), 0);
  const back: Poly = { pts: [0, 0, 10, 0, 0, 0], closed: false };
  const huge = strokeRings(back, { style: style({ miterLimit: 1e12 }), scale: 1 });
  assert.ok(huge.flat().every(Number.isFinite));
  assert.deepEqual(huge, strokeRings(back, { style: style({ join: "bevel" }), scale: 1 }));
});

const recorder = (): SceneRecorder => new SceneRecorder({ width: 200, height: 200 });

test("a sizeless picture holds a thin ellipse's miter tips at miterLimit 20", () => {
  let width = 0;
  recorder().record((v) => {
    const pic = v.picture({ key: "thin" }, () => v.ellipse(0, 0, 100, 0.25, { stroke: "#000", weight: 2, miterLimit: 20 }));
    width = pic.width;
    return v.place(pic, 100, 100);
  });
  // The tip's miter is about 12.6 widths long, so it reaches about 12.6 px past x = ±100; the old reach was 2 px.
  assert.ok(width > 2 * 112, `picture width ${width}`);
});

/** The commands of the one shape `draw` records. */
function commandsOf(draw: (v: View) => Drawing): readonly PathCommand[] {
  const node = recorder().record(draw).scene.children[0];
  assert.ok(node?.kind === "shape" && node.geom.kind === "path");
  return node.geom.commands;
}

test("roundRect radii: [r] is the number r; Canvas2D order; a negative size swaps the corners; overlaps scale down", () => {
  const fill = { fill: "#000" };
  assert.deepEqual(commandsOf((v) => v.roundRect(10, 10, 60, 40, [8], fill)), commandsOf((v) => v.roundRect(10, 10, 60, 40, 8, fill)));
  const cut = (commands: readonly PathCommand[], p: Vec2): boolean => !inPath(p, commands);
  // [0, 12, 0, 12]: the top-left corner is square, the top-right round.
  const tab = commandsOf((v) => v.roundRect(0, 0, 40, 40, [0, 12, 0, 12], fill));
  assert.deepEqual([cut(tab, [0.5, 0.5]), cut(tab, [39.5, 0.5])], [false, true]);
  // [8, 2, 4, 6] with a negative width: the 8 is on the top right and the 2 top left; with a negative height, the 8
  // is on the bottom left and the 2 bottom right. A quadratic corner of radius r crosses its diagonal r / 4 in.
  const flippedX = commandsOf((v) => v.roundRect(40, 0, -40, 40, [8, 2, 4, 6], fill));
  assert.deepEqual([cut(flippedX, [38.5, 1.5]), cut(flippedX, [1.5, 1.5])], [true, false]);
  const flippedY = commandsOf((v) => v.roundRect(0, 40, 40, -40, [8, 2, 4, 6], fill));
  assert.deepEqual([cut(flippedY, [1.5, 38.5]), cut(flippedY, [38.5, 38.5])], [true, false]);
  // [30, 30, 30, 30] on a 40-wide box: each side's two radii (60) scale to 40, so every radius is 20 and the box is round.
  const pill = commandsOf((v) => v.roundRect(0, 0, 40, 40, [30, 30, 30, 30], fill));
  assert.deepEqual(pill.slice(0, 2), [["move", 20, 0], ["line", 20, 0]]);
});

test("stroke details are checked at the call", () => {
  const usage = (message: RegExp) => (e: unknown): boolean => e instanceof SketchUsageError && message.test(e.message);
  const cases: readonly [(v: View) => Drawing, RegExp][] = [
    [(v) => v.line(0, 0, 9, 9, { stroke: "#000", miterLimit: 0 }), /line: style\.miterLimit must be a number > 0 \(got 0\)/],
    [(v) => v.line(0, 0, 9, 9, { stroke: "#000", dashOffset: 3 }), /line: style\.dashOffset needs dash/],
    [(v) => v.line(0, 0, 9, 9, { stroke: "#000", dash: [2, 2], dashOffset: Number.NaN }), /line: style\.dashOffset must be a finite number/],
    [(v) => v.roundRect(0, 0, 9, 9, [-1], { fill: "#000" }), /roundRect: radius must be a number or a list of 1 to 4 radii ≥ 0, Canvas2D order \(got \[-1]\)/],
    [(v) => v.roundRect(0, 0, 9, 9, [], { fill: "#000" }), /roundRect: radius must be .*\(got \[]\)/],
    [(v) => v.roundRect(0, 0, 9, 9, [1, 2, 3, 4, 5], { fill: "#000" }), /roundRect: radius must be .*\(got \[1, 2, 3, 4, 5]\)/],
  ];
  for (const [draw, message] of cases) assert.throws(() => recorder().record(draw), usage(message));
});

test("a stroked circle in a sizeless picture keeps its size: only an ellipse sharper than a weight at its tips takes the miter reach", () => {
  let widths: number[] = [];
  recorder().record((v) => {
    const ring = v.picture({ key: "ring" }, () => v.circle(0, 0, 10, { stroke: "#000", weight: 2 }));
    widths = [ring.width];
    return v.row({}, [v.place(ring, 0, 0), v.rect(0, 0, 5, 5, { fill: "#000" })]);
  });
  assert.deepEqual(widths, [24], "10 radius each side, and a weight");
});

test("a closed dash that ends exactly at the seam joins the first dash, as one that runs on does", () => {
  // Perimeter 68, [12, 8] from 4 into its first dash: the last dash runs 56..68 and ends at the seam.
  const rect: Poly = { pts: [20, 20, 36, 20, 36, 38, 20, 38], closed: true };
  const { pieces } = dashPolys(rect, { dash: [12, 8], offset: 4 });
  assert.equal(pieces.length, 3);
  assert.deepEqual(pieces[0]?.pts.slice(0, 2), [20, 32], "the joined dash starts 56 along, on the closing side");
  assert.deepEqual(pieces[0]?.pts.slice(-2), [28, 20], "and ends 8 past the seam");
});

test("a small circle stays un-cornered, and a repeated closing vertex keeps the seam join", () => {
  let width = 0;
  recorder().record((v) => {
    const dot = v.picture({ key: "dot" }, () => v.circle(0, 0, 1, { stroke: "#000", weight: 2 }));
    width = dot.width;
    return v.place(dot, 10, 10);
  });
  assert.equal(width, 6);
  const repeated: Poly = { pts: [20, 20, 36, 20, 36, 38, 20, 38, 20, 20], closed: true };
  assert.equal(dashPolys(repeated, { dash: [12, 8], offset: 4 }).pieces.length, 3);
});
