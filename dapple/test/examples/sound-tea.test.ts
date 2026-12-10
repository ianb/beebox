// The sound example's stamp-in-tick pattern: a bar clicked with nothing falling
// starts its voice on the click's frame, shows gold for 10 frames, then shows
// played, and `tick` returns the same model in between.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { Msg } from "../../src/core/tea.js";
import { SeededRandom } from "../../src/core/prng.js";
import type { TextMeasurer } from "../../src/core/text/measure.js";
import { openTextMeasurer } from "../../src/device/open.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";
import type { SceneNode } from "../../src/scene/nodes.js";
import { TeaUtil } from "../../src/headless/tea-util.js";
import { canvas, draw, init, sound, update } from "../../src/examples/sound-tea.js";
import type { Model } from "../../src/examples/sound-tea.js";

const util = new TeaUtil({
  random: new SeededRandom(1),
  getParams: () => ({}),
  today: "2026-01-01",
  onHandled: () => {},
  log: () => {},
  warn: () => {},
  text: { width: () => 0, bounds: () => assert.fail("this test measures no text") },
});

let text: TextMeasurer | undefined;
before(async () => {
  text = await openTextMeasurer();
});

/** The fill of the bar named `name` in the model's drawing. */
function fillOf(model: Model, name: string): string {
  const { scene } = new SceneRecorder(canvas, { text: text ?? assert.fail("no text measurer") }).record((v) => draw(v, model));
  const find = (nodes: readonly SceneNode[]): SceneNode | undefined => {
    for (const node of nodes) {
      if (node.kind === "shape" && node.name === name) return node;
      const inner = "children" in node ? find(node.children) : undefined;
      if (inner !== undefined) return inner;
    }
    return undefined;
  };
  const bar = find(scene.children);
  assert.ok(bar?.kind === "shape");
  return JSON.stringify(bar.style.fill);
}

test("a bar clicked with nothing falling sounds on the click's frame, rings gold for 10 frames, then shows played", () => {
  let model = init(util);
  const models: Model[] = [];
  for (let frame = 0; frame <= 20; frame++) {
    if (frame === 5) model = update(model, { type: "pointer", phase: "down", x: 0, y: 0, target: "bar-0", targets: ["bar-0"] }, util);
    const tick: Msg = { type: "tick", frame, t: frame / 60 };
    model = update(model, tick, util);
    models.push(model);
  }
  const at = (frame: number): Model => models[frame] ?? assert.fail(`no model at frame ${frame}`);
  assert.deepEqual(sound(at(5)).map((v) => [v.id, v.at]), [["bar-0", 5]]);
  const gold = fillOf(at(5), "bar-0");
  assert.notEqual(fillOf(at(4), "bar-0"), gold);
  assert.equal(fillOf(at(14), "bar-0"), gold);
  const played = fillOf(at(15), "bar-0");
  assert.notEqual(played, gold);
  assert.notEqual(played, fillOf(at(4), "bar-0"));
  // Nothing changes on screen between: the same model, so nothing redraws.
  for (let f = 6; f <= 14; f++) assert.equal(at(f), at(5));
  for (let f = 16; f <= 20; f++) assert.equal(at(f), at(15));
});
