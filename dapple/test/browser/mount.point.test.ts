// `MountHandle.pointAt`: where a DOM event is in the figure and what a press there would hit, with nothing heard or recorded.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mountFigure } from "@ianb/dapple/browser";
import type { DrawTools, Msg } from "@ianb/dapple";
import { FakeElement, asHTMLElement, fakeGpu, runFrames, settle } from "../fake-dom.js";

const heard: string[] = [];
const module = {
  accepts: { time: "none", pointer: ["click", "hover"] },
  size: { width: 200, height: 100 },
  init: () => ({ n: 0 }),
  update: (model: { n: number }, msg: Msg) => {
    heard.push(msg.type);
    return { n: model.n + 1 };
  },
  draw: (d: DrawTools) => [d.background("#fff"), d.group({ name: "planets" }, [d.circle(150, 50, 20, { fill: "#888", name: "moon" })])],
};

test("pointAt gives canvas pixels and the named drawings, innermost first; the figure hears nothing", async () => {
  const host = new FakeElement("div");
  const errors: unknown[] = [];
  const handle = mountFigure(asHTMLElement(host), { module, gpu: fakeGpu(), panel: false, onError: (e) => errors.push(e) });
  assert.equal(handle.pointAt({ clientX: 5, clientY: 5 }), undefined, "before the figure runs");
  await settle();
  const canvas = host.find((el) => el.tagName === "canvas");
  assert.ok(canvas !== null);
  // Shown at half size, away from the page's corner.
  canvas.getBoundingClientRect = () => ({ left: 10, top: 20, right: 110, bottom: 70, width: 100, height: 50 });
  heard.length = 0;
  assert.deepEqual(handle.pointAt({ clientX: 85, clientY: 45 }), { x: 150, y: 50, width: 200, height: 100, targets: ["moon", "planets"] });
  assert.deepEqual(handle.pointAt({ clientX: 20, clientY: 30 }), { x: 20, y: 20, width: 200, height: 100, targets: [] });
  assert.equal(handle.pointAt({ clientX: 111, clientY: 45 }), undefined, "off the canvas");
  assert.deepEqual(heard, []);
  assert.deepEqual(handle.recording()?.inputs, []);
  assert.deepEqual(errors, []);
  handle();
});

test("While paused, pointAt names what the image shows after a param change, not what the last tick had", async () => {
  const host = new FakeElement("div");
  const errors: unknown[] = [];
  const timed = {
    accepts: { time: "always", params: { x: { type: "number", min: 0, max: 200, default: 50 } } },
    size: { width: 200, height: 100 },
    init: () => 0,
    update: (n: number) => n + 1,
    draw: (...[d, , p]: [DrawTools, number, { x: number }]) => [d.background("#fff"), d.circle(p.x, 50, 20, { fill: "#888", name: "moon" })],
  };
  const handle = mountFigure(asHTMLElement(host), { module: timed, gpu: fakeGpu(), panel: false, onError: (e) => errors.push(e) });
  await settle();
  const canvas = host.find((el) => el.tagName === "canvas");
  assert.ok(canvas !== null);
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, right: 200, bottom: 100, width: 200, height: 100 });
  runFrames(3);
  handle.setPaused(true);
  handle.setParam("x", 150);
  runFrames(3);
  await settle();
  assert.deepEqual(handle.pointAt({ clientX: 150, clientY: 50 })?.targets, ["moon"]);
  assert.deepEqual(handle.pointAt({ clientX: 50, clientY: 50 })?.targets, []);
  assert.deepEqual(errors, []);
  handle();
});
