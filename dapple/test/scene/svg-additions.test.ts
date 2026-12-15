import assert from "node:assert/strict";
import { test } from "node:test";
import type { Drawing, DrawTools } from "../../src/core/tea.js";
import { inPath, inPolygon } from "../../src/core/point-tests.js";
import { hitGrid, hitTest } from "../../src/scene/hit/walk.js";
import type { PixelsVersion } from "../../src/scene/nodes.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";
import { lowerScene } from "../../src/svg/lower.js";
import { serializeSvg } from "../../src/svg/serialize.js";

const photo: PixelsVersion = { kind: "pixels", key: "wide", asset: true, width: 4, height: 2, deps: undefined, data: new Uint8Array(32) };
const size = { width: 60, height: 60 };
const record = (draw: (d: DrawTools) => Drawing) => new SceneRecorder(size, { images: new Map([["wide", photo]]) }).record(draw).scene;
const svg = (scene: ReturnType<typeof record>) => serializeSvg(lowerScene(scene, { colors: () => [1, 0, 0, 1], png: () => "data:image/png;base64," }).root);
const ring = "M2 2H48V48H2 M12 12H38V38H12";
const paint = { name: "ink", fill: "red" };
const twice = [[2, 2], [48, 2], [48, 48], [2, 48], [2, 2], [48, 2], [48, 48], [2, 48]] as const;

test("polyline copies points, closes the fill and leaves the closing stroke out", () => {
  const points: [number, number][] = [[2, 2], [42, 2], [42, 42]];
  const scene = record((d) => {
    const line = d.polyline(points, { ...paint, stroke: "blue", strokeWidth: 6 });
    points[0] = [0, 50];
    return line;
  });
  assert.match(svg(scene), /<polyline [^>]*points="2,2 42,2 42,42"/u);
  assert.equal(hitTest(scene, [35, 20]).target, "ink");
  assert.equal(hitTest(scene, [40, 43]).target, undefined);
  assert.equal(hitTest(scene, [20, 22]).target, undefined);
  assert.equal(hitTest(scene, [44, 22]).target, "ink");
});

test("negative and positive windings, point and indexed grid hits, clips and group clips", () => {
  for (const data of [ring, "M2 2V48H48V2 M12 12V38H38V12"]) {
    assert.ok(inPath([25, 25], data));
    assert.ok(!inPath([25, 25], data, "evenodd"));
    for (const rule of ["nonzero", "evenodd"] as const) {
      const scenes = [
        record((d) => d.path(data, { ...paint, fillRule: rule })),
        record((d) => d.clip(data, d.rect(0, 0, 60, 60, paint), { clipRule: rule })),
        record((d) => d.group({ clip: data, clipRule: rule, isolate: true }, d.rect(0, 0, 60, 60, paint))),
      ];
      for (const scene of scenes) {
        const hits = hitGrid(scene, size).hits;
        for (const x of [7, 25, 53]) {
          const expected = x === 7 || (x === 25 && rule === "nonzero") ? "ink" : undefined;
          assert.equal(hitTest(scene, [x, 25]).target, expected);
          assert.equal(hits[25 * size.width + x]?.target, expected);
        }
      }
    }
  }
  assert.ok(inPolygon([25, 25], twice));
  assert.ok(!inPolygon([25, 25], twice, "evenodd"));
  for (const call of ["polygon", "polyline"] as const) {
    const scene = record((d) => d[call](twice, { ...paint, fillRule: "evenodd" }));
    assert.equal(hitTest(scene, [25, 25]).target, undefined);
    assert.match(svg(scene), /fill-rule="evenodd"/u);
  }
});

test("SVG keeps the clip rule on each child and distinguishes definitions by rule", () => {
  const scene = record((d) => [
    d.clip(ring, d.path(ring, { ...paint, fillRule: "evenodd" })),
    d.clip(ring, d.rect(0, 0, 60, 60, paint), { clipRule: "evenodd" }),
    d.group({ clip: [ring, "M5 5H20V20H5"], clipRule: "evenodd" }, d.rect(0, 0, 60, 60, { ...paint, name: "union" })),
  ]);
  const text = svg(scene);
  assert.equal(text.match(/<clipPath /gu)?.length, 3);
  assert.equal(text.match(/<path [^>]*clip-rule="evenodd"/gu)?.length, 3);
  assert.match(text, /<path [^>]*fill-rule="evenodd"/u);
  assert.equal(hitTest(scene, [7, 7]).target, "union");
  assert.equal(hitTest(scene, [16, 16]).target, "union");
  assert.equal(hitTest(scene, [25, 25]).target, undefined);
});

test("image meet and slice honor all nine SVG alignments, including a bare alignment", () => {
  const align = ["Min", "Mid", "Max"] as const;
  for (const [i, h] of align.entries()) for (const [j, v] of align.entries()) {
    const a = `x${h}Y${v}` as const;
    record((view) => {
      const draw = (width: number, height: number) => view.image("wide", { width, height, preserveAspectRatio: a });
      const tall = draw(20, 20);
      const wide = draw(60, 20);
      assert.equal(view.bounds(tall)?.y, j * 5);
      assert.equal(view.bounds(wide)?.x, i * 10);
      return [tall, wide];
    });
    for (const width of [20, 60]) {
      const scene = record((view) => view.image("wide", { width, height: 20, preserveAspectRatio: `${a} slice` }));
      const clip = scene.children[0];
      assert.ok(clip?.kind === "clip");
      const at = clip.children[0];
      assert.ok(at?.kind === "at");
      assert.deepEqual(at.matrix, width === 20 ? [10, 0, 0, 10, 0 - i * 10, 0] : [15, 0, 0, 15, 0, 0 - j * 5]);
    }
  }
});

test("fitted image hits exclude letterboxes and cropped pixels, SVG preserves fractional origins", () => {
  const box = { x: 10.25, y: 10, width: 20, height: 20, name: "photo" };
  const meet = record((d) => d.image("wide", box));
  assert.equal(hitTest(meet, [20, 12]).target, undefined);
  assert.equal(hitTest(meet, [20, 16]).target, "photo");
  assert.match(svg(meet), /matrix\(5 0 0 5 10\.25 15\)/u);
  assert.doesNotMatch(svg(meet), /translate\(/u);
  const slice = record((d) => d.image("wide", { ...box, preserveAspectRatio: "xMaxYMid slice" }));
  assert.equal(hitTest(slice, [9, 20]).target, undefined);
  assert.equal(hitTest(slice, [11, 20]).target, "photo");
  assert.match(svg(slice), /<clipPath /u);
  const stretch = record((d) => d.image("wide", { ...box, preserveAspectRatio: "none" }));
  assert.match(svg(stretch), /matrix\(5 0 0 10 10\.25 10\)/u);
  assert.equal(hitTest(stretch, [20, 12]).target, "photo");
  const empty = record((d) => d.image("wide", { ...box, width: 0, preserveAspectRatio: "xMinYMin slice" }));
  assert.equal(hitTest(empty, [10.25, 20]).target, undefined);
});

test("bad rules, misspellings and invalid image boxes fail at the call", () => {
  assert.throws(() => record((d) => d.polyline([[0, NaN]], paint)), /polyline.*finite/u);
  assert.throws(() => record((d) => d.path(ring, { ...paint, ...{ clipRule: "evenodd" } })), /unknown style key "clipRule"/u);
  assert.throws(() => record((d) => d.group({ clipRule: "evenodd", isolate: true }, [])), /clipRule needs clip/u);
  // @ts-expect-error Check JavaScript inputs too.
  assert.throws(() => record((d) => d.clip(ring, [], { clipRule: "evenOdd" })), /clipRule.*evenodd/u);
  // @ts-expect-error Check JavaScript inputs too.
  assert.throws(() => record((d) => d.polygon(twice, { fillRule: "even-odd" })), /fillRule.*evenodd/u);
  // @ts-expect-error Bare slice is not an SVG alignment.
  assert.throws(() => record((d) => d.image("wide", { width: 5, height: 5, preserveAspectRatio: "slice" })), /preserveAspectRatio/u);
  assert.throws(() => record((d) => d.image("wide", { width: -1, height: 5 })), /width/u);
});
