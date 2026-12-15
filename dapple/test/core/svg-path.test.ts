import assert from "node:assert/strict";
import { test } from "node:test";
import { SketchUsageError } from "../../src/core/errors.js";
import type { PathCommand, Vec2 } from "../../src/core/paint.js";
import { parsePath } from "../../src/core/svg-path.js";
import { inPath } from "../../src/exports/geometry.js";
import { regions } from "../../src/exports/regions.js";
import { sketchFrames } from "../../src/scene/call-site.js";
import { polylines } from "../../src/scene/geometry/flatten.js";
import { hitTest } from "../../src/scene/hit/walk.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";
import { pathData } from "../../src/svg/geometry.js";

const read = (data: string): PathCommand[] => parsePath(data, "path");

test("SVG numbers, separators, implicit lines, repeated axes and moves after close", () => {
  assert.deepEqual(read(" \t\n\f\r"), []);
  assert.deepEqual(read(" \tM.6.5 +1e-2-2E+1,3+4\fL5,6 7 8 H4-3 V5,9Z"), [
    ["M", 0.6, 0.5], ["L", 0.01, -20], ["L", 3, 4], ["L", 5, 6], ["L", 7, 8],
    ["L", 4, 8], ["L", -3, 8], ["L", -3, 5], ["L", -3, 9], ["Z"],
  ]);
  assert.deepEqual(read("m1 2 2 3l-2-3 4 5h2 3v4 5z l1 1zm1 1"), [
    ["M", 1, 2], ["L", 3, 5], ["L", 1, 2], ["L", 5, 7], ["L", 7, 7],
    ["L", 10, 7], ["L", 10, 11], ["L", 10, 16], ["Z"], ["L", 2, 3], ["Z"], ["M", 2, 3],
  ]);
});

test("C/S and Q/T reflect only the previous control of their own family", () => {
  const cubic = read("M1 2C2 3 3 4 4 5 5 6 6 7 7 8 S9 10 10 11 12 13 13 14");
  assert.deepEqual(cubic, read("m1 2c1 1 2 2 3 3 1 1 2 2 3 3s2 2 3 3 2 2 3 3"));
  assert.deepEqual(cubic.slice(-2), [["C", 8, 9, 9, 10, 10, 11], ["C", 11, 12, 12, 13, 13, 14]]);
  const quad = read("M1 2Q2 4 3 2 4 0 5 2 T7 2 9 2");
  assert.deepEqual(quad, read("m1 2q1 2 2 0 1-2 2 0t2 0 2 0"));
  assert.deepEqual(quad.slice(-2), [["Q", 6, 4, 7, 2], ["Q", 8, 0, 9, 2]]);
  assert.deepEqual(read("M0 0S1 2 3 4T5 6Zt7 8"), [["M", 0, 0], ["C", 0, 0, 1, 2, 3, 4], ["Q", 3, 4, 5, 6], ["Z"], ["Q", 0, 0, 7, 8]]);
  for (const arc of ["A4 4 0 0 1 6 8", "a1 1 0 0 1 0 0"]) {
    assert.deepEqual(read(`M0 0C1 2 3 4 6 8${arc}s1 2 3 4`).at(-1), ["C", 6, 8, 7, 10, 9, 12]);
  }
});

test("compact flags, repeated relative arcs, correction, degree rotation and degenerate endpoints", () => {
  const arc = read("M0 0a-2-1 450 0110 0 2 1 -90,01-10 0");
  assert.deepEqual(arc, read("M0 0 A5 10 0 0 1 10 0 A5 10 0 0 1 0 0"));
  assert.deepEqual(read("M1 2A0 3 45 01.5.7a3 0 0 10-1-2a2 1 0 11 0 0"), [["M", 1, 2], ["L", 0.5, 0.7], ["L", -0.5, -1.3]]);
  assert.deepEqual(read("M0 0A0 0 0 010 0"), [["M", 0, 0]]);
  assert.deepEqual(read("M0 0a1e18 1e18 0 01 3 0").at(-1)?.slice(-2), [3, 0]);
});

test("all four arcs through (0,0) and (6,0) on circles of radius 5", () => {
  for (const large of [0, 1]) for (const sweep of [0, 1]) {
    const data = `M0 0A5 5 0 ${large}${sweep}6 0`;
    const cy = large === sweep ? -4 : 4;
    const [poly] = polylines({ kind: "path", commands: read(data) }, 1e5);
    assert.ok(poly);
    const ys = [];
    for (let i = 0; i < poly.pts.length; i += 2) {
      const x = poly.pts[i] ?? NaN, y = poly.pts[i + 1] ?? NaN;
      assert.ok(Math.abs(Math.hypot(x - 3, y - cy) - 5) < 6e-9, data);
      ys.push(y * (sweep ? -1 : 1));
    }
    assert.ok(Math.abs(Math.max(...ys) - (large ? 9 : 1)) < 1e-6, data);
    assert.deepEqual(poly.pts.slice(-2), [6, 0]);
  }
});

test("rotated ellipse stays on its axes at high zoom, with no loss in SVG output", () => {
  // A half ellipse with axes (3, 4) and (-1.6, 1.2).
  const data = `M-3 -4A5 2 ${Math.atan2(4, 3) * 180 / Math.PI} 0 1 3 4`;
  const commands = read(data);
  assert.deepEqual(read(pathData(commands)), commands);
  const [poly] = polylines({ kind: "path", commands }, 1e5);
  assert.ok(poly);
  for (let i = 0; i < poly.pts.length; i += 2) {
    const x = poly.pts[i] ?? NaN, y = poly.pts[i + 1] ?? NaN;
    const r = Math.hypot((0.6 * x + 0.8 * y) / 5, (0.6 * y - 0.8 * x) / 2);
    assert.ok(Math.abs(r - 1) < 1.1e-9);
  }
});

const box = { x: 0, y: 0, w: 100, h: 100 };
const recorder = (): SceneRecorder => new SceneRecorder({ width: 100, height: 100 });

test("inPath, named shapes in regions and both kinds of clips agree on the hole and curved edge", () => {
  const data = "M10 50a40 40 0 0180 0 40 40 0 01-80 0z M40 40v20h20v-20z";
  const layer = regions({ key: "test" }, [{ key: "ring", cullBox: box, draw: (d) => d.path(data, { name: "ring", fill: "red" }) }]);
  const scenes = [
    recorder().record((d) => layer(d, { view: box, scale: 1 })).scene,
    recorder().record((d) => d.clip(data, d.rect(0, 0, 100, 100, { name: "ring", fill: "red" }))).scene,
    recorder().record((d) => d.group({ clip: data, isolate: true }, d.rect(0, 0, 100, 100, { name: "ring", fill: "red" }))).scene,
  ];
  const checks: [Vec2, boolean][] = [[[50, 50], false], [[50, 11], true], [[89, 50], true], [[11, 11], false]];
  for (const [p, inside] of checks) {
    assert.equal(inPath(p, data), inside);
    for (const scene of scenes) assert.equal(hitTest(scene, p).target, inside ? "ring" : undefined);
  }
});

test("a clip union can begin with a string, an empty shape, a polygon or commands", () => {
  const first = "M0 0h10v10H0Z";
  const polygon: Vec2[] = [[20, 0], [30, 0], [30, 10], [20, 10]];
  const last = read("M40 0h10v10H40Z");
  for (const clip of [[first, polygon, last], [[], polygon, last, first], [polygon, first, last], [last, polygon, first]]) {
    const { scene } = recorder().record((d) => d.clip(clip, d.rect(0, 0, 100, 100, { fill: "red", name: "union" })));
    assert.deepEqual([5, 15, 25, 35, 45].map((x) => hitTest(scene, [x, 5]).target), ["union", undefined, "union", undefined, "union"]);
  }
});

test("syntax errors name the call, zero-based position and expected argument", () => {
  const errors: [string, number, string][] = [
    ["L0 1", 0, "M or m"], ["M,3 4", 1, "a number"], ["M0", 2, "a number"], ["M0,,0", 3, "a number"],
    ["M1. 2", 2, "a number"], ["M0 0,", 5, "a number"], ["M0 0,L1 2", 5, "a number"], ["M0 0Z3", 5, "a path command"],
    ["M0 0X", 4, "a path command"], ["M0 0C1 2 3Z", 10, "a number"], ["M1e- 2", 4, "exponent digits"],
    ["M1e999 0", 1, "a finite number"], ["M0 0A1 2 3 20 0 0", 11, "large-arc flag"], ["M0 0A1 2 3 02 0 0", 12, "sweep flag"],
    ["M0 0A1 2 301-2 3", 12, "a space or comma"], ["M1e308 0h1e308", 9, "finite path coordinates"],
  ];
  for (const [data, at, expected] of errors) {
    const check = (call: string) => (e: unknown): boolean => {
      assert.ok(e instanceof SketchUsageError);
      assert.ok(e.message.includes(`${call}: SVG path at position ${at} (zero-based) expected ${expected}`), e.message);
      assert.match(sketchFrames(e.stack)[0] ?? "", /svg-path\.test\.ts:\d+:\d+$/, e.stack);
      return true;
    };
    assert.throws(() => recorder().record((d) => d.path(data, { fill: "red" })), check("path"), data);
    assert.throws(() => recorder().record((d) => d.clip(data, [])), check("clip"), data);
    assert.throws(() => recorder().record((d) => d.group({ clip: [data] }, [])), check("group clip"), data);
    assert.throws(() => inPath([0, 0], data), check("inPath"), data);
  }
});
