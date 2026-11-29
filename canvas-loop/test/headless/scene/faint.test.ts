// The faint-mark warning's decisions (headless/scene/faint.ts): under 8%
// warns, each sketch line once per run, at most 8, then one line saying the
// rest are suppressed; each says where its mark is.
import assert from "node:assert/strict";
import { test } from "node:test";
import { FAINT, faintState, faintWarnings, markCenter } from "../../../src/headless/scene/faint.js";
import type { Drawing, View } from "../../../src/core/tea.js";
import type { SceneNode, ShapeNode } from "../../../src/scene/nodes.js";
import { SceneRecorder } from "../../../src/scene/recorder/view.js";

test("a mark under 8% warns with its call, its strength and its line; one at 8% does not", () => {
  const state = faintState();
  const out = faintWarnings([{ call: "line", alpha: 0.034, line: "a.ts:3:5" }, { call: "curve", alpha: FAINT, line: "a.ts:4:5" }], state);
  assert.deepEqual(out, ["faint mark (line): its paint, brush and paper grain reach only 3% opacity, so it will barely show; raise the paint's alpha or the brush's opacity, or add gesture({ faint: true }) if faint is intended (group and placement opacity are not counted, so fading with them does not warn) (at a.ts:3:5)"]);
  assert.deepEqual(faintWarnings([{ call: "line", alpha: 0.01, line: "a.ts:3:5" }], state), [], "each line once per run");
});

test("a mark drawn in a picture body names the picture version, since a shared helper's line does not say which", () => {
  const [out] = faintWarnings([{ call: "line", alpha: 0.02, line: "tree.ts:9:5", picture: 'picture "wood-oak-2" [3]' }], faintState());
  assert.ok(out?.startsWith('faint mark (line in picture "wood-oak-2" [3]): '), out);
});

test("after 8 warnings, one says the rest are suppressed, then none; a line is read only for a faint mark", () => {
  const state = faintState();
  const marks = Array.from({ length: 12 }, (_, i) => ({ call: "line", alpha: 0.01, line: `a.ts:${i}:1` }));
  const out = faintWarnings(marks, state);
  assert.equal(out.length, 9);
  assert.equal(out.at(-1), "faint marks: more marks are too faint to see; further warnings suppressed");
  assert.deepEqual(faintWarnings([{ call: "line", alpha: 0, line: "b.ts:1:1" }], state), []);
  let read = false;
  const lazy = {
    call: "line",
    alpha: 0.5,
    get line(): string {
      read = true;
      return "c.ts:1:1";
    },
  };
  faintWarnings([lazy], faintState());
  assert.equal(read, false);
});

test("a faint mark says where it is: on the canvas at the top level, in its picture's coordinates in a picture body", () => {
  const [top] = faintWarnings([{ call: "line", alpha: 0.02, line: "a.ts:3:5", center: [412.4, 233.6] }], faintState());
  assert.ok(top?.startsWith("faint mark (line centered at (412,234) in canvas coordinates): "), top);
  const [inPicture] = faintWarnings([{ call: "line", alpha: 0.02, line: "a.ts:3:5", picture: 'picture "hills" [1]', center: [900, 246] }], faintState());
  assert.ok(inPicture?.startsWith('faint mark (line in picture "hills" [1], centered at (900,246) in the picture\'s coordinates): '), inPicture);
});

test("the recorder keeps each brushed mark's transform: its center lands under the translates around it, and a picture body's starts at the picture's origin", () => {
  const rec = new SceneRecorder({ width: 200, height: 100 }, { audit: true });
  const brushed = { stroke: "#000", weight: 4, brush: "ink" } as const;
  const frame = rec.record((v: View): Drawing => [
    v.at({ translate: [100, 20] }, v.line(0, 0, 10, 0, brushed)),
    v.at({ translate: [50, 50] }, v.place(v.picture({ key: "tuft", width: 40, height: 40 }, () => v.at({ translate: [5, 5] }, v.line(0, 0, 0, 10, brushed))), 30, 0)),
  ]);
  const shapes: ShapeNode[] = [];
  const walk = (nodes: readonly SceneNode[]): void => {
    for (const n of nodes) {
      if (n.kind === "shape" && n.style.brush !== undefined) shapes.push(n);
      else if (n.kind === "at" || n.kind === "group" || n.kind === "clip") walk(n.children);
      else if (n.kind === "place" && n.picture.kind === "picture") walk(n.picture.children);
    }
  };
  walk(frame.scene.children);
  const at = shapes.map((n) => {
    const site = rec.markSite(n);
    assert.ok(site !== undefined);
    return [site.picture, markCenter(n.geom, site.matrix)];
  });
  assert.deepEqual(at, [[undefined, [105, 20]], ['picture "tuft"', [5, 10]]]);
});

test("a path's trailing move draws nothing and does not move the center; an outline with nothing drawn gives no position", () => {
  const path = { kind: "path", commands: [["move", 10, 10], ["line", 20, 10], ["move", 10000, 10000]] } as const;
  assert.deepEqual(markCenter(path, [1, 0, 0, 1, 0, 0]), [15, 10]);
  const empty = markCenter({ kind: "poly", points: [], closed: false }, [1, 0, 0, 1, 0, 0]);
  const [out] = faintWarnings([{ call: "polygon", alpha: 0.02, line: "a.ts:3:5", center: empty }], faintState());
  assert.ok(out?.startsWith("faint mark (polygon): "), out);
});

test("a small circle scaled up gets its center within a pixel", () => {
  const [x, y] = markCenter({ kind: "ellipse", x: 0, y: 0, rx: 0.5, ry: 0.5 }, [1000, 0, 0, 1000, 500, 500]);
  assert.ok(Math.abs(x - 500) < 1 && Math.abs(y - 500) < 1, `${x},${y}`);
});
