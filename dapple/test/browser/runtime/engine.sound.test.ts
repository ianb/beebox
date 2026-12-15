// The browser runtime hands out the same voices, on the same ticks, whether
// it runs one tick per animation frame or several to catch up.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Runtime } from "../../../src/browser/runtime/engine.js";
import type { PlaygroundModule } from "../../../src/browser/sketch-types.js";
import type { Msg, Voice } from "../../../src/core/tea.js";
import type { TextMeasure } from "../../../src/core/text/measure.js";
import type { Scene } from "../../../src/scene/nodes.js";
import { rafState } from "../../fake-dom.js";

const EMPTY: Scene = { width: 10, height: 10, children: [] };

// Text is never measured here: only the voices are under test.
const textMeasure: TextMeasure = { width: () => 0, bounds: (_content, box) => ({ x: box.x, y: box.y, w: 0, h: 0, lines: 0, fontSize: 0, overflow: false }) };

// A new voice every third tick, declared one tick ahead of its start.
const module: PlaygroundModule = {
  size: { width: 10, height: 10 },
  accepts: { time: "always" },
  init: () => 0,
  update: (model: unknown, msg: Msg) => (msg.type === "tick" ? msg.tick : model),
  draw: () => null,
  sound: (model: unknown): readonly Voice[] => {
    const tick = typeof model === "number" ? model : 0;
    return tick % 3 === 0 ? [{ id: `v${tick}`, at: tick + 1, kind: "noise", duration: 0.05 }] : [];
  },
};

/** Run `sketch` for 400 ms in steps of `stepMs`: the voices played, and the warnings logged. */
function heard(stepMs: number, a?: { sketch?: PlaygroundModule; costWarnings?: boolean }): { played: string[]; warnings: string[] } {
  const played: string[] = [];
  const warnings: string[] = [];
  const runtime = new Runtime({
    module: a?.sketch ?? module,
    // A surface that draws nothing.
    surface: () => ({ textMeasure, forgetTextWidths: () => {}, draw: () => ({ placements: new Map(), scene: EMPTY }), recordScene: () => EMPTY }),
    seed: 1,
    onCompletedTicks: () => {},
    onLog: (entry) => void (entry.level === "warn" && warnings.push(entry.message)),
    onVoice: (voice) => played.push(`${voice.id}@${voice.at}`),
    costWarnings: a?.costWarnings === true,
  });
  runtime.start();
  for (let i = 0; i < 400 / stepMs; i += 1) {
    rafState.now += stepMs;
    for (const [id, cb] of [...rafState.pending.entries()]) {
      rafState.pending.delete(id);
      cb(rafState.now);
    }
  }
  runtime.stop();
  return { played, warnings };
}

test("voices are the same with one tick per animation frame or several", () => {
  const steady = heard(17).played;
  assert.ok(steady.length >= 5, steady.join(" "));
  assert.deepEqual(heard(50).played.slice(0, 5), steady.slice(0, 5));
});

test("a development page warns once of the session's first voice the budget drops; a published figure does not", () => {
  // A knock every tick: from the fifth, each is one too many of the same sound.
  const knocks: PlaygroundModule = { ...module, sound: (model: unknown): readonly Voice[] => [{ id: `k${String(model)}`, at: typeof model === "number" ? model : 0, kind: "sample", name: "knock" }] };
  const dev = heard(17, { sketch: knocks, costWarnings: true });
  assert.equal(dev.warnings.length, 1, dev.warnings.join("\n"));
  assert.match(dev.warnings[0] ?? "", /^sound "k4" knock \(starts tick 4\) dropped: 4 voices of the same sound/u);
  assert.deepEqual(heard(17, { sketch: knocks }).warnings, []);
});
