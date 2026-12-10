// The scene recorder: draft 2.2 calls become scene nodes, captured by value;
// calls the recorder does not support yet fail naming the call.
import assert from "node:assert/strict";
import { test } from "node:test";
import { SketchUsageError } from "../../src/core/errors.js";
import type { LinearGradient, PathCommand, Vec2 } from "../../src/core/paint.js";
import type { Drawing, Effects, View } from "../../src/core/tea.js";
import { UnsupportedCallError } from "../../src/scene/errors.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";
import { sceneOutline } from "../../src/scene/outline/describe.js";

const recorder = (): SceneRecorder => new SceneRecorder({ width: 100, height: 80 });

test("arguments are captured by value: changing them after the call changes nothing recorded", () => {
  const points: Vec2[] = [[0, 0], [10, 0], [10, 10]];
  const commands: PathCommand[] = [["move", 0, 0], ["line", 5, 5]];
  const stops: [number, string][] = [[0, "#000"], [1, "#fff"]];
  const gradient: LinearGradient = { kind: "linear-gradient", x1: 0, y1: 0, x2: 10, y2: 0, stops };
  const effects: { blur: number } = { blur: 2 };
  const style: { fill: string; effects: Effects } = { fill: "#ff0000", effects };
  const scene = recorder().record((v) => {
    return [
      v.polygon(points, style),
      v.path(commands, { stroke: gradient }),
    ];
  }).scene;
  points[0] = [99, 99];
  commands[1] = ["line", 50, 50];
  stops[0] = [0, "#123456"];
  style.fill = "#00ff00";
  effects.blur = 9;
  const [poly, path] = scene.children;
  assert.ok(poly?.kind === "shape" && poly.geom.kind === "poly");
  assert.deepEqual(poly.geom.points[0], [0, 0]);
  assert.equal(poly.style.fill, "#ff0000");
  assert.deepEqual(poly.style.effects, { blur: 2 });
  assert.ok(path?.kind === "shape" && path.geom.kind === "path");
  assert.deepEqual(path.geom.commands[1], ["line", 5, 5]);
  assert.ok(typeof path.style.stroke === "object");
  assert.deepEqual(path.style.stroke.stops[0], [0, "#000"]);
});

test("scopes nest as nodes; at composes its matrix and toCanvas composes the scopes it is given", () => {
  let corner: Vec2 = [0, 0];
  let nested: Vec2 = [0, 0];
  const rec = recorder().record((v) => {
    corner = v.toCanvas([1, 1], [{ translate: [10, 20], scale: 2 }]);
    nested = v.toCanvas([1, 0], [{ translate: [10, 20] }, { rotate: Math.PI / 2 }]);
    return [
      v.at({ translate: [10, 20], scale: 2 }, v.group({ opacity: 0.5, name: "g", clip: [[0, 0], [5, 0], [0, 5]] }, v.clip([[[0, 0], [4, 0], [0, 4]], [[1, 1], [3, 1], [1, 3]]], v.circle(0, 0, 3, { fill: "red" })))),
      v.mask(v.rect(0, 0, 5, 5, { fill: "#000" }), v.rect(0, 0, 5, 5, { fill: "blue" })),
    ];
  });
  assert.deepEqual(corner, [12, 22]);
  assert.ok(Math.abs(nested[0] - 10) < 1e-9 && Math.abs(nested[1] - 21) < 1e-9, `outermost first: ${nested.join(",")}`);
  const at = rec.scene.children[0];
  assert.ok(at?.kind === "at");
  assert.deepEqual(at.matrix, [2, 0, 0, 2, 10, 20]);
  const group = at.children[0];
  assert.ok(group?.kind === "group");
  assert.equal(group.name, "g");
  assert.equal(group.clip?.length, 1);
  const clip = group.children[0];
  assert.ok(clip?.kind === "clip");
  assert.equal(clip.shapes.length, 2);
  assert.equal(rec.scene.children[1]?.kind, "mask");
  assert.match(sceneOutline(rec.scene), /group "g" opacity 0.5 blend normal clip 1 shape poly 3 points \(0,0\) \(5,0\) \(0,5\)\n {6}clip 2 shapes poly 3 points \(0,0\) \(4,0\) \(0,4\); poly 3 points \(1,1\) \(3,1\) \(1,3\)\n {8}circle/);
});

test("log, snapshot, cursor and debugBox are kept beside the scene", () => {
  const rec = recorder().record((v) => {
    v.log("x", 1);
    v.snapshot("peak");
    v.cursor("pointer");
    v.cursor("grab");
    return v.at({ translate: [5, 5] }, v.debugBox("hit", 0, 0, 2, 2));
  });
  assert.deepEqual(rec.logs, ["x 1"]);
  assert.deepEqual(rec.snapshots, ["peak"]);
  assert.equal(rec.cursor, "grab");
  assert.deepEqual(rec.debugBoxes[0]?.corners[2], [7, 7]);
});

test("a call or option the recorder does not support yet throws, naming it", () => {
  const cases: [string, (v: Parameters<Parameters<SceneRecorder["record"]>[0]>[0]) => Drawing][] = [
    // style.dash was here until the drawing-round fixes; a blur under a skew is the one left.
    ["group effects under a rotated non-uniform scale or a skew", (v) => v.at({ skew: [0.4, 0] }, v.group({ effects: { blur: 2 } }, v.rect(0, 0, 1, 1, { fill: "#000" })))],
  ];
  for (const [call, draw] of cases) {
    assert.throws(() => recorder().record(draw), (e: unknown) => e instanceof UnsupportedCallError && e.call === call && e.message.includes("not supported yet"), call);
  }
});

test("misuse fails at the call, as today", () => {
  const usage = (message: RegExp) => (e: unknown): boolean => e instanceof SketchUsageError && message.test(e.message);
  // @ts-expect-error -- a key the Style type does not have; the runtime must refuse it
  assert.throws(() => recorder().record((v) => v.rect(0, 0, 1, 1, { fill: "#000", color: "red" })), usage(/unknown style key "color"/));
  // @ts-expect-error -- not a blend mode
  assert.throws(() => recorder().record((v) => v.rect(0, 0, 1, 1, { fill: "#000", blend: "plus" })), usage(/blend "plus" is not one of/));
  assert.throws(() => recorder().record((v) => v.rect(0, 0, 1, 1, { fill: "#000", effects: { blur: -1 } })), usage(/group effects: blur must be a number in 0\.\.100, got -1$/));
  const short: readonly [number, number] = JSON.parse("[6]");
  assert.throws(() => recorder().record((v) => v.group({ effects: { blur: short } }, [])), usage(/group effects: blur must be a number or \[x, y], two numbers in 0\.\.100, got \[6]$/));
  assert.throws(() => recorder().record((v) => v.group({ effects: { blur: [6, 200] } }, [])), usage(/group effects: blur\[1] must be a number in 0\.\.100, got 200/));
  assert.throws(() => recorder().record((v) => v.group({ opacity: 2 }, [])), /group opacity must be a number in 0..1/);
});

test("a number that is not finite, or a negative radius, is an error naming the call's argument", () => {
  const cases: readonly [(v: View) => Drawing, RegExp][] = [
    [(v) => v.line(0, 0, Number.NaN, 4, { stroke: "#000" }), /line: x2 must be a finite number, got NaN/],
    [(v) => v.triangle(0, 0, 1, 1, 2, Infinity, { fill: "#000" }), /triangle: y3 must be a finite number, got Infinity/],
    [(v) => v.path([["move", 0, 0], ["line", 1, Number.NaN]], { stroke: "#000" }), /path: command 1 \(line\) must hold finite numbers/],
    // A command with an extra element is kept whole, so the bad number is still reported.
    // @ts-expect-error -- a line command with three numbers
    [(v) => v.path([["move", 0, 0], ["line", 1, 2, Number.NaN]], { stroke: "#000" }), /path: command 1 \(line\) must hold finite numbers, got \[line, 1, 2, NaN]/],
    [(v) => v.ellipse(0, 0, 3, -1, { fill: "#000" }), /ellipse: ry must be ≥ 0, got -1 \(a size computed from time or input can go below 0.*Math\.max\(0, …\)/],
    [(v) => v.circle(10, 10, -3, { fill: "#000" }), /circle: radius must be ≥ 0, got -3 /],
    [(v) => v.at({ scale: [1, Number.NaN] }, []), /at: scale\[1] must be a finite number, got NaN/],
    [(v) => v.at({ pivot: [Number.NaN, 0] }, []), /at: pivot\[0] must be a finite number, got NaN/],
  ];
  for (const [draw, message] of cases) assert.throws(() => recorder().record(draw), (e: unknown) => e instanceof SketchUsageError && message.test(e.message));
});

test("at: every list key must have exactly its length, at the call and in toCanvas", () => {
  const usage = (message: RegExp) => (e: unknown): boolean => e instanceof SketchUsageError && message.test(e.message);
  const short: readonly [number, number] = JSON.parse("[10]");
  const cases: readonly [string, RegExp][] = [
    ["pivot", /at: pivot must be \[x, y], two finite numbers \(got \[10]\)$/],
    ["translate", /at: translate must be \[x, y], two finite numbers \(got \[10]\)$/],
    ["skew", /at: skew must be \[x, y], two finite numbers \(got \[10]\)$/],
    ["scale", /at: scale must be a number or \[x, y], two finite numbers \(got \[10]\)$/],
    ["matrix", /at: matrix must be \[a, b, c, d, e, f], six finite numbers \(got \[10]\)$/],
  ];
  for (const [key, message] of cases) {
    assert.throws(() => recorder().record((v) => v.at({ [key]: short }, [])), usage(message), key);
    assert.throws(() => recorder().record((v) => {
      v.toCanvas([0, 0], [{ [key]: short }]);
      return [];
    }), usage(message), `${key} in toCanvas`);
  }
  assert.throws(() => recorder().record((v) => {
    v.toCanvas([0, 0], [{ pivot: [Number.NaN, 0] }]);
    return [];
  }), usage(/at: pivot\[0] must be a finite number, got NaN/));
});
