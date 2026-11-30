// `u.today` in the browser runtime: the host's date, else the viewer's local
// date when the runtime starts; fixed across restarts; written as the
// recording's first line, so a headless replay reads the same date.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Runtime } from "../../../src/browser/runtime/engine.js";
import type { DrawSurface } from "../../../src/browser/runtime/engine.js";
import type { PlaygroundModule } from "../../../src/browser/sketch-types.js";
import type { Msg, Util } from "../../../src/core/tea.js";
import { localToday } from "../../../src/core/today.js";
import { SketchUsageError } from "../../../src/core/errors.js";
import { parseTeaScript } from "../../../src/headless/events-file.js";
import type { Scene } from "../../../src/scene/nodes.js";
import { rafState } from "../../fake-dom.js";

const EMPTY: Scene = { width: 10, height: 10, children: [] };

/** A surface that keeps each model it draws in `drawn`. */
function surface(drawn: unknown[]): () => DrawSurface {
  return () => ({
    textMeasure: { width: () => 0, bounds: (_content, box) => ({ x: box.x, y: box.y, w: 0, h: 0, lines: 0, size: 0, overflow: false }) },
    forgetTextWidths: () => {},
    draw: (model) => {
      drawn.push(model);
      return { placements: new Map(), scene: EMPTY };
    },
    recordScene: () => EMPTY,
  });
}

/** The model is the dates `init` and each `trigger` saw. */
const module: PlaygroundModule = {
  canvas: { width: 10, height: 10 },
  params: { go: { type: "trigger" } },
  init: (u: Util) => [`init ${u.today}`],
  // eslint-disable-next-line max-params -- TEA contract signature
  update: (model: unknown, msg: Msg, u: Util) => (msg.type === "trigger" && Array.isArray(model) ? [...model, `update ${u.today}`] : model),
  draw: () => null,
};

function step(): void {
  rafState.now += 17;
  for (const [id, cb] of [...rafState.pending.entries()]) {
    rafState.pending.delete(id);
    cb(rafState.now);
  }
}

test("the host's today reaches init and update, stays across a restart, and heads the recording", () => {
  const models: unknown[] = [];
  const runtime = new Runtime({ module, surface: surface(models), seed: 1, today: "2026-11-29", onFrame: () => {}, onLog: () => {} });
  runtime.start();
  step();
  runtime.trigger("go");
  step();
  step();
  assert.deepEqual(models.at(-1), ["init 2026-11-29", "update 2026-11-29"]);
  const script = parseTeaScript(JSON.parse(runtime.eventsJSON()), module.params ?? {});
  assert.equal(script.today, "2026-11-29", "a replay of this recording runs on its date");
  assert.deepEqual(script.events.map((e) => e.type), ["trigger"]);
  runtime.restart(2);
  assert.deepEqual(models.at(-1), ["init 2026-11-29"], "a restart keeps the date");
  runtime.stop();
});

test("without a host date, u.today is the viewer's local date; a bad host date throws", () => {
  const models: unknown[] = [];
  const runtime = new Runtime({ module, surface: surface(models), seed: 1, onFrame: () => {}, onLog: () => {} });
  assert.deepEqual(models[0], [`init ${localToday()}`]);
  runtime.stop();
  assert.throws(() => new Runtime({ module, surface: surface([]), seed: 1, today: "2026-11-31", onFrame: () => {}, onLog: () => {} }), (e: unknown) => e instanceof SketchUsageError && /today: "2026-11-31" is not a calendar date/u.test(e.message));
});
