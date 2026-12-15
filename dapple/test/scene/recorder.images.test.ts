// `d.image(name)`: the decoded image the sketch declared, as a frame's DrawingSymbol.
import assert from "node:assert/strict";
import { test } from "node:test";
import { SketchUsageError } from "../../src/core/errors.js";
import type { DrawingSymbol, DrawTools } from "../../src/core/tea.js";
import { RemovedCallError } from "../../src/scene/errors.js";
import type { PixelsVersion } from "../../src/scene/nodes.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";

const DOT: PixelsVersion = { kind: "pixels", key: "dot", width: 3, height: 2, deps: undefined, data: new Uint8Array(24).fill(255), asset: true };
const images = new Map([["dot", DOT]]);

test("d.image places the declared image's version, at its own size", () => {
  const rec = new SceneRecorder({ width: 20, height: 20 }, { images });
  let size: [number, number] = [0, 0];
  const { scene } = rec.record((d: DrawTools) => {
    const pic = d.image("dot");
    size = [pic.width, pic.height];
    return [d.use(pic, 4, 5)];
  });
  assert.deepEqual(size, [3, 2]);
  const node = scene.children[0];
  assert.ok(node?.kind === "use" && node.symbol === DOT && node.x === 4 && node.y === 5, JSON.stringify(node));
});

test("d.image with an undeclared name lists the declared ones; with none declared it says how to declare", () => {
  const throws = (map: ReadonlyMap<string, PixelsVersion>, pattern: RegExp): void => {
    assert.throws(() => new SceneRecorder({ width: 10, height: 10 }, { images: map }).record((d) => [d.use(d.image("photo"), 0, 0)]), (e: unknown) => e instanceof SketchUsageError && pattern.test(e.message));
  };
  throws(images, /d\.image\("photo"\): no image is declared with that name; the declared images are "dot"/);
  throws(new Map(), /the figure declares none \(export const images = { photo }/);
});

test("MIGRATION-HINT d.image given the old arguments (not a name) is the removed call, with the symbol hint", () => {
  const rec = new SceneRecorder({ width: 10, height: 10 }, { images });
  assert.throws(
    () => rec.record((d) => Reflect.apply(Reflect.get(d, "image"), d, [{ width: 3 }, 0, 0])),
    (e: unknown) => e instanceof RemovedCallError && e.call === "d.image(image, x, y)" && /takes the name of an image .* d\.symbol\({ key/.test(e.message),
  );
});

test("a stale DrawingSymbol names the call that made it", () => {
  for (const call of ["image", "pixels", "symbol"] as const) {
    const rec = new SceneRecorder({ width: 10, height: 10 }, { images });
    let kept: DrawingSymbol | undefined;
    rec.record((d) => {
      if (call === "image") kept = d.image("dot");
      else if (call === "pixels") kept = d.pixels({ key: "dot", width: 1, height: 1 }, () => {});
      else kept = d.symbol({ key: "dot" }, () => null);
      return null;
    });
    assert.throws(() => rec.record((d) => (kept === undefined ? null : d.use(kept, 0, 0))),
      (e: unknown) => e instanceof SketchUsageError && e.message.includes(`came from an earlier draw. Call d.${call} in each draw`));
  }
});
