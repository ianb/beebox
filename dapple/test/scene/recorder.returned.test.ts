// The returned form (returned-scene plan, chunk R2): drawing calls return
// nodes, containers take their children as values, and `draw` returns its drawing.
// Children are flattened into a list the node owns; a node belongs to the
// frame that made it; a `draw` that returns nothing is the retired statement
// form; testing mode warns of a node made and never returned; paper is a
// container, and a symbol takes its own paper.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { SketchUsageError } from "../../src/core/errors.js";
import type { Drawing, DrawingNode, DrawTools } from "../../src/core/tea.js";
import type { TextMeasurer } from "../../src/core/text/measure.js";
import { openTextMeasurer } from "../../src/device/open.js";
import { RemovedCallError } from "../../src/scene/errors.js";
import type { SceneNode, TextNode } from "../../src/scene/nodes.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";

let text: TextMeasurer | undefined;
before(async () => {
  text = await openTextMeasurer();
});

const FILL = { fill: "#000" } as const;
const PENCIL = { stroke: "#000", brush: "pencil" } as const;

/** The line of this file the caller is on. */
function here(): number {
  const m = /recorder\.returned\.test\.ts:(\d+):\d+/.exec(new Error("here").stack?.split("\n")[2] ?? "");
  return Number(m?.[1]);
}

function testing(size?: { width: number; height: number }): SceneRecorder {
  return new SceneRecorder(size ?? { width: 100, height: 80 }, { audit: true, ...(text === undefined ? {} : { text }) });
}

const never = (): boolean => false;

/** Each node's kind (or shape call), nested lists for children. */
function shapeOf(nodes: readonly SceneNode[]): unknown[] {
  return nodes.map((n) => {
    switch (n.kind) {
      case "shape":
        return n.call;
      case "at":
      case "group":
      case "clip":
        return [n.kind, shapeOf(n.children)];
      case "mask":
        return ["mask", shapeOf(n.mask), shapeOf(n.body)];
      case "text":
      case "use":
      case "light":
      case "background":
      case "debug":
        return n.kind;
    }
  });
}

test("children: nested lists are flattened, and null, undefined and false are skipped", () => {
  const { scene } = new SceneRecorder({ width: 10, height: 10 }).record((d) => [
    d.rect(0, 0, 1, 1, FILL),
    [null, [d.circle(0, 0, 1, FILL), [undefined, false]], []],
    d.group({ isolate: true }, [[d.line(0, 0, 1, 1, PENCIL)], null, never() && d.rect(0, 0, 1, 1, FILL)]),
    d.group({ rotate: 1 * (180 / Math.PI) }, d.ellipse(0, 0, 1, 1, FILL)),
  ]);
  assert.deepEqual(shapeOf(scene.children), ["rect", "circle", ["group", ["line"]], ["at", ["ellipse"]]]);
});

test("children: a number, a string, true and a plain object are refused at the call", () => {
  const rec = new SceneRecorder({ width: 10, height: 10 });
  // Each refused value goes in untyped (the types refuse them first), as from a sketch compiled without types.
  const refused: [string, (d: DrawTools) => unknown, RegExp][] = [
    ["number", (d) => d.group({ isolate: true }, identity([0])), /group: a child must be a drawing .* got the number 0 \(a condition like `count && d\.rect\(…\)`/],
    ["string", (d) => d.group({}, identity(["label"])), /group: .* got the string "label"/],
    ["true", (d) => d.clip([[0, 0], [1, 0], [1, 1]], identity([true])), /clip: .* got true/],
    ["object", (d) => d.mask(identity([{ kind: "shape" }]), []), /mask: .* got an object that is not a drawing/],
    ["root", () => [v0()], /draw: .* got an object that is not a drawing/],
  ];
  for (const [what, draw, message] of refused) assert.throws(() => rec.record(draw), (e: unknown) => e instanceof SketchUsageError && message.test(e.message), what);
});

test("MIGRATION-HINT containers reject a body function and suggest a list", () => {
  const rec = new SceneRecorder({ width: 10, height: 10 });
  for (const call of ["plain", "group", "clip", "mask"] as const) {
    const draw = (d: DrawTools): unknown => {
      const body = (): void => undefined;
      switch (call) {
        case "plain":
          return d.group({}, identity(body));
        case "group":
          return d.group({ isolate: true }, identity(body));
        case "clip":
          return d.clip([[0, 0], [1, 0], [1, 1]], identity(body));
        case "mask":
          return d.mask(identity(body), []);
      }
    };
    assert.throws(() => rec.record(draw), (e: unknown) => e instanceof RemovedCallError && e.call === `${call === "plain" ? "group" : call}(${call === "mask" ? "mask art" : "options"}, body function)` && e.replacement.includes("as a list"), call);
  }
});

/** An object that looks like a node but was not made by a drawing call. */
function v0(): object {
  return { kind: "shape", call: "rect" };
}
/** Hands a value through untyped, as a sketch compiled without types would. */
function identity(x: unknown): Drawing {
  return Reflect.apply((y: Drawing) => y, undefined, [x]);
}

test("children are copied at construction: changing the list afterwards changes nothing", () => {
  const { scene } = new SceneRecorder({ width: 10, height: 10 }).record((d) => {
    const kids: DrawingNode[] = [d.rect(0, 0, 1, 1, FILL)];
    const group = d.group({ isolate: true }, kids);
    kids.push(d.circle(0, 0, 1, FILL));
    kids.length = 0;
    return [group, kids];
  });
  assert.deepEqual(shapeOf(scene.children), [["group", ["rect"]]]);
});

test("a node may appear twice in its frame; a node from an earlier draw is refused, in a container and at the root", () => {
  const rec = new SceneRecorder({ width: 10, height: 10 });
  let kept: DrawingNode | undefined;
  const { scene } = rec.record((d) => {
    kept = d.rect(0, 0, 1, 1, FILL);
    return [kept, d.group({ translate: [2, 0] }, kept)];
  });
  assert.deepEqual(shapeOf(scene.children), ["rect", ["at", ["rect"]]]);
  const earlier = /this drawing was made in an earlier draw; make it again in draw, or record it once as a symbol/;
  assert.throws(() => rec.record(() => kept ?? null), (e: unknown) => e instanceof SketchUsageError && earlier.test(e.message));
  assert.throws(() => rec.record((d) => d.group({ isolate: true }, kept ?? null)), (e: unknown) => e instanceof SketchUsageError && /^.*group: this drawing/.test(e.message));
});

test("MIGRATION-HINT a draw that returns undefined is the retired statement form, whatever it made; null, false and [] draw nothing", () => {
  const rec = new SceneRecorder({ width: 10, height: 10 });
  const statements = (d: DrawTools): void => void d.rect(0, 0, 1, 1, FILL);
  assert.throws(
    () => rec.record(statements),
    (e: unknown) => e instanceof RemovedCallError && e.call === "drawing calls as statements" && e.replacement.startsWith("return the drawing from draw"),
  );
  const nothing = (): void => {};
  assert.throws(() => rec.record(nothing), RemovedCallError, "nothing made");
  for (const empty of [null, false, []]) assert.deepEqual(rec.record(() => empty).scene.children, []);
});

test("testing mode warns once per line of a node made and not returned, at most 8 lines a frame", () => {
  let line = 0;
  const rec = testing();
  const draw = (d: DrawTools): Drawing => {
    const kept = d.rect(0, 0, 1, 1, FILL);
    for (let i = 0; i < 3; i++) {
      d.circle(i, 0, 1, FILL); line = here();
    }
    return kept;
  };
  assert.deepEqual(rec.record(draw).warnings, [`d.circle made a drawing that was not returned; put it in the list draw returns, or in a container's children (docs/draw-basics.md#mistakes-and-what-you-see) (at test/scene/recorder.returned.test.ts:${line}:9)`]);
  assert.deepEqual(rec.record(draw).warnings, [], "a line warns once per run");
  const many = testing().record((d) => {
    d.rect(0, 0, 1, 1, FILL); d.rect(0, 0, 1, 1, FILL); d.rect(0, 0, 1, 1, FILL);
    d.rect(0, 0, 1, 1, FILL); d.rect(0, 0, 1, 1, FILL); d.rect(0, 0, 1, 1, FILL);
    d.rect(0, 0, 1, 1, FILL); d.rect(0, 0, 1, 1, FILL); d.rect(0, 0, 1, 1, FILL);
    d.rect(0, 0, 1, 1, FILL); d.rect(0, 0, 1, 1, FILL);
    return null;
  });
  assert.equal(many.warnings.length, 8);
  // Statements share a line; the column tells them apart.
  assert.ok(many.warnings.every((w) => w.startsWith("d.rect made a drawing that was not returned")));
});

test("made and not returned: a node inside an unreturned container warns only for the container; symbol bodies and the frame may trade nodes", () => {
  const scoped = testing().record((d) => {
    d.group({ name: "lost", isolate: true }, [d.rect(0, 0, 1, 1, FILL), d.circle(0, 0, 1, FILL)]);
    return null;
  });
  assert.equal(scoped.warnings.length, 1);
  assert.match(scoped.warnings[0] ?? "", /^d\.group made a drawing that was not returned/);
  const traded = testing().record((d) => {
    const outer = d.rect(0, 0, 1, 1, FILL);
    let inner: DrawingNode | undefined;
    const p = d.symbol({ key: "trade", width: 4, height: 4 }, () => {
      inner = d.circle(0, 0, 1, FILL);
      return outer;
    });
    return [d.use(p, 0, 0), inner ?? null];
  });
  assert.deepEqual(traded.warnings, [], "a frame node returned by a body, and a body node returned by the frame, are drawn");
  const unplaced = testing().record((d) => {
    d.symbol({ key: "stray", width: 4, height: 4 }, () => {
      d.line(0, 0, 1, 1, PENCIL);
      return null;
    });
    return null;
  });
  assert.match(unplaced.warnings.join("\n"), /^d\.line made a drawing that was not returned/);
});

test("made and not returned: a draw that throws gives its error and no such warning; the next frame starts clean", () => {
  const rec = testing();
  assert.throws(() =>
    rec.record((d) => {
      d.rect(0, 0, 1, 1, FILL);
      throw new SketchUsageError({ detail: "boom" });
    }),
  /boom/);
  assert.deepEqual(rec.record((d) => d.circle(0, 0, 1, FILL)).warnings, []);
});

test("a re-record of a kept symbol (testing mode) counts no node as made", () => {
  const rec = testing();
  const draw = (d: DrawTools): Drawing => d.use(d.symbol({ key: "k", width: 4, height: 4 }, () => d.rect(0, 0, 1, 1, FILL)), 0, 0);
  assert.deepEqual(rec.record(draw).warnings, []);
  assert.deepEqual(rec.record(draw).warnings, [], "the second frame re-records the body and compares");
});

test("a symbol's paper option is part of its version; placed in a paper container with other paper, a brushed symbol hints once", () => {
  const rec = testing();
  let line = 0;
  const brushed = (d: DrawTools, paper?: { seed: number }): Drawing => {
    const p = d.symbol({ key: "b", width: 4, height: 4, ...(paper === undefined ? {} : { paper }) }, () => d.line(0, 0, 4, 4, PENCIL));
    const node = d.use(p, 0, 0); line = here();
    return node;
  };
  const first = rec.record((d) => d.paper({ seed: 5 }, brushed(d)));
  assert.deepEqual(first.warnings, []);
  assert.deepEqual(first.hints, [`symbol "b" keeps its own paper (its paper option, default the default paper) but is placed inside a d.paper container with other paper; to draw it on that paper, pass the same settings as the symbol's paper option (at test/scene/recorder.returned.test.ts:${line}:20)`]);
  const placed = first.scene.children[0];
  assert.ok(placed?.kind === "use" && placed.symbol.kind === "symbol");
  const [stroke] = placed.symbol.children;
  assert.ok(stroke?.kind === "shape");
  assert.equal(stroke.style.brush?.paper.seed, 1, "the symbol keeps the default paper");
  const matched = rec.record((d) => d.paper({ seed: 5 }, brushed(d, { seed: 5 })));
  assert.deepEqual(matched.hints, []);
  const kept = matched.scene.children[0];
  assert.ok(kept?.kind === "use" && kept.symbol.kind === "symbol" && kept.symbol.paper.seed === 5);
  const plain = rec.record((d) => d.paper({ seed: 5 }, d.use(d.symbol({ key: "plain", width: 4, height: 4 }, () => d.rect(0, 0, 1, 1, FILL)), 0, 0)));
  assert.deepEqual(plain.hints, [], "a symbol that reads no paper does not hint");
  const unscoped = testing().record((d) => brushed(d, { seed: 5 }));
  assert.deepEqual(unscoped.hints, [], "a symbol with its own paper placed outside any paper container does not hint");
  const inner = testing().record((d) => d.paper({ seed: 5 }, d.use(d.symbol({ key: "inner", width: 4, height: 4 }, () => d.paper({ seed: 5 }, d.line(0, 0, 4, 4, PENCIL))), 0, 0)));
  assert.deepEqual(inner.hints, [], "a symbol whose strokes take the outer paper from a container in its body does not hint");
});

test("a paper container sets brushed strokes and effects inside it, leaves no node, and is laid out like its children", () => {
  const { scene } = new SceneRecorder({ width: 10, height: 10 }).record((d) => [
    d.rect(0, 0, 1, 1, { ...FILL, effects: { paper: 0.5 } }),
    d.paper({ seed: 4, contrast: 0.2 }, [
      d.line(0, 0, 1, 1, PENCIL),
      d.group({ translate: [1, 1] }, d.rect(0, 0, 1, 1, { ...FILL, effects: { paper: 0.5 } })),
      d.rect(0, 0, 1, 1, FILL),
    ]),
  ]);
  assert.deepEqual(shapeOf(scene.children), ["rect", "line", ["at", ["rect"]], "rect"]);
  const [outside, line, at, plain] = scene.children;
  assert.ok(outside?.kind === "shape" && line?.kind === "shape" && at?.kind === "at" && plain?.kind === "shape");
  const inner = at.children[0];
  assert.ok(inner?.kind === "shape");
  assert.equal(outside.style.effectsPaper?.seed, 1);
  assert.deepEqual(line.style.brush?.paper, { scale: 3, contrast: 0.2, seed: 4 });
  assert.deepEqual(inner.style.effectsPaper, { scale: 3, contrast: 0.2, seed: 4 }, "an effect-only shape gets the container's paper too");
  assert.equal(plain.style.effectsPaper, undefined);
});

test("keepInside text placed under two transforms is laid out once for each", () => {
  const options = { fontSize: 16, keepInside: true } as const;
  const { scene } = testing({ width: 200, height: 100 }).record((d) => {
    const label = d.text("Label", { x: 180, y: 25 }, options);
    return [d.group({ translate: [0, 0] }, label), d.group({ translate: [-100, 0] }, label)];
  });
  const xs = scene.children.map((n) => (n.kind === "at" && n.children[0]?.kind === "text" ? textX(n.children[0]) : Number.NaN));
  assert.ok(xs[0] !== undefined && xs[1] !== undefined && xs[0] < 180, `kept inside at the right edge: ${xs[0]}`);
  assert.equal(xs[1], 180, "moved left, it fits where it was asked for");
});

function textX(n: TextNode): number {
  return n.lines[0]?.xs[0] ?? Number.NaN;
}

test("made and not returned: a frame node returned by a kept symbol's body is drawn on every frame, re-record included", () => {
  const rec = testing();
  const draw = (d: DrawTools): Drawing => {
    const outer = d.rect(0, 0, 1, 1, FILL);
    return d.use(d.symbol({ key: "kept", width: 4, height: 4 }, () => outer), 0, 0);
  };
  assert.deepEqual(rec.record(draw).warnings, []);
  assert.deepEqual(rec.record(draw).warnings, [], "the second frame re-records the body, which takes the outer node");
});

test("made and not returned: lines warned before do not use up a frame's allowance of 8", () => {
  const rec = testing();
  const drawn: number[] = [];
  for (let frame = 0; frame < 3; frame++) {
    const { warnings } = rec.record((d) => {
      d.rect(0, 0, 1, 1, FILL); d.rect(1, 0, 1, 1, FILL); d.rect(2, 0, 1, 1, FILL); d.rect(3, 0, 1, 1, FILL);
      d.rect(4, 0, 1, 1, FILL); d.rect(5, 0, 1, 1, FILL); d.rect(6, 0, 1, 1, FILL); d.rect(7, 0, 1, 1, FILL);
      d.circle(0, 0, 1, FILL);
      return null;
    });
    drawn.push(warnings.length);
    if (frame === 1) assert.match(warnings.join("\n"), /^d\.circle made a drawing/);
  }
  assert.deepEqual(drawn, [8, 1, 0]);
});
