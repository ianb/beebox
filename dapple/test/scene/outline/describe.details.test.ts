// `--scene` outlines print what changes pixels: stroke weight, cap and join, the points of a polygon (a hash of all of
// them past the first few), a line's endpoints, gradient stops and text position, and each node's sketch line. A
// change to any of them shows in a diff of two outlines; a default stays out.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { linearGradient } from "../../../src/core/paint.js";
import type { Vec2 } from "../../../src/core/paint.js";
import type { Drawing, View } from "../../../src/core/tea.js";
import type { TextMeasurer } from "../../../src/core/text/measure.js";
import { openTextMeasurer } from "../../../src/device/open.js";
import { sceneOutline } from "../../../src/scene/outline/describe.js";
import { SceneRecorder } from "../../../src/scene/recorder/view.js";

let text: TextMeasurer | undefined;
before(async () => {
  text = await openTextMeasurer();
});

function outlineOf(draw: (v: View) => Drawing, a?: { sites?: boolean }): string {
  if (text === undefined) throw new Error("no text measurer");
  const frame = new SceneRecorder({ width: 200, height: 100 }, { text, audit: true }).record(draw);
  return sceneOutline(frame.scene, a?.sites === true ? { sites: frame.sites } : {});
}

const beam = (weight: number) => (v: View): Drawing => v.line(10, 10, 90, 40, { stroke: "#fff", weight });
const wiggle = (points: readonly Vec2[]) => (v: View): Drawing => v.polygon(points, { fill: "#0a0" });
const TEN: Vec2[] = Array.from({ length: 10 }, (_, i) => [i * 10, (i % 3) * 7]);

test("a stroke weight change shows in the outline, and a line prints its endpoints", () => {
  const lighter = outlineOf(beam(5));
  const heavier = outlineOf(beam(9));
  assert.match(lighter, /line 2 points open \(10,10\) \(90,40\) fill none stroke #fff 5px$/m);
  assert.match(heavier, /stroke #fff 9px$/m);
  assert.notEqual(lighter, heavier);
});

test("cap, join and dash print only when they are not the defaults", () => {
  const plain = outlineOf((v) => v.rect(0, 0, 5, 5, { stroke: "#000" }));
  assert.match(plain, /stroke #000 1px$/m);
  const round = outlineOf((v) => v.rect(0, 0, 5, 5, { stroke: "#000", cap: "round", join: "bevel", dash: [4, 2] }));
  assert.match(round, /stroke #000 1px round-cap bevel-join dash 4,2$/m);
});

test("a change to one point of a long polygon changes the outline, though only the first points are listed", () => {
  const moved = TEN.map((p, i): Vec2 => (i === 6 ? [p[0], p[1] + 1] : p));
  const a = outlineOf(wiggle(TEN));
  const b = outlineOf(wiggle(moved));
  assert.match(a, /polygon 10 points \(0,0\) \(10,7\) \(20,14\) … #[\da-f]{8}/);
  assert.notEqual(a, b);
  assert.equal(a.replace(/#[\da-f]{8}/, ""), b.replace(/#[\da-f]{8}/, ""), "only the hash differs");
});

test("gradient stops and text position print", () => {
  const out = outlineOf((v) => [v.rect(0, 0, 50, 50, { fill: linearGradient(0, 0, 0, 50, [[0, "#fff"], [1, "#123"]]) }), v.text("Hi", { x: 20, y: 30 }, { align: "center" })]);
  assert.match(out, /fill linear-gradient \(0,0\)→\(0,50\) \[0 #fff, 1 #123]/);
  assert.match(out, /text "Hi" .*at \(.*\) .* 1 line from /);
});

test("each node ends with the sketch line that made it, when the sites are given", () => {
  const out = outlineOf(beam(5), { sites: true });
  assert.match(out, /stroke #fff 5px {2}@describe\.details\.test\.ts:\d+$/m);
  assert.doesNotMatch(outlineOf(beam(5)), /@/);
});

test("a gradient stop moved by 0.003 and a long path point moved by 0.001 both change the outline", () => {
  const stop = (at: number) => (v: View): Drawing => v.rect(0, 0, 9, 9, { fill: linearGradient(0, 0, 0, 9, [[0, "#fff"], [at, "#000"]]) });
  assert.notEqual(outlineOf(stop(0.501)), outlineOf(stop(0.504)));
  const nudged = TEN.map((p, i): Vec2 => (i === 8 ? [p[0] + 0.001, p[1]] : p));
  assert.notEqual(outlineOf(wiggle(TEN)), outlineOf(wiggle(nudged)));
});

test("a second text line that moves with the alignment changes the outline when the box does not", () => {
  const para = (align: "left" | "right") => (v: View): Drawing => v.text("a long first line\nb", { x: 0, y: 0, w: 120, h: 40 }, { align });
  assert.notEqual(outlineOf(para("left")), outlineOf(para("right")));
});

test("raster content with the same key, size and deps changes the outline", () => {
  const image = (value: number) => (v: View): Drawing => v.place(v.pixels({ key: "img", width: 2, height: 2 }, (im) => im.data.fill(value)), 0, 0);
  assert.notEqual(outlineOf(image(10)), outlineOf(image(200)));
});

test("a directional light's direction and a paper scope's seed change the outline", () => {
  const lit = (direction: number) => (v: View): Drawing => v.group({ lighting: {} }, v.light({ kind: "directional", direction }));
  assert.notEqual(outlineOf(lit(1)), outlineOf(lit(2)));
  const papered = (seed: number) => (v: View): Drawing => v.paper({ seed }, v.rect(0, 0, 9, 9, { fill: "#888", effects: { paper: 0.5 } }));
  const [one, two] = [outlineOf(papered(1)), outlineOf(papered(2))];
  assert.notEqual(one, two);
  assert.match(two, /paper scale=3,contrast=0.7,seed=2/);
});

test("a picture's nodes keep their sketch lines on the frames that reuse the cached picture", () => {
  if (text === undefined) throw new Error("no text measurer");
  const rec = new SceneRecorder({ width: 50, height: 50 }, { text, audit: true });
  const draw = (v: View): Drawing => v.place(v.picture({ key: "dot", width: 10, height: 10, deps: [] }, () => v.rect(0, 0, 5, 5, { fill: "#000" })), 0, 0);
  const lines = [0, 1, 2].map(() => {
    const frame = rec.record(draw);
    return sceneOutline(frame.scene, { sites: frame.sites }).split("\n").filter((l) => l.includes("rect"));
  });
  assert.match(lines[0]?.[0] ?? "", /@describe\.details\.test\.ts:\d+$/);
  assert.deepEqual(lines[1], lines[0]);
  assert.deepEqual(lines[2], lines[0]);
});
