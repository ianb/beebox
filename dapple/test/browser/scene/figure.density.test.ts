// A figure renders at the width it is shown: device pixels per logical pixel
// follow the CSS width, within a pixel budget, and a resize redraws once it
// settles rather than on every step of a window drag.
import assert from "node:assert/strict";
import { test } from "node:test";
import { attachFigure, fitRatio } from "@ianb/dapple/browser";
import { asPlaygroundModule } from "../../../src/browser/sketch-types.js";
import { displaySize } from "../../../src/react/SketchFigure/figure-internals.js";
import { watchVisibility, RESIZE_SETTLE_MS } from "../../../src/browser/scene/figure/visibility.js";
import { FakeElement, asHTMLCanvas, fakeGpu } from "../../fake-dom.js";

const jungle = { width: 960, height: 540 };

test("the ratio is the shown width over the logical width, times the screen density", () => {
  assert.equal(fitRatio({ size: jungle, shown: 480, density: 2 }), 1);
  assert.equal(fitRatio({ size: jungle, shown: 960, density: 1 }), 1);
  assert.equal(fitRatio({ size: jungle, shown: 1440, density: 1 }), 1.5);
});

test("a canvas not laid out yet draws at the screen density", () => {
  assert.equal(fitRatio({ size: jungle, shown: 0, density: 2 }), 2);
});

test("a large figure is capped at 6 megapixels and 4096 px a side; a tiny one at 0.1, unless that breaks the caps", () => {
  const big = fitRatio({ size: jungle, shown: 1920, density: 2 });
  assert.ok(Math.abs(jungle.width * big * jungle.height * big - 6_000_000) < 1, `6 MP, got ratio ${big}`);
  assert.equal(fitRatio({ size: { width: 10_000, height: 10 }, shown: 10_000, density: 2 }), 0.4096);
  assert.equal(fitRatio({ size: jungle, shown: 10, density: 1 }), 0.1);
  assert.equal(fitRatio({ size: { width: 100_000, height: 10 }, shown: 10, density: 1 }), 0.04096);
});

// ResizeObserver stand-in: `fire` reports a size change.
const observers: (() => void)[] = [];
Object.assign(globalThis, {
  ResizeObserver: class {
    constructor(cb: () => void) {
      observers.push(cb);
    }
    observe(): void {}
    disconnect(): void {}
  },
});

test("the first size passes on at once; later ones once the size has held, the last one only", async () => {
  const canvas = new FakeElement("canvas");
  const shown: number[] = [];
  let invalidated = 0;
  const stop = watchVisibility(asHTMLCanvas(canvas), { suspend: () => {}, resume: () => {}, fontsLoaded: () => {}, invalidate: () => void invalidated++, resized: (w) => void shown.push(w) });
  const fire = observers.at(-1) ?? ((): void => {});
  canvas.clientWidth = 300;
  fire();
  assert.deepEqual(shown, [300]);
  for (const w of [400, 500, 600]) {
    canvas.clientWidth = w;
    fire();
  }
  assert.deepEqual(shown, [300], "a drag in progress draws nothing new");
  assert.equal(invalidated, 4, "every step still re-places over-canvas inputs");
  await new Promise((r) => setTimeout(r, RESIZE_SETTLE_MS + 30));
  assert.deepEqual(shown, [300, 600]);
  canvas.clientWidth = 700;
  fire();
  stop();
  await new Promise((r) => setTimeout(r, RESIZE_SETTLE_MS + 30));
  assert.deepEqual(shown, [300, 600], "a pending resize is dropped at teardown");
});

test("a canvas sized by its width attribute keeps the width it was shown at, so it does not grow with each resize", async () => {
  Object.assign(globalThis, { devicePixelRatio: 2 });
  const canvas = new FakeElement("canvas");
  // Without a CSS width, a canvas is shown as wide as its backing store.
  Object.defineProperty(canvas, "clientWidth", { get: () => (canvas.style.width === undefined ? canvas.width : Number.parseFloat(canvas.style.width)) });
  canvas.width = 800;
  canvas.height = 600;
  const module = asPlaygroundModule({ accepts: {}, size: { width: 400, height: 300 }, init: () => ({}), update: (m: object) => m, draw: () => null });
  const attached = attachFigure(asHTMLCanvas(canvas), { module, seed: 1, paused: true, onCompletedTicks: () => {}, gpu: fakeGpu() });
  await attached.ready;
  assert.deepEqual([canvas.style.width, canvas.clientWidth, canvas.width], ["800px", 800, 1600]);
  attached.teardown();
});

test("a figure with an explicit size keeps its shape in a narrower host: the height follows the width", () => {
  assert.deepEqual(displaySize({ size: jungle, scale: undefined, height: 540 }), { width: 960, height: "auto", aspectRatio: "960 / 540" });
});
