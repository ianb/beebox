// The scene recorder: draft 2.2 calls become scene nodes, captured by value;
// calls the recorder does not support yet fail naming the call.
import assert from "node:assert/strict";
import { test } from "node:test";
import { SketchUsageError } from "../../src/core/errors.js";
import type { LinearGradient, PathCommand, Vec2 } from "../../src/core/paint.js";
import type { Drawing, Effects, DrawTools } from "../../src/core/tea.js";
import { UnsupportedCallError } from "../../src/scene/errors.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";
import { sceneOutline } from "../../src/scene/outline/describe.js";

const recorder = (): SceneRecorder => new SceneRecorder({ width: 100, height: 80 });

test("arguments are captured by value: changing them after the call changes nothing recorded", () => {
  const points: Vec2[] = [[0, 0], [10, 0], [10, 10]];
  const commands: PathCommand[] = [["M", 0, 0], ["L", 5, 5]];
  const stops: [number, string][] = [[0, "#000"], [1, "#fff"]];
  const gradient: LinearGradient = { kind: "linear-gradient", x1: 0, y1: 0, x2: 10, y2: 0, stops };
  const effects: { blur: number } = { blur: 2 };
  const style: { fill: string; effects: Effects } = { fill: "#ff0000", effects };
  const scene = recorder().record((d) => {
    return [
      d.polygon(points, style),
      d.path(commands, { stroke: gradient }),
    ];
  }).scene;
  points[0] = [99, 99];
  commands[1] = ["L", 50, 50];
  stops[0] = [0, "#123456"];
  style.fill = "#00ff00";
  effects.blur = 9;
  const [poly, path] = scene.children;
  assert.ok(poly?.kind === "shape" && poly.geom.kind === "poly");
  assert.deepEqual(poly.geom.points[0], [0, 0]);
  assert.equal(poly.style.fill, "#ff0000");
  assert.deepEqual(poly.style.effects, { blur: 2 });
  assert.ok(path?.kind === "shape" && path.geom.kind === "path");
  assert.deepEqual(path.geom.commands[1], ["L", 5, 5]);
  assert.ok(typeof path.style.stroke === "object");
  assert.deepEqual(path.style.stroke.stops[0], [0, "#000"]);
});

test("nested groups compose their matrices and toCanvas composes the scopes it is given", () => {
  let corner: Vec2 = [0, 0];
  let nested: Vec2 = [0, 0];
  const rec = recorder().record((d) => {
    corner = d.toCanvas([1, 1], [{ translate: [10, 20], scale: 2 }]);
    nested = d.toCanvas([1, 0], [{ translate: [10, 20] }, { rotate: 90 }]);
    return [
      d.group({ translate: [10, 20], scale: 2 }, d.group({ opacity: 0.5, name: "g", clip: [[0, 0], [5, 0], [0, 5]] }, d.clip([[[0, 0], [4, 0], [0, 4]], [[1, 1], [3, 1], [1, 3]]], d.circle(0, 0, 3, { fill: "red" })))),
      d.mask(d.rect(0, 0, 5, 5, { fill: "#000" }), d.rect(0, 0, 5, 5, { fill: "blue" })),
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
  assert.match(sceneOutline(rec.scene), /group "g" opacity 0.5 blend normal clip 1 shape poly 3 points \(0,0\) \(5,0\) \(0,5\) clipRule nonzero\n {6}clip 2 shapes poly 3 points \(0,0\) \(4,0\) \(0,4\); poly 3 points \(1,1\) \(3,1\) \(1,3\) clipRule nonzero\n {8}circle/);
});

test("log, snapshot, cursor and debugBox are kept beside the scene", () => {
  const rec = recorder().record((d) => {
    d.log("x", 1);
    d.snapshot("peak");
    d.cursor("pointer");
    d.cursor("grab");
    return d.group({ translate: [5, 5] }, d.debugBox("hit", 0, 0, 2, 2));
  });
  assert.deepEqual(rec.logs, ["x 1"]);
  assert.deepEqual(rec.snapshots, ["peak"]);
  assert.equal(rec.cursor, "grab");
  assert.deepEqual(rec.debugBoxes[0]?.corners[2], [7, 7]);
});

test("a call or option the recorder does not support yet throws, naming it", () => {
  const cases: [string, (d: Parameters<Parameters<SceneRecorder["record"]>[0]>[0]) => Drawing][] = [
    // style.strokeDasharray was here until the drawing-round fixes; a blur under a skew is the one left.
    ["group effects under a rotated non-uniform scale or a skew", (d) => d.group({ skew: [0.4 * (180 / Math.PI), 0] }, d.group({ effects: { blur: 2 } }, d.rect(0, 0, 1, 1, { fill: "#000" })))],
  ];
  for (const [call, draw] of cases) {
    assert.throws(() => recorder().record(draw), (e: unknown) => e instanceof UnsupportedCallError && e.call === call && e.message.includes("not supported yet"), call);
  }
});

test("misuse fails at the call, as today", () => {
  const usage = (message: RegExp) => (e: unknown): boolean => e instanceof SketchUsageError && message.test(e.message);
  // @ts-expect-error -- a key the Style type does not have; the runtime must refuse it
  assert.throws(() => recorder().record((d) => d.rect(0, 0, 1, 1, { fill: "#000", color: "red" })), usage(/unknown style key "color"/));
  // @ts-expect-error -- not a blend mode
  assert.throws(() => recorder().record((d) => d.rect(0, 0, 1, 1, { fill: "#000", blend: "plus" })), usage(/blend "plus" is not one of/));
  assert.throws(() => recorder().record((d) => d.rect(0, 0, 1, 1, { fill: "#000", effects: { blur: -1 } })), usage(/group effects: blur must be a number in 0\.\.100, got -1$/));
  const short: readonly [number, number] = JSON.parse("[6]");
  assert.throws(() => recorder().record((d) => d.group({ effects: { blur: short } }, [])), usage(/group effects: blur must be a number or \[x, y], two numbers in 0\.\.100, got \[6]$/));
  assert.throws(() => recorder().record((d) => d.group({ effects: { blur: [6, 200] } }, [])), usage(/group effects: blur\[1] must be a number in 0\.\.100, got 200/));
  assert.throws(() => recorder().record((d) => d.group({ opacity: 2, isolate: true }, [])), /group opacity must be a number in 0..1/);
});

test("a number that is not finite, or a negative radius, is an error naming the call's argument", () => {
  const cases: readonly [(d: DrawTools) => Drawing, RegExp][] = [
    [(d) => d.line(0, 0, Number.NaN, 4, { stroke: "#000" }), /line: x2 must be a finite number, got NaN/],
    [(d) => d.polygon([[0, 0], [1, 1], [2, Infinity]], { fill: "#000" }), /polygon: points\[2] must be .*finite numbers/],
    [(d) => d.path([["M", 0, 0], ["L", 1, Number.NaN]], { stroke: "#000" }), /path: command 1 \(L\) must hold finite numbers/],
    // A command with an extra element is kept whole, so the bad number is still reported.
    // @ts-expect-error -- a line command with three numbers
    [(d) => d.path([["M", 0, 0], ["L", 1, 2, Number.NaN]], { stroke: "#000" }), /path: command 1 \(L\) must hold finite numbers, got \[L, 1, 2, NaN]/],
    [(d) => d.ellipse(0, 0, 3, -1, { fill: "#000" }), /ellipse: ry must be ≥ 0, got -1 \(a size computed from time or input can go below 0.*Math\.max\(0, …\)/],
    [(d) => d.circle(10, 10, -3, { fill: "#000" }), /circle: radius must be ≥ 0, got -3 /],
    [(d) => d.group({ scale: [1, Number.NaN] }, []), /group: scale\[1] must be a finite number, got NaN/],
    [(d) => d.group({ pivot: [Number.NaN, 0] }, []), /group: pivot\[0] must be a finite number, got NaN/],
  ];
  for (const [draw, message] of cases) assert.throws(() => recorder().record(draw), (e: unknown) => e instanceof SketchUsageError && message.test(e.message));
});

test("group: every list key must have exactly its length, at the call and in toCanvas", () => {
  const usage = (message: RegExp) => (e: unknown): boolean => e instanceof SketchUsageError && message.test(e.message);
  const short: readonly [number, number] = JSON.parse("[10]");
  const cases: readonly [string, RegExp][] = [
    ["pivot", /group: pivot must be \[x, y], two finite numbers \(got \[10]\)$/],
    ["translate", /group: translate must be \[x, y], two finite numbers \(got \[10]\)$/],
    ["skew", /group: skew must be \[x, y], two finite numbers \(got \[10]\)$/],
    ["scale", /group: scale must be a number or \[x, y], two finite numbers \(got \[10]\)$/],
    ["matrix", /group: matrix must be \[a, b, c, d, e, f], six finite numbers \(got \[10]\)$/],
  ];
  for (const [key, message] of cases) {
    assert.throws(() => recorder().record((d) => d.group({ [key]: short }, [])), usage(message), key);
    assert.throws(() => recorder().record((d) => {
      d.toCanvas([0, 0], [{ [key]: short }]);
      return [];
    }), usage(message), `${key} in toCanvas`);
  }
  assert.throws(() => recorder().record((d) => {
    d.toCanvas([0, 0], [{ pivot: [Number.NaN, 0] }]);
    return [];
  }), usage(/group: pivot\[0] must be a finite number, got NaN/));
});

test("paths and both kinds of clips reject malformed geometry at the call", () => {
  const bad: [string, RegExp][] = [
    ['[["cubic",0,0,1,1,2,2]]', /cubic.*C/],
    ['[["L",5]]', /L.*2/],
    ['[["M",0,0,1]]', /M.*2/],
    ['[["Z"]]', /Z.*M/],
  ];
  for (const [data, fix] of bad) {
    const path: PathCommand[] = JSON.parse(data);
    assert.throws(() => recorder().record((d) => d.path(path, { fill: "red" })), fix);
    assert.throws(() => recorder().record((d) => d.clip(path, [])), fix);
    assert.throws(() => recorder().record((d) => d.group({ clip: [path] }, [])), fix);
  }
  assert.throws(() => recorder().record((d) => d.clip([[0, 0], [NaN, 3]], [])), /clip.*finite/);
  assert.throws(() => recorder().record((d) => d.group({ clip: [["M", 0, Infinity]] }, [])), /clip.*finite/);
});

test("text, measurement options and boxes reject misspellings with corrections", () => {
  const box = { x: 0, y: 0, width: 20 };
  const options = { fill: "red", size: 44 };
  const anchor = { fontSize: 10, textAnchor: "middle" };
  assert.throws(() => recorder().record((d) => d.text("a", { x: 0, y: 0 }, options)), /size.*fontSize/);
  assert.throws(() => recorder().record((d) => { d.textWidth("a", anchor); return []; }), /textAnchor.*align/);
  assert.throws(() => recorder().record((d) => { d.textBounds("a", box); return []; }), /width.*w/);
});

test("radialGradient uses one representation for circles, even when an ellipse becomes round", () => {
  const d = recorder();
  const stops = [[0, "red"], [1, "blue"]] as const;
  assert.deepEqual(d.radialGradient(1, 2, 3, 3, stops), d.radialGradient(1, 2, 3, stops));
  assert.equal(d.radialGradient(1, 2, 3, 6, stops).scaleY, 2);
});

test("recorded paints already follow SVG stop ordering, empty and degenerate gradient rules", () => {
  const stops = [[-2, "red"], [.8, "blue"], [.3, "red"], [2, "green"]] as const;
  const nodes = recorder().record((d) => [
    d.background(d.linearGradient(0, 0, 10, 0, stops)),
    d.rect(1, 1, 10, 10, { fill: d.linearGradient(0, 0, 1, 0, []), stroke: d.radialGradient(0, 0, 4, []) }),
    d.background(d.radialGradient(0, 0, 0, stops)),
    d.background(d.radialGradient(0, 0, 0, 2, stops)),
    d.background(d.radialGradient(0, 0, 2, 0, stops)),
    d.background(d.radialGradient(0, 0, 0, 0, stops)),
  ]).scene.children;
  const [bg, rect, ...flat] = nodes;
  assert.ok(bg?.kind === "background" && typeof bg.paint !== "string");
  assert.deepEqual(bg.paint.stops.map(([x]) => x), [0, .8, .8, 1]);
  assert.ok(rect?.kind === "shape" && rect.style.fill === undefined && rect.style.stroke === undefined);
  for (const n of flat) assert.ok(n.kind === "background" && n.paint === "green");
  assert.throws(() => recorder().record((d) => d.background(d.radialGradient(0, 0, -1, stops))), /radius.*≥ 0/);
  assert.throws(() => recorder().record((d) => d.background(d.linearGradient(0, 0, 1, 1, [[NaN, "red"]]))), /offset.*finite/);
});

test("a group isolates only when requested or needed, even with isolate false", () => {
  const { scene } = recorder().record((d) => [
    d.group({}, []),
    d.group({ name: "plain", hitPad: 3, opacity: 1, blend: "normal", isolate: false }, []),
    d.group({ isolate: true }, []),
    d.group({ opacity: 0.99, isolate: false }, []),
    d.group({ blend: "multiply" }, []),
    d.group({ effects: {} }, []),
    d.group({ lighting: {} }, []),
    d.group({ clip: "M0 0H1V1Z" }, []),
  ]);
  assert.deepEqual(scene.children.map((n) => n.kind), ["at", "at", "group", "group", "group", "group", "group", "group"]);
  const bad: object = { isolate: "false" };
  assert.throws(() => recorder().record((d) => d.group(bad, [])), /group: isolate must be a boolean/);
  const svg: object = { transform: "rotate(30)" };
  assert.throws(() => recorder().record((d) => d.group(svg, [])), /group: unknown option "transform"/);
});

test("one transformed isolated group records exactly the outer transform and inner composite", () => {
  const transform = { matrix: [1, 0, 0, 1, 7, 2], translate: [10, 20], pivot: [2, 3], rotate: 30, scale: 2 } as const;
  const composite = { name: "badge", hitPad: 3, opacity: 0.8, blend: "screen", effects: { blur: 2 }, clip: "M0 0H9V9Z", clipRule: "evenodd" } as const;
  const { scene, warnings } = new SceneRecorder({ width: 100, height: 80 }, { audit: true }).record((d) => {
    const dot = d.circle(2, 3, 2, { fill: "red" });
    return [d.group({ ...transform, ...composite }, dot), d.group(transform, d.group(composite, dot))];
  });
  assert.deepEqual(warnings, []);
  assert.deepEqual(scene.children[0], scene.children[1]);
});
