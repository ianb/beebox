// `u.warn` and `d.warn` in the browser runtime: one console line per key, however many times and from whichever of
// `update` and `draw` (a surface logs `d.warn` with the key as `once`), and a redraw that is not shown loses none.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Runtime } from "../../../src/browser/runtime/engine.js";
import type { DrawSurface, RuntimeLog, SurfaceLog } from "../../../src/browser/runtime/engine.js";
import type { PlaygroundModule } from "../../../src/browser/sketch-types.js";
import type { Msg, UpdateTools } from "../../../src/core/tea.js";
import type { Scene } from "../../../src/scene/nodes.js";
import { rafState } from "../../fake-dom.js";

const EMPTY: Scene = { width: 10, height: 10, children: [] };

function step(): void {
  rafState.now += 17;
  for (const [id, cb] of [...rafState.pending.entries()]) {
    rafState.pending.delete(id);
    cb(rafState.now);
  }
}

test("a warning key reaches the log once, from update and from the surface's draw alike", () => {
  const lines: RuntimeLog[] = [];
  const mod: PlaygroundModule = {
    size: { width: 10, height: 10 },
    accepts: { time: "always" },
    init: () => 0,
    // eslint-disable-next-line max-params -- TEA contract signature
    update: (model: unknown, msg: Msg, u: UpdateTools) => {
      u.warn("x", "from update");
      u.warn("z", "update only");
      return msg.type === "tick" ? 1 : model;
    },
    draw: () => null,
  };
  const surface = (log: SurfaceLog): DrawSurface => ({
    textMeasure: { width: () => 0, bounds: (_content, box) => ({ x: box.x, y: box.y, w: 0, h: 0, lines: 0, fontSize: 0, overflow: false }) },
    forgetTextWidths: () => {},
    draw: () => {
      log(["warning: x: from draw (at a.ts:1:1)"], { level: "warn", once: "x" });
      log(["warning: y: from draw (at a.ts:2:1)"], { level: "warn", once: "y" });
      return { placements: new Map(), scene: EMPTY };
    },
    recordScene: () => EMPTY,
  });
  const runtime = new Runtime({ module: mod, surface, seed: 1, onCompletedTicks: () => {}, onLog: (entry) => lines.push(entry) });
  runtime.start();
  step();
  step();
  step();
  runtime.stop();
  const warned = lines.filter((l) => l.level === "warn").map((l) => l.message);
  assert.ok(warned.some((m) => m.includes("update only (docs/draw-basics.md#other-drawtools-members)")));
  assert.equal(warned.filter((m) => m.includes(" x:")).length, 1, warned.join("\n"));
  assert.equal(warned.filter((m) => m.includes(" y:")).length, 1, warned.join("\n"));
});
