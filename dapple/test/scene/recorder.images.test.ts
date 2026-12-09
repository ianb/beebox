// `v.image(name)`: the decoded image the sketch declared, as a frame's Picture.
import assert from "node:assert/strict";
import { test } from "node:test";
import { SketchUsageError } from "../../src/core/errors.js";
import type { Picture, View } from "../../src/core/tea.js";
import { RemovedCallError } from "../../src/scene/errors.js";
import type { PixelsVersion } from "../../src/scene/nodes.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";

const DOT: PixelsVersion = { kind: "pixels", key: "dot", width: 3, height: 2, deps: undefined, data: new Uint8Array(24).fill(255), asset: true };
const images = new Map([["dot", DOT]]);

test("v.image places the declared image's version, at its own size", () => {
  const rec = new SceneRecorder({ width: 20, height: 20 }, { images });
  let size: [number, number] = [0, 0];
  const { scene } = rec.record((v: View) => {
    const pic = v.image("dot");
    size = [pic.width, pic.height];
    return [v.place(pic, 4, 5)];
  });
  assert.deepEqual(size, [3, 2]);
  const node = scene.children[0];
  assert.ok(node?.kind === "place" && node.picture === DOT && node.x === 4 && node.y === 5, JSON.stringify(node));
});

test("v.image with an undeclared name lists the declared ones; with none declared it says how to declare", () => {
  const throws = (map: ReadonlyMap<string, PixelsVersion>, pattern: RegExp): void => {
    assert.throws(() => new SceneRecorder({ width: 10, height: 10 }, { images: map }).record((v) => [v.place(v.image("photo"), 0, 0)]), (e: unknown) => e instanceof SketchUsageError && pattern.test(e.message));
  };
  throws(images, /v\.image\("photo"\): no image is declared with that name; the declared images are "dot"/);
  throws(new Map(), /the sketch declares none \(export const images = { photo }/);
});

test("v.image given the old arguments (not a name) is the removed call, with the picture hint", () => {
  const rec = new SceneRecorder({ width: 10, height: 10 }, { images });
  assert.throws(
    () => rec.record((v) => Reflect.apply(Reflect.get(v, "image"), v, [{ width: 3 }, 0, 0])),
    (e: unknown) => e instanceof RemovedCallError && e.call === "v.image(image, x, y)" && /takes the name of an image .* v\.picture\({ key/.test(e.message),
  );
});

test("an image's Picture is frame-scoped like any other", () => {
  const rec = new SceneRecorder({ width: 10, height: 10 }, { images });
  let kept: Picture | undefined;
  rec.record((v) => {
    kept = v.image("dot");
    return null;
  });
  assert.throws(() => rec.record((v) => (kept === undefined ? null : [v.place(kept, 0, 0)])), /came from an earlier frame/);
});
