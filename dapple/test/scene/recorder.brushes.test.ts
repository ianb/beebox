// Brushed strokes, paper and text in the recorder: the blend R1 chooses,
// smear errors (R2), paper scopes (R9), and text measured at the call
// (section 7) with today's numbers.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { SketchUsageError } from "../../src/core/errors.js";
import type { TextMeasurer } from "../../src/core/text/measure.js";
import type { Drawing, DrawTools, Style } from "../../src/core/tea.js";
import { openTextMeasurer } from "../../src/device/open.js";
import { UnsupportedCallError } from "../../src/scene/errors.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";
import type { SceneNode, ShapeNode } from "../../src/scene/nodes.js";

const usage = (message: RegExp) => (e: unknown): boolean => e instanceof SketchUsageError && message.test(e.message);

function shapes(nodes: readonly SceneNode[]): ShapeNode[] {
  return nodes.flatMap((n) => (n.kind === "shape" ? [n] : n.kind === "group" || n.kind === "at" || n.kind === "clip" ? shapes(n.children) : []));
}

function record(draw: (d: DrawTools) => Drawing): ShapeNode[] {
  return shapes(new SceneRecorder({ width: 100, height: 80 }).record(draw).scene.children);
}

test("a brushed stroke takes the style's blend when set, else the brush's (R1, decision 8)", () => {
  const line = (d: DrawTools, blend?: "normal" | "screen"): Drawing => d.line(0, 0, 10, 0, { stroke: "#000", brush: "marker", ...(blend === undefined ? {} : { blend }) });
  const [plain, normal, screen] = record((d) => {
    return [
      line(d),
      line(d, "normal"),
      line(d, "screen"),
    ];
  });
  assert.deepEqual([plain?.style.brush?.blend, normal?.style.brush?.blend, screen?.style.brush?.blend], ["multiply", "normal", "screen"]);
  assert.equal(normal?.style.brush?.own, "multiply", "inside a shape's effects layer the marker still multiplies (R2)");
  const [pencil] = record((d) => d.line(0, 0, 10, 0, { stroke: "#000", brush: { preset: "pencil", grain: 0.2 }, gesture: { pressure: "swell", seed: 4 } }));
  assert.equal(pencil?.style.brush?.brush.grain, 0.2);
  assert.deepEqual(pencil?.style.brush?.gesture, { pressure: "swell", seed: 4 });
});

test("smudge and wet: no effects (R2), no blend or erase; wet needs a solid color; gestures are checked", () => {
  const smudge = { stroke: "#000", brush: "smudge" } as const;
  assert.throws(() => record((d) => d.line(0, 0, 1, 1, { ...smudge, effects: { blur: 1 } })), usage(/a smudge brush with effects has nothing to read \(R2\)/));
  assert.throws(() => record((d) => d.line(0, 0, 1, 1, { ...smudge, erase: true })), usage(/a smudge brush cannot erase or blend/));
  assert.throws(() => record((d) => d.line(0, 0, 1, 1, { stroke: d.linearGradient(0, 0, 1, 0, [[0, "#000"], [1, "#fff"]]), brush: "wet" })), usage(/a wet brush needs a solid stroke color/));
  assert.throws(() => record((d) => d.line(0, 0, 1, 1, { stroke: "#000", brush: "ink", gesture: { wobble: -1 } })), usage(/gesture wobble must be a finite number ≥ 0/));
  // @ts-expect-error -- not a preset; the runtime must refuse it
  assert.throws(() => record((d) => d.line(0, 0, 1, 1, { stroke: "#000", brush: "nib" })), usage(/unknown brush "nib"/));
});

test("a brushed stroke cannot be dashed: the error says to draw each dash as its own line or curve; an all-zero pattern is solid", () => {
  const rec = new SceneRecorder({ width: 40, height: 40 });
  assert.throws(() => rec.record((d) => d.line(0, 0, 30, 30, { stroke: "#000", brush: "pencil", strokeDasharray: [4, 2] })), usage(/line: style\.strokeDasharray works on plain strokes; a brushed stroke cannot be dashed, so draw each dash as its own line or curve with the brush/));
  assert.throws(() => rec.record((d) => d.line(0, 0, 30, 30, { stroke: "#000", strokeDasharray: [0, -1] })), usage(/style\.strokeDasharray must be a nonempty list of lengths ≥ 0/));
  const [solid] = record((d) => d.line(0, 0, 30, 30, { stroke: "#000", strokeDasharray: [0, 0], strokeDashoffset: 3 }));
  assert.equal(solid?.style.strokeDasharray, undefined);
  assert.equal(solid?.style.strokeMiterlimit, 4);
  const scene = rec.record((d) => d.line(0, 0, 30, 30, { stroke: "#000", strokeDasharray: [4, 2] })).scene;
  assert.deepEqual(shapes(scene.children)[0]?.style.strokeDasharray, [4, 2]);
});

test("paper applies to the drawing it holds, through at and group; the innermost scope wins (R9, draft 2.11)", () => {
  const line = (d: DrawTools): Drawing => d.line(0, 0, 1, 0, { stroke: "#000", brush: "pencil" });
  const seeds = record((d) => [
    line(d),
    d.paper({ seed: 2 }, [line(d), d.group({ translate: [1, 1] }, line(d)), d.group({ isolate: true }, d.paper({ seed: 3 }, line(d))), line(d)]),
    line(d),
  ]).map((s) => s.style.brush?.paper.seed);
  assert.deepEqual(seeds, [1, 2, 2, 3, 2, 1]);
  // @ts-expect-error -- not a paper field; the runtime must refuse it
  assert.throws(() => record((d) => d.paper({ grit: 1 }, [])), usage(/paper has no "grit"/));
  assert.throws(() => record((d) => d.paper({ contrast: 2 }, [])), usage(/paper contrast must be a number in 0..1/));
});

test("a symbol's paper is part of its version (R9)", () => {
  const rec = new SceneRecorder({ width: 10, height: 10 });
  let runs = 0;
  const ask = (seed: number) => (d: DrawTools): Drawing => {
    d.symbol({ key: "k", width: 1, height: 1, paper: { seed } }, () => {
      runs++;
      return null;
    });
    return null;
  };
  rec.record(ask(1));
  rec.record(ask(1));
  rec.record(ask(2));
  assert.equal(runs, 2);
});

let text: TextMeasurer | undefined;
before(async () => {
  text = await openTextMeasurer();
});

test("text is measured at the call with today's numbers, inside a symbol against the symbol's box", (t) => {
  if (text === undefined) return t.skip("no text measurer");
  const rec = new SceneRecorder({ width: 200, height: 100 }, { text });
  const cases: [string, { x: number; y: number; w?: number }, { fontSize?: number; align?: "center"; keepInside?: boolean }][] = [
    ["Hello", { x: 10, y: 10 }, {}],
    ["Two words wrap", { x: 10, y: 40, w: 50 }, { fontSize: 14 }],
    ["Off the edge", { x: 195, y: 50 }, { keepInside: true }],
  ];
  const got: unknown[] = [];
  let width = 0;
  let inside: { x: number } = { x: 0 };
  const scene = rec.record((d) => {
    for (const [s, box, o] of cases) got.push(d.textBounds(s, box, o));
    width = d.textWidth("Hello", { fontSize: 20 });
    d.symbol({ key: "label", width: 60, height: 20 }, () => {
      inside = d.textBounds("Off the edge", { x: 55, y: 0 }, { keepInside: true });
      return null;
    });
    return cases.map(([s, box, o]) => d.text(s, box, o));
  }).scene;
  // The Skia painter's numbers for the same calls, recorded before it was deleted.
  assert.deepEqual(got, [
    { x: 10, y: 10, w: 27.345703125, h: 15, lines: 1, fontSize: 12, overflow: false },
    { x: 10, y: 40, w: 37.3447265625, h: 52.5, lines: 3, fontSize: 14, overflow: false },
    { x: 130.169921875, y: 50, w: 65.830078125, h: 15, lines: 1, fontSize: 12, overflow: false },
  ]);
  assert.equal(width, 45.576171875);
  assert.ok(inside.x < 55 - 20, `keepInside keeps the text inside the symbol's 60 px box (x ${inside.x})`);
  const node = scene.children[1];
  assert.ok(node?.kind === "text");
  assert.deepEqual(node.lines.map((l) => l.glyphs.join("")), ["Two", "words", "wrap"]);
  assert.equal(node.lines[0]?.xs[0], 10);
  assert.throws(() => new SceneRecorder({ width: 10, height: 10 }).record((d) => d.text("x", { x: 0, y: 0 })), (e: unknown) => e instanceof UnsupportedCallError && e.call === "d.text");
});

test("ink takes opacityByPressure in 0..1; bristle refuses it; a fading ink stroke refuses strokeLinecap, strokeLinejoin and strokeMiterlimit", () => {
  const [fading] = record((d) => d.line(0, 0, 10, 0, { stroke: "#000", brush: { preset: "ink", opacityByPressure: 1 } }));
  assert.equal(fading?.style.brush?.brush.kind === "ink" ? fading.style.brush.brush.opacityByPressure : undefined, 1);
  assert.throws(() => record((d) => d.line(0, 0, 10, 0, { stroke: "#000", brush: { preset: "bristle", opacityByPressure: 1 } })), usage(/opacityByPressure" does not apply to a bristle brush \(fields: opacity, grain, blend, bristles/));
  assert.throws(() => record((d) => d.line(0, 0, 10, 0, { stroke: "#000", brush: { preset: "ink", opacityByPressure: 1.5 } })), usage(/brush opacityByPressure must be a number in 0\.\.1, got 1\.5/));
  assert.throws(() => record((d) => d.line(0, 0, 10, 0, { stroke: "#000", strokeLinecap: "butt", brush: { preset: "ink", opacityByPressure: 1 } })), usage(/a fading ink stroke has round ends and corners; drop strokeLinecap/));
  assert.throws(() => record((d) => d.line(0, 0, 10, 0, { stroke: "#000", strokeLinejoin: "bevel", strokeMiterlimit: 2, brush: { preset: "marker", opacityByPressure: 0.5 } })), usage(/drop strokeLinejoin\/strokeMiterlimit/));
  assert.equal(record((d) => d.line(0, 0, 10, 0, { stroke: "#000", strokeLinecap: "butt", brush: { preset: "ink" } })).length, 1, "the same style without the fade is accepted");
});

test("line ends and corners on a brushed stroke warn once per run in testing mode, naming the brush; a plain stroke, an unset key and a run without checks do not", () => {
  const warned = (style: Style, audit: boolean): readonly string[] =>
    new SceneRecorder({ width: 100, height: 100 }, { audit }).record((d) => [d.line(5, 5, 50, 5, style), d.curve([[5, 9], [20, 20], [50, 9]], false, style)]).warnings;
  const brushed: Style = { stroke: "#000", strokeWidth: 4, brush: "pencil", strokeLinecap: "round", strokeMiterlimit: 2 };
  const [only, ...rest] = warned(brushed, true);
  assert.match(only ?? "", /^line: a brushed stroke ignores strokeLinecap\/strokeMiterlimit: the brush \(pencil\) shapes its own ends and corners\. .*recorder\.brushes\.test\.ts:\d+/);
  assert.deepEqual(rest, []);
  assert.match(warned({ ...brushed, brush: { preset: "chalk", opacity: 0.5 } }, true)[0] ?? "", /the brush \(chalk\)/);
  assert.deepEqual(warned(brushed, false), []);
  assert.deepEqual(warned({ ...brushed, brush: undefined }, true), []);
  assert.deepEqual(warned({ ...brushed, strokeLinecap: undefined, strokeMiterlimit: undefined }, true), []);
  assert.deepEqual(warned({ ...brushed, stroke: "none", fill: "#000" }, true), []);
});

test("one helper line that draws two brushes with line ends or corners warns for each", () => {
  const { warnings } = new SceneRecorder({ width: 100, height: 100 }, { audit: true }).record((d) => {
    const draw = (style: Style): Drawing => d.line(5, 5, 50, 5, { stroke: "#000", ...style });
    return [draw({ brush: "pencil", strokeLinecap: "round" }), draw({ brush: "ink", strokeLinejoin: "round" })];
  });
  assert.equal(warnings.length, 2);
  assert.match(warnings[0] ?? "", /ignores strokeLinecap: the brush \(pencil\)/);
  assert.match(warnings[1] ?? "", /ignores strokeLinejoin: the brush \(ink\)/);
});

test("a paint medium is one of three; pickup needs one", () => {
  assert.equal(record((d) => d.line(0, 0, 10, 0, { stroke: "#000", brush: { preset: "oil", pickup: 0 } })).length, 1);
  // @ts-expect-error -- not a medium; the runtime must refuse it
  assert.throws(() => record((d) => d.line(0, 0, 10, 0, { stroke: "#000", brush: { preset: "bristle", medium: "tempera" } })), usage(/brush medium must be one of "oil", "acrylic", "gouache", got "tempera"/));
  assert.throws(() => record((d) => d.line(0, 0, 10, 0, { stroke: "#000", brush: { preset: "bristle", pickup: 0.5 } })), usage(/brush pickup needs a medium/));
});

test("a whole brush object changed after a call does not change the stroke already recorded", () => {
  const ink = { kind: "ink" as const, opacity: 1, grain: 0, thinning: 0, opacityByPressure: 0 };
  const [first, second] = record((d) => {
    const a = d.line(0, 0, 10, 0, { stroke: "#000", strokeLinecap: "butt", brush: ink });
    ink.opacityByPressure = 1;
    return [a, d.line(0, 5, 10, 5, { stroke: "#000", brush: ink })];
  });
  const fade = (n: typeof first): number | undefined => (n?.style.brush?.brush.kind === "ink" ? n.style.brush.brush.opacityByPressure : undefined);
  assert.deepEqual([fade(first), fade(second)], [0, 1]);
});

test("grain on marker, wash and dry bristle is checked but has no effect", () => {
  for (const preset of ["marker", "wash", "bristle"] as const) {
    const line = (grain: number) => record(d => d.line(0, 0, 10, 0, { stroke: "#000", brush: { preset, grain } }));
    assert.equal(line(1)[0]?.style.brush?.brush.grain, 0);
    assert.throws(() => line(2), usage(/grain must be a number/));
  }
});
