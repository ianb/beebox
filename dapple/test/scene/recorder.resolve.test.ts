// The resolve walk (returned-scene plan, chunk R1): the checks that need a
// node's ancestors run after `draw` returns, or after a symbol body records.
// Warnings still name the line of the call that made the node (testing mode
// keeps each node's stack), an effects-scale error names the node path, a
// `draw` that throws gives no walk warnings, and `keepInside` text is laid
// out under its transform and inside its box.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { Drawing, DrawTools } from "../../src/core/tea.js";
import type { TextMeasurer } from "../../src/core/text/measure.js";
import { openTextMeasurer } from "../../src/device/open.js";
import { sketchFrames } from "../../src/scene/call-site.js";
import { UnsupportedCallError } from "../../src/scene/errors.js";
import type { SceneNode, TextNode } from "../../src/scene/nodes.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";

let text: TextMeasurer | undefined;
before(async () => {
  text = await openTextMeasurer();
});

/** The line of this file the caller is on. */
function here(): number {
  const m = /recorder\.resolve\.test\.ts:(\d+):\d+/.exec(new Error("here").stack?.split("\n")[2] ?? "");
  return Number(m?.[1]);
}
/** The line of this file a message ends by naming. */
const lineIn = (message: string | undefined): number => Number(/\(at test\/scene\/recorder\.resolve\.test\.ts:(\d+):\d+\)$/.exec(message ?? "")?.[1]);

function testing(size?: { width: number; height: number }): SceneRecorder {
  return new SceneRecorder(size ?? { width: 100, height: 80 }, { audit: true, ...(text === undefined ? {} : { text }) });
}

test("light warnings found after draw name the line of the call that made the node", () => {
  let light = 0;
  let group = 0;
  let place = 0;
  const { warnings } = testing().record((d) => {
    const out: Drawing[] = [];
    out.push(d.light({ kind: "point", at: [1, 2] })); light = here();
    out.push(d.group({ name: "room", lighting: {} }, d.rect(0, 0, 10, 10, { fill: "#888" }))); group = here();
    const lamp = d.symbol({ key: "lamp", width: 10, height: 10 }, () => d.light({ kind: "point", at: [5, 5] }));
    out.push(d.use(lamp, 0, 0)); place = here();
    return out;
  });
  assert.equal(warnings.length, 3, warnings.join("\n"));
  const [l, g, p] = warnings;
  assert.match(l ?? "", /^light point at \(1,2\) is outside any lit group and does nothing/);
  assert.equal(lineIn(l), light);
  assert.match(g ?? "", /^lit group "room" has no light inside it/);
  assert.equal(lineIn(g), group);
  assert.match(p ?? "", /^use symbol "lamp": its light is outside any lit group/);
  assert.equal(lineIn(p), place);
});

test("effects under a skew are refused after draw, naming the node path; in testing mode its stack is the call's", () => {
  let line = 0;
  const draw = (d: DrawTools): Drawing => {
    return [
      d.rect(0, 0, 1, 1, { fill: "#000" }),
      d.group({ skew: [0.4 * (180 / Math.PI), 0] }, [
        d.clip([[0, 0], [5, 0], [5, 5]], ((): Drawing => {
          const drawn: Drawing[] = [];
          drawn.push(d.circle(0, 0, 1, { fill: "#000" }));
          drawn.push(d.group({ name: "g", effects: { blur: 2 } }, d.rect(0, 0, 1, 1, { fill: "#000" }))); line = here();
          return drawn;
        })()),
      ]),
    ];
  };
  const refused = (sited: boolean) => (e: unknown): boolean => {
    assert.ok(e instanceof UnsupportedCallError, String(e));
    assert.equal(e.call, "group effects under a rotated non-uniform scale or a skew");
    const path = '(effects follow axis-aligned scales and rotations with a uniform scale only) in at #2 > clip #1 > group "g"';
    assert.ok(e.message.endsWith(path), e.message);
    const first = sketchFrames(e.stack)[0];
    if (sited) assert.equal(Number(/recorder\.resolve\.test\.ts:(\d+):\d+$/.exec(first ?? "")?.[1]), line, String(e.stack));
    else assert.ok(first === undefined || !first.includes("recorder.resolve.test.ts"), String(e.stack));
    return true;
  };
  assert.throws(() => testing().record(draw), refused(true));
  assert.throws(() => new SceneRecorder({ width: 100, height: 80 }).record(draw), refused(false), "no line outside testing mode");
  assert.throws(
    () => testing().record((d) => d.group({ skew: [0.4 * (180 / Math.PI), 0] }, d.rect(0, 0, 1, 1, { fill: "#000", effects: { blur: 1 } }))),
    (e: unknown) => e instanceof UnsupportedCallError && e.call === "rect effects under a rotated non-uniform scale or a skew" && e.message.endsWith(" in at #1 > rect #1"),
  );
});

test("a draw that throws gives its error and none of the walk's warnings", () => {
  const notes: string[] = [];
  const rec = new SceneRecorder({ width: 100, height: 80 }, { audit: true, onNote: (n) => notes.push(`${n.kind}: ${n.message}`) });
  assert.throws(() => rec.record((d) => {
    const out: Drawing[] = [];
    out.push(d.light({ kind: "point", at: [1, 2] }));
    throw new Error("the sketch's own bug");
  }), /the sketch's own bug/);
  assert.deepEqual(notes, []);
  // The next frame that returns warns.
  assert.equal(rec.record((d) => d.light({ kind: "point", at: [1, 2] })).warnings.length, 1);
});

/** The scene's text nodes, in draw order, through `at` and `clip` scopes. */
function textsOf(nodes: readonly SceneNode[]): TextNode[] {
  return nodes.flatMap((n) => (n.kind === "text" ? [n] : n.kind === "at" || n.kind === "clip" || n.kind === "group" ? textsOf(n.children) : []));
}

test("keepInside text is laid out by the walk under its transform", () => {
  const options = { fontSize: 16, keepInside: true } as const;
  let width = 0;
  const { scene } = testing({ width: 200, height: 100 }).record((d) => {
    width = d.textWidth("Label", options);
    return d.group({ translate: [150, 0], scale: 2 }, d.text("Label", { x: 20, y: 25 }, options));
  });
  const [node] = textsOf(scene.children);
  assert.ok(node !== undefined);
  // In local units the right edge sits at (200 - 4 - 150) / 2.
  const x = node.lines[0]?.xs[0] ?? Number.NaN;
  assert.ok(Math.abs(x + width - 23) < 0.01, `right edge: ${x + width}`);
});

test("keepInside text in a symbol body keeps inside the symbol's box; changing the options after the call moves nothing", () => {
  const options: { fontSize: number; keepInside: true } = { fontSize: 12, keepInside: true };
  const { scene } = testing({ width: 200, height: 100 }).record((d) => {
    const card = d.symbol({ key: "card", width: 60, height: 30 }, () => {
      const parts: Drawing[] = [];
      parts.push(d.text("Off the edge", { x: 55, y: 0 }, options));
      options.fontSize = 40;
      return parts;
    });
    return d.use(card, 0, 0);
  });
  const placed = scene.children[0];
  assert.ok(placed?.kind === "use" && placed.symbol.kind === "symbol");
  const [node] = textsOf(placed.symbol.children);
  assert.ok(node !== undefined);
  assert.equal(node.fontSize, 12, "laid out with the options as they were at the call");
  assert.ok((node.lines[0]?.xs[0] ?? Number.NaN) < 55 - 20, `slid back inside the 60 px box: ${node.lines[0]?.xs[0]}`);
});

test("an effects-scale error inside a symbol body names the symbol first", () => {
  const draw = (d: DrawTools): Drawing => {
    const out: Drawing[] = [];
    for (const key of ["a", "b"]) {
      const skew = key === "b" ? 0.4 : 0;
      out.push(d.use(d.symbol({ key, width: 10, height: 10, deps: [skew] }, () => d.group({ skew: [(skew) * (180 / Math.PI), 0] }, d.rect(0, 0, 1, 1, { fill: "#000", effects: { blur: 1 } }))), 0, 0));
    }
    return out;
  };
  assert.throws(() => new SceneRecorder({ width: 100, height: 80 }).record(draw), (e: unknown) => e instanceof UnsupportedCallError && e.message.endsWith(' in symbol "b" [0.4] > at #1 > rect #1'), "the path starts at the symbol");
});
