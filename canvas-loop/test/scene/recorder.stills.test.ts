// `v.still` and `under` in the recorder (plan:canvas-loop-tiles, Track 1): the
// still as a sized picture recorded once, clipped to its rectangle; what its
// draw may not do; the one frame shape `under` takes, refused by its text; the
// frame's under placement and its matrix; and only the under occurrence taking
// the empty version when the host shows the still as an image.
import assert from "node:assert/strict";
import { test } from "node:test";
import { SketchUsageError } from "../../src/core/errors.js";
import type { Drawing, StillView, StillsDecl, View } from "../../src/core/tea.js";
import type { PlaceNode, SceneNode } from "../../src/scene/nodes.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";

const usage = (message: RegExp) => (e: unknown): boolean => e instanceof SketchUsageError && message.test(e.message);

let groundRuns = 0;
const STILLS: StillsDecl = {
  ground: {
    width: 200,
    height: 100,
    draw: (v) => {
      groundRuns++;
      return [v.rect(0, 0, 200, 100, { fill: "#cde" }), v.circle(190, 50, 30, { fill: "#363" })];
    },
  },
  paper: { width: 40, height: 30, scale: 1, draw: (v) => v.rect(0, 0, v.width, v.height, { fill: `rgb(${Math.round(v.noise(1, 2) * 255)}, 0, 0)` }) },
};

const recorder = (o?: { images?: readonly string[]; stills?: StillsDecl }): SceneRecorder => new SceneRecorder({ width: 120, height: 80 }, { stills: o?.stills ?? STILLS, stillImages: new Set(o?.images), seed: 7 });
const camera = { translate: [10, 5] as const, scale: 0.5 };
const framed = (v: View, rest: Drawing): Drawing => [v.background("#dfe8d8"), v.at(camera, v.place(v.still("ground"), 4, 2, { under: true })), v.group({}, rest)];

const places = (nodes: readonly SceneNode[]): PlaceNode[] =>
  nodes.flatMap((n) => (n.kind === "place" ? [n] : n.kind === "at" || n.kind === "group" || n.kind === "clip" ? places(n.children) : []));

test("v.still is a sized picture keyed still:<name>, recorded once, its draw clipped to its rectangle", () => {
  groundRuns = 0;
  const rec = recorder();
  const first = rec.record((v) => v.place(v.still("ground"), 0, 0));
  rec.record((v) => v.place(v.still("ground"), 0, 0));
  assert.equal(groundRuns, 1, "the version is kept across frames");
  const [place] = places(first.scene.children);
  assert.ok(place?.picture.kind === "picture");
  assert.deepEqual({ key: place.picture.key, width: place.picture.width, height: place.picture.height, sized: place.picture.sized, deps: place.picture.deps }, { key: "still:ground", width: 200, height: 100, sized: true, deps: undefined });
  const [clip] = place.picture.children;
  assert.ok(clip?.kind === "clip");
  assert.deepEqual(clip.shapes, [{ kind: "poly", points: [[0, 0], [200, 0], [200, 100], [0, 100]], closed: true }]);
  assert.equal(first.under, undefined, "a plain placement is no under placement");
});

test("an undeclared name lists the declared stills; the handle has the declared size", () => {
  const rec = recorder();
  assert.throws(() => rec.record((v) => v.place(v.still("grond"), 0, 0)), usage(/v\.still\("grond"\): no still is declared with that name; the declared stills are "ground", "paper"/u));
  assert.throws(() => recorder({ stills: {} }).record((v) => v.place(v.still("ground"), 0, 0)), usage(/the sketch declares none \(export const stills/u));
  rec.record((v) => {
    const still = v.still("paper");
    assert.deepEqual([still.x, still.y, still.width, still.height], [0, 0, 40, 30]);
    return null;
  });
});

test("inside a still's draw: v.width and v.height are its size, noise has seed 0, and text, names, stills and outputs are refused", () => {
  const noise = (seed: number): number => new SceneRecorder({ width: 1, height: 1 }, { seed }).noise(1, 2);
  const rec = recorder();
  const placed = places(rec.record((v) => v.place(v.still("paper"), 0, 0)).scene.children)[0];
  assert.ok(placed?.picture.kind === "picture");
  const clip = placed.picture.children[0];
  const rect = clip?.kind === "clip" ? clip.children[0] : undefined;
  assert.ok(rect?.kind === "shape" && rect.geom.kind === "rect");
  assert.deepEqual([rect.geom.w, rect.geom.h], [40, 30]);
  assert.equal(rect.style.fill, `rgb(${Math.round(noise(0) * 255)}, 0, 0)`);
  assert.notEqual(noise(0), noise(7));
  const refused = (draw: (v: StillView) => Drawing, message: RegExp): void => {
    assert.throws(() => recorder({ stills: { s: { width: 10, height: 10, draw } } }).record((v) => v.place(v.still("s"), 0, 0)), usage(message));
  };
  // eslint-disable-next-line no-restricted-syntax -- a StillView has no `text`; the runtime refuses the call a cast reaches
  refused((v) => (v as View).text("hi", { x: 0, y: 0 }), /v\.text inside a still's draw: the image is drawn with other fonts/u);
  // eslint-disable-next-line no-restricted-syntax -- a StillView has no text measuring; the runtime refuses the call a cast reaches
  refused((v) => v.rect(0, 0, (v as View).textWidth("Bridge"), 5, { fill: "#000" }), /v\.textWidth inside a still's draw: a build measures with other fonts/u);
  // eslint-disable-next-line no-restricted-syntax -- as above
  refused((v) => v.rect(0, 0, (v as View).textBounds("Bridge", { x: 0, y: 0 }).w, 5, { fill: "#000" }), /v\.textBounds inside a still's draw/u);
  refused((v) => v.rect(0, 0, 5, 5, { fill: "#000", name: "lot" }), /still "s" holds the name "lot": a still takes no pointer and holds no text/u);
  refused((v) => v.at({ name: "zone" }, v.rect(0, 0, 5, 5, { fill: "#000" })), /holds the name "zone"/u);
  refused((v) => v.place(v.picture({ key: "named", width: 5, height: 5 }, () => v.rect(0, 0, 5, 5, { fill: "#000", name: "inner" })), 0, 0), /holds the name "inner"/u);
  // eslint-disable-next-line no-restricted-syntax -- a StillView has no `still`; the runtime refuses the call a cast reaches
  refused((v) => (v as View).place((v as View).still("s"), 0, 0), /v\.still inside a still's draw: a still does not hold another still/u);
  // eslint-disable-next-line no-restricted-syntax -- as above, for `log`
  refused((v) => ((v as View).log("x"), null), /v\.log inside the body of picture "still:s"/u);
});

test("the frame shape: background, the under placement in its v.at scopes, one plain group; the record carries its still and matrix", () => {
  const rec = recorder();
  const frame = rec.record((v) => [framed(v, [v.rect(0, 0, 5, 5, { fill: "#f00" })]), v.popup("note", { x: 1, y: 1 }, "hi")]);
  assert.deepEqual(frame.under, { still: "ground", matrix: [0.5, 0, 0, 0.5, 12, 6], multiply: undefined, background: "#dfe8d8" });
  // No background and no group: the still alone.
  assert.deepEqual(rec.record((v) => v.place(v.still("ground"), 0, 0, { under: true })).under, { still: "ground", matrix: [1, 0, 0, 1, 0, 0], multiply: undefined, background: undefined });
  // A multiply (night) is the one look the placement may take: the record carries it for the host to show over the image.
  assert.equal(rec.record((v) => v.place(v.still("ground"), 0, 0, { under: true, multiply: "#404e96" })).under?.multiply, "#404e96");
});

test("each break of the shape is one error that prints the shape", () => {
  const shape = /\.\nA frame with an under placement returns, in order \(v\.popup and v\.buttons go at the top level or in the group\):\n {2}1\. v\.background\(color\) \(optional; a plain color\)\n {2}2\. v\.at\(\{ translate, scale \}, v\.place\(v\.still\(name\), x, y, \{ under: true \}\)\) \(the v\.at is optional\)\n {2}3\. v\.group\(\{\}, \[everything else\]\)\nor drop `under` to draw the still on the canvas$/u;
  const under = (v: View): Drawing => v.place(v.still("ground"), 0, 0, { under: true });
  const cases: [string, (v: View) => Drawing, RegExp][] = [
    ["a full-canvas rect before it", (v) => [v.rect(0, 0, 120, 80, { fill: "#dfe8d8" }), under(v)], /: found a v\.rect where the under placement goes \(first, or after the background\); a rect that fills the canvas is v\.background\("#dfe8d8"\), which may come first\./u],
    ["a circle before it", (v) => [v.circle(5, 5, 4, { fill: "#000" }), under(v)], /found a v\.circle where the under placement goes .*; draw it inside the group after the under placement\./u],
    ["a gradient background", (v) => [v.background(v.linearGradient(0, 0, 1, 0, [[0, "#000"], [1, "#fff"]])), under(v)], /the leading v\.background is a gradient; it must be a plain color/u],
    ["two backgrounds", (v) => [v.background("#000"), v.background("#fff"), under(v)], /found a second v\.background where the under placement goes/u],
    ["a turn", (v) => v.at({ rotate: 0.3 }, under(v)), /the v\.at around still "ground" rotates or skews it; it may only translate and scale the same on both axes/u],
    ["a stretch", (v) => v.at({ scale: [1, 2] }, under(v)), /stretches it \(x × 1, y × 2\)/u],
    ["a flip", (v) => v.at({ scale: -1 }, under(v)), /flips it/u],
    ["a sibling in its at", (v) => v.at({}, [under(v), v.rect(0, 0, 1, 1, { fill: "#000" })]), /the v\.at around the placement holds 2 drawings; it holds the placement alone/u],
    ["a named at", (v) => v.at({ name: "cam" }, under(v)), /the v\.at around the placement has the name "cam"; name nothing there/u],
    ["a named placement", (v) => v.place(v.still("ground"), 0, 0, { under: true, name: "g" }), /the placement of still "ground" has the name "g"; a still takes no pointer/u],
    ["opacity", (v) => v.place(v.still("ground"), 0, 0, { under: true, opacity: 0.5 }), /sets opacity; an under placement takes none of opacity, blend, erase, tint or material \(multiply it may\)/u],
    ["a tint and a blend", (v) => v.place(v.still("ground"), 0, 0, { under: true, tint: "#f00", blend: "multiply" }), /sets blend, tint;/u],
    ["a loose drawing after it", (v) => [under(v), v.rect(0, 0, 1, 1, { fill: "#000" })], /found a v\.rect after the under placement; put it inside one v\.group\(\{\}, \[…\]\)/u],
    ["a camera v.at after it", (v) => [under(v), v.at({ translate: [1, 1] }, [])], /found a v\.at after the under placement/u],
    ["a group with options", (v) => [under(v), v.group({ opacity: 0.5 }, [])], /the group after the under placement has options; it is v\.group\(\{\}, …\), with none/u],
    ["two groups", (v) => [under(v), v.group({}, []), v.group({}, [])], /found a v\.group after the group; everything else goes inside the group/u],
    ["inside the group", (v) => v.group({}, under(v)), /found a v\.group where the under placement goes/u],
    ["a second under in the group", (v) => [under(v), v.group({}, under(v))], /the group holds another under placement/u],
  ];
  for (const [what, draw, why] of cases) {
    assert.throws(() => recorder().record(draw), (e: unknown) => usage(why)(e) && usage(shape)(e), what);
  }
});

test("under takes only a still, as a boolean, from draw's own tree", () => {
  const rec = recorder();
  assert.throws(() => rec.record((v) => v.place(v.picture({ key: "p", width: 2, height: 2 }, () => null), 0, 0, { under: true })), usage(/only a still \(v\.still\) can be placed under the canvas/u));
  // eslint-disable-next-line no-restricted-syntax -- a value the type refuses, as an untyped sketch could pass it
  assert.throws(() => rec.record((v) => v.place(v.still("ground"), 0, 0, { under: "yes" as unknown as boolean })), usage(/place: under must be true or false, got string/u));
  assert.throws(() => rec.record((v) => v.place(v.picture({ key: "mini", width: 10, height: 10 }, () => v.place(v.still("paper"), 0, 0, { under: true })), 0, 0)), usage(/inside the body of picture "mini": the under placement is returned from draw itself/u));
});

test("with an image, only the under occurrence takes the empty version; another placement of the same still draws live", () => {
  groundRuns = 0;
  const rec = recorder({ images: ["ground"] });
  const draw = (v: View): Drawing => framed(v, v.at({ scale: 0.1 }, v.place(v.still("ground"), 0, 0)));
  const a = rec.record(draw);
  const b = rec.record(draw);
  const [underA, miniA] = places(a.scene.children);
  const [underB] = places(b.scene.children);
  assert.ok(underA?.picture.kind === "picture" && miniA?.picture.kind === "picture");
  assert.deepEqual({ key: underA.picture.key, width: underA.picture.width, height: underA.picture.height, children: underA.picture.children }, { key: "still:ground", width: 200, height: 100, children: [] });
  assert.equal(underB?.picture, underA.picture, "the empty version is one object across frames");
  assert.equal(miniA.picture.children.length, 1, "the minimap draws the still live");
  assert.equal(groundRuns, 1);
  // A frame with only the under placement never records the still's draw.
  groundRuns = 0;
  recorder({ images: ["ground"] }).record((v) => framed(v, []));
  assert.equal(groundRuns, 0);
  // Without an image the under placement draws live.
  const live = places(recorder().record((v) => framed(v, [])).scene.children)[0];
  assert.equal(live?.picture.kind === "picture" ? live.picture.children.length : -1, 1);
});

test("an under placement returned from a picture body is refused, wherever it was made", () => {
  const rec = recorder();
  assert.throws(() => rec.record((v) => {
    const ground = v.place(v.still("ground"), 0, 0, { under: true });
    return v.place(v.picture({ key: "wrap", width: 200, height: 100 }, () => v.at({}, ground)), 0, 0);
  }), usage(/picture "wrap" holds the under placement of still "ground": the under placement is returned from draw itself/u));
});

test("a picture or pixels key in the still: namespace is refused, so no picture can stand in for a still", () => {
  const rec = recorder();
  assert.throws(() => rec.record((v) => v.place(v.picture({ key: "still:ground", width: 200, height: 100 }, () => v.rect(0, 0, 200, 100, { fill: "#f00" })), 0, 0)), usage(/picture key "still:ground": keys starting "still:" belong to v\.still; give the picture another key/u));
  assert.throws(() => rec.record((v) => v.place(v.pixels({ key: "still:paper", width: 2, height: 2 }, (im) => im.data.fill(255)), 0, 0)), usage(/pixels key "still:paper": keys starting "still:"/u));
  // The still itself still records under its key.
  const placed = places(rec.record((v) => v.place(v.still("ground"), 0, 0)).scene.children)[0];
  assert.equal(placed?.picture.key, "still:ground");
});
