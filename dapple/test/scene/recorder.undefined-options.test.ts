// An option set to `undefined` means what leaving it out means: with
// `exactOptionalPropertyTypes`, a conditional option (`fontWeight: bold ?
// "bold" : undefined`) type-checks, and the recorder makes the same scene.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { FlowOptions, GroupOptions, Style, TextOptions, UseOptions } from "../../src/core/paint.js";
import type { TextMeasurer } from "../../src/core/text/measure.js";
import type { Drawing, DrawTools } from "../../src/core/tea.js";
import { openTextMeasurer } from "../../src/device/open.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";

let text: TextMeasurer | undefined;
before(async () => {
  text = await openTextMeasurer();
});

// Every optional field of each type, named: a new field fails to compile here until it is listed.
const STYLE: Required<{ [K in keyof Style]: undefined }> = {
  opacity: undefined, fill: undefined, fillRule: undefined, stroke: undefined, strokeWidth: undefined, brush: undefined, gesture: undefined, blend: undefined, erase: undefined,
  strokeDasharray: undefined, strokeDashoffset: undefined, strokeMiterlimit: undefined, strokeLinecap: undefined, strokeLinejoin: undefined, material: undefined, effects: undefined, name: undefined, hitPad: undefined,
};
const TEXT: Required<{ [K in keyof TextOptions]: undefined }> = {
  fontWeight: undefined, fontStyle: undefined, align: undefined, valign: undefined, wrap: undefined, fit: undefined, lineHeight: undefined, fontSize: undefined, fontFamily: undefined,
  fill: undefined, keepInside: undefined, halo: undefined, overlay: undefined, blend: undefined, erase: undefined, name: undefined, hitPad: undefined,
};
const GROUP: Required<{ [K in keyof GroupOptions]: undefined }> = {
  translate: undefined, pivot: undefined, rotate: undefined, scale: undefined, skew: undefined, matrix: undefined, name: undefined, hitPad: undefined,
  clipRule: undefined, isolate: undefined, opacity: undefined, blend: undefined, effects: undefined, lighting: undefined, clip: undefined,
};
const USE: Required<{ [K in keyof UseOptions]: undefined }> = { material: undefined, opacity: undefined, blend: undefined, erase: undefined, tint: undefined, multiply: undefined, name: undefined, hitPad: undefined };
const FLOW: Required<{ [K in keyof FlowOptions]: undefined }> = { x: undefined, y: undefined, gap: undefined, align: undefined, valign: undefined, name: undefined, hitPad: undefined };

function scene(draw: (d: DrawTools) => Drawing): unknown {
  const rec = new SceneRecorder({ width: 200, height: 100 }, text === undefined ? {} : { text });
  return rec.record(draw).scene.children;
}

test("style, group, use and flow options set to undefined record the scene that leaving them out records", () => {
  const draw = (o: { style: Style; group: GroupOptions; use: UseOptions; flow: { [K in keyof FlowOptions]?: undefined } }) => (d: DrawTools): Drawing => {
    const dot = d.symbol({ key: "dot" }, () => d.circle(0, 0, 3, { ...o.style, fill: "#123" }));
    return [
      d.rect(10, 10, 40, 20, { ...o.style, stroke: "#000" }),
      d.polygon([[0, 0], [20, 0], [10, 30]], { ...o.style, stroke: "#000", strokeWidth: 3 }),
      d.group(o.group, [d.line(0, 0, 10, 10, { ...o.style, stroke: "#000" })]),
      d.group({ ...o.group, rotate: 30, opacity: 0.5 }, [d.circle(5, 5, 2, { fill: "red" })]),
      d.use(dot, 20, 20, o.use),
      d.row(o.flow, [d.rect(0, 0, 10, 10, { fill: "#000" }), d.rect(0, 0, 10, 10, { fill: "#000" })]),
      d.column({ ...o.flow, x: 5, gap: 2 }, [d.rect(0, 0, 10, 10, { fill: "#000" }), d.rect(0, 0, 10, 10, { fill: "#000" })]),
    ];
  };
  assert.deepEqual(scene(draw({ style: STYLE, group: GROUP, use: USE, flow: FLOW })), scene(draw({ style: {}, group: {}, use: {}, flow: {} })));
});

test("text options set to undefined keep the defaults, in a line, a box and runs", (t) => {
  if (text === undefined) return t.skip("no text measurer");
  const draw = (o: TextOptions) => (d: DrawTools): Drawing => [
    d.text("One line", { x: 10, y: 10 }, o),
    d.text("Wrapped in a narrow box", { x: 10, y: 30, w: 60 }, { ...o, wrap: true }),
    d.text(["H", { text: "2", sub: true, fontWeight: undefined, fontStyle: undefined }, "O"], { x: 100, y: 10 }, { ...o, fontWeight: "bold", fontSize: 14 }),
    d.text("weight", { x: 100, y: 40 }, { fontWeight: Math.abs(1) > 2 ? "bold" : undefined }),
  ];
  assert.deepEqual(scene(draw(TEXT)), scene(draw({})));
  const bounds = (o: TextOptions): unknown => {
    let got: unknown;
    scene((d) => {
      got = [d.textBounds("Some text", { x: 0, y: 0 }, o), d.textWidth("Some text", o)];
      return null;
    });
    return got;
  };
  assert.deepEqual(bounds(TEXT), bounds({}));
});
