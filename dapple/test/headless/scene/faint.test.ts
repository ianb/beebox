// The faint-mark warning's decisions (headless/scene/faint.ts): under 8%
// warns, each sketch line once per run, at most 8, then one line saying the
// rest are suppressed; each says where its mark is.
import assert from "node:assert/strict";
import { test } from "node:test";
import { FAINT, faintState, faintWarnings, markCenter } from "../../../src/headless/scene/faint.js";
import type { Drawing, DrawTools } from "../../../src/core/tea.js";
import type { SceneNode, ShapeNode } from "../../../src/scene/nodes.js";
import { SceneRecorder } from "../../../src/scene/recorder/view.js";

test("a mark under 8% warns with its call, its strength and its line; one at 8% does not", () => {
  const state = faintState();
  const out = faintWarnings([{ call: "line", alpha: 0.034, line: "a.ts:3:5" }, { call: "curve", alpha: FAINT, line: "a.ts:4:5" }], state);
  assert.deepEqual(out, ["faint mark (line): peak opacity 3% after paint, brush and paper grain, before shape or group fades. If the mark is hard to see, raise paint alpha or brush opacity. For intentional texture use gesture: { faint: true } (docs/perf.md#faint-marks) (at a.ts:3:5)"]);
  assert.deepEqual(faintWarnings([{ call: "line", alpha: 0.01, line: "a.ts:3:5" }], state), [], "each line once per run");
});

test("a faint mark inside a clip says so, since the clip may be the cause", () => {
  const [out] = faintWarnings([{ call: "line", alpha: 0.034, line: "a.ts:3:5", clipped: true }], faintState());
  assert.match(out ?? "", /before shape or group fades\. The mark is inside a clip, which may show only its edge\. If the mark/);
});

test("a mark drawn in a symbol body names the symbol version, since a shared helper's line does not say which", () => {
  const [out] = faintWarnings([{ call: "line", alpha: 0.02, line: "tree.ts:9:5", symbol: 'symbol "wood-oak-2" [3]' }], faintState());
  assert.ok(out?.startsWith('faint mark (line in symbol "wood-oak-2" [3]): '), out);
});

test("after 8 warnings, one says the rest are suppressed, then none; a line is read only for a faint mark", () => {
  const state = faintState();
  const marks = Array.from({ length: 12 }, (_, i) => ({ call: "line", alpha: 0.01, line: `a.ts:${i}:1` }));
  const out = faintWarnings(marks, state);
  assert.equal(out.length, 9);
  assert.equal(out.at(-1), "faint marks: more marks have low peak opacity. Further warnings suppressed (docs/perf.md#faint-marks)");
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

test("a faint mark says where it is: on the canvas at the top level, in its symbol's coordinates in a symbol body", () => {
  const [top] = faintWarnings([{ call: "line", alpha: 0.02, line: "a.ts:3:5", center: [412.4, 233.6] }], faintState());
  assert.ok(top?.startsWith("faint mark (line centered at (412,234) in canvas coordinates): "), top);
  const [inSymbol] = faintWarnings([{ call: "line", alpha: 0.02, line: "a.ts:3:5", symbol: 'symbol "hills" [1]', center: [900, 246] }], faintState());
  assert.ok(inSymbol?.startsWith('faint mark (line in symbol "hills" [1], centered at (900,246) in the symbol\'s coordinates): '), inSymbol);
});

test("the recorder keeps each brushed mark's transform: its center lands under the translates around it, and a symbol body's starts at the symbol's origin", () => {
  const rec = new SceneRecorder({ width: 200, height: 100 }, { audit: true });
  const brushed = { stroke: "#000", strokeWidth: 4, brush: "ink" } as const;
  const tick = rec.record((d: DrawTools): Drawing => [
    d.group({ translate: [100, 20] }, d.line(0, 0, 10, 0, brushed)),
    d.group({ translate: [50, 50] }, d.use(d.symbol({ key: "tuft", width: 40, height: 40 }, () => d.group({ translate: [5, 5] }, d.line(0, 0, 0, 10, brushed))), 30, 0)),
  ]);
  const shapes: ShapeNode[] = [];
  const walk = (nodes: readonly SceneNode[]): void => {
    for (const n of nodes) {
      if (n.kind === "shape" && n.style.brush !== undefined) shapes.push(n);
      else if (n.kind === "at" || n.kind === "group" || n.kind === "clip") walk(n.children);
      else if (n.kind === "use" && n.symbol.kind === "symbol") walk(n.symbol.children);
    }
  };
  walk(tick.scene.children);
  const at = shapes.map((n) => {
    const site = rec.markSite(n);
    assert.ok(site !== undefined);
    return [site.symbol, markCenter(n.geom, site.matrix)];
  });
  assert.deepEqual(at, [[undefined, [105, 20]], ['symbol "tuft"', [5, 10]]]);
});

test("a path's trailing move draws nothing and does not move the center; an outline with nothing drawn gives no position", () => {
  const path = { kind: "path", commands: [["M", 10, 10], ["L", 20, 10], ["M", 10000, 10000]] } as const;
  assert.deepEqual(markCenter(path, [1, 0, 0, 1, 0, 0]), [15, 10]);
  const empty = markCenter({ kind: "poly", points: [], closed: false }, [1, 0, 0, 1, 0, 0]);
  const [out] = faintWarnings([{ call: "polygon", alpha: 0.02, line: "a.ts:3:5", center: empty }], faintState());
  assert.ok(out?.startsWith("faint mark (polygon): "), out);
});

test("a small circle scaled up gets its center within a pixel", () => {
  const [x, y] = markCenter({ kind: "ellipse", x: 0, y: 0, rx: 0.5, ry: 0.5 }, [1000, 0, 0, 1000, 500, 500]);
  assert.ok(Math.abs(x - 500) < 1 && Math.abs(y - 500) < 1, `${x},${y}`);
});

test("isolated faint bristles in a painted texture are quiet, but a weak batch or a different helper still warns", () => {
  const mark = { bristle: true, line: "a.ts:3:5", call: "curve", symbol: 'symbol "canal"', alpha: 0.003 };
  const batch = Array.from({ length: 30 }, (_, i) => ({ ...mark, alpha: i < 2 ? 0 : 0.8 }));
  const state = faintState();
  assert.deepEqual(faintWarnings(batch, state), []);
  assert.match(faintWarnings([...batch, { ...mark, line: "b.ts:2:1" }], state)[0] ?? "", /peak opacity <1%.*b.ts:2:1/u);
  batch[2] = mark;
  assert.match(faintWarnings(batch, state)[0] ?? "", /peak opacity 0%.*a.ts:3:5/u);
  assert.equal(faintWarnings(batch.slice(0, 29), faintState()).length, 1);
});
