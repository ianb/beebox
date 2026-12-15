// Names on drawings (plan:dapple-layout-text-hits.subplan, chunk B1):
// `name` on a style, text, group, use and flow options is kept on the
// node, not in the resolved style, and survives the resolve walk. A bad name
// throws at the call; scope and placement options refuse unknown keys, and a
// `hit` key is told that every name is a target. A `--scene` outline prints
// each name on its node's line (chunk B2).
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { SketchUsageError } from "../../src/core/errors.js";
import type { Drawing, DrawTools } from "../../src/core/tea.js";
import type { TextMeasurer } from "../../src/core/text/measure.js";
import { openTextMeasurer } from "../../src/device/open.js";
import type { SceneNode } from "../../src/scene/nodes.js";
import { sceneOutline } from "../../src/scene/outline/describe.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";

let text: TextMeasurer | undefined;
before(async () => {
  text = await openTextMeasurer();
});

function nodes(draw: (d: DrawTools) => Drawing): readonly SceneNode[] {
  if (text === undefined) throw new Error("no text measurer");
  return new SceneRecorder({ width: 300, height: 200 }, { text }).record(draw).scene.children;
}

function nameOf(n: SceneNode | undefined): string | undefined {
  return n !== undefined && (n.kind === "shape" || n.kind === "text" || n.kind === "at" || n.kind === "group" || n.kind === "use") ? n.name : undefined;
}

const usage = (re: RegExp) => (e: unknown): boolean => e instanceof SketchUsageError && re.test(e.message);

test("each call keeps its name on the node, and the style keeps none", () => {
  const got = nodes((d) => {
    const pic = d.symbol({ key: "p", width: 10, height: 10 }, () => d.rect(0, 0, 10, 10, { fill: "#000" }));
    return [
      d.rect(0, 0, 10, 10, { fill: "#000", name: "box" }),
      d.text("Hi", { x: 10, y: 10 }, { name: "hi" }),
      d.group({ translate: [5, 5], name: "moved" }, []),
      d.group({ name: "tray", isolate: true }, []),
      d.use(pic, 20, 20, { name: "card" }),
      d.row({ gap: 4, name: "tally" }, [d.rect(0, 0, 4, 4, { fill: "#000" })]),
      d.circle(0, 0, 4, { fill: "#000" }),
    ];
  });
  assert.deepEqual(got.map(nameOf), ["box", "hi", "moved", "tray", "card", "tally", undefined]);
  const shape = got[0];
  assert.ok(shape?.kind === "shape" && !("name" in shape.style), "the resolved style has no name");
});

test("the resolve walk keeps names: a container copied for its children, and keepInside text laid out again", () => {
  const [at] = nodes((d) => d.group({ translate: [290, 10], name: "corner" }, d.text("A long label", { x: 0, y: 0 }, { keepInside: true, name: "label" })));
  assert.ok(at?.kind === "at");
  const inner = at.children[0];
  assert.equal(at.name, "corner");
  assert.ok(inner?.kind === "text");
  assert.ok(inner.box.x < 0, `laid out again inside the canvas: ${inner.box.x}`);
  assert.equal(inner.name, "label");
});

test("a name that is empty or not a string throws at the call, naming it", () => {
  const bad = (draw: (d: DrawTools) => unknown, re: RegExp): void => {
    assert.throws(() => nodes((d) => {
      draw(d);
      return null;
    }), usage(re));
  };
  const nameless = { name: "" };
  // Passed through a variable, past the types, as a sketch can.
  const numbered: object = { name: 5 };
  bad((d) => d.rect(0, 0, 1, 1, { fill: "#000", name: "" }), /rect: name must be a non-empty string \(got ""\)/);
  bad((d) => d.text("x", { x: 0, y: 0 }, numbered), /text: name must be a non-empty string \(got number\)/);
  bad((d) => d.group(nameless, []), /group: name must be a non-empty string/);
  bad((d) => d.group({ ...nameless, isolate: true }, []), /group: name must be a non-empty string/);
  bad((d) => d.column(numbered, []), /column: name must be a non-empty string/);
  bad((d) => d.use(d.symbol({ key: "p", width: 1, height: 1 }, () => null), 0, 0, nameless), /use: name must be a non-empty string/);
});

test("group, use and style refuse unknown keys; hit: true is told every name is a target", () => {
  const hit: object = { hit: true };
  const rotation: object = { rotation: 1 };
  const cases: [(d: DrawTools) => unknown, RegExp][] = [
    [(d) => d.group({ ...hit, isolate: true }, []), /group: unknown option "hit" \(name, hitPad, translate, rotate, scale, skew, matrix, pivot, isolate, opacity, blend, effects, lighting, clip, clipRule\); there is no hit flag: every name is a target/],
    [(d) => d.group(hit, []), /group: unknown option "hit" \(name, .*\); there is no hit flag/],
    [(d) => d.use(d.symbol({ key: "p", width: 1, height: 1 }, () => null), 0, 0, hit), /use: unknown option "hit" \(name, hitPad, material, opacity, blend, erase, tint, multiply\); there is no hit flag/],
    [(d) => d.rect(0, 0, 1, 1, hit), /rect: unknown style key "hit" .*; there is no hit flag/],
    [(d) => d.group(rotation, []), /group: unknown option "rotation"/],
  ];
  for (const [draw, re] of cases) {
    assert.throws(() => nodes((d) => {
      draw(d);
      return null;
    }), usage(re));
  }
});

test("a scene outline prints each name after its node's first word", () => {
  if (text === undefined) throw new Error("no text measurer");
  const { scene } = new SceneRecorder({ width: 300, height: 200 }, { text }).record((d) => [
    d.group({ translate: [10, 10], name: "pan-left" }, [d.circle(0, 0, 4, { fill: "#000", name: "weight-2" }), d.rect(0, 0, 4, 4, { fill: "#000" })]),
    d.text("Reset", { x: 0, y: 0 }, { name: "reset" }),
    d.group({ name: "tray", isolate: true }, []),
  ]);
  const lines = sceneOutline(scene).split("\n").map((l) => l.trim());
  assert.match(lines[1] ?? "", /^at "pan-left" \[/);
  assert.match(lines[2] ?? "", /^circle "weight-2" /);
  assert.match(lines[3] ?? "", /^rect \(/);
  assert.match(lines[4] ?? "", /^text "reset" "Reset" /);
  assert.match(lines[5] ?? "", /^group "tray" opacity /);
});

test("style.opacity is a unit number on the shape and defaults to one", () => {
  const scene = nodes(d => [d.circle(1, 1, 1, { fill: "red" }), d.rect(0, 0, 2, 2, { fill: "red", opacity: 0.35 })]);
  assert.deepEqual(scene.map(n => n.kind === "shape" && n.style.opacity), [1, 0.35]);
  for (const opacity of [-1, 1.01, Number.NaN, Infinity]) {
    assert.throws(() => nodes(d => d.circle(1, 1, 1, { opacity })), usage(/circle: style.opacity must be a number in 0..1, got/u));
  }
});
