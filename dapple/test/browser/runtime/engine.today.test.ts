// `u.clock.date` in the browser runtime: the host's date, else the viewer's local
// date when the runtime starts; fixed across restarts; written as the
// recording's first line, so a headless replay reads the same date.
import assert from "node:assert/strict";
import { test } from "node:test";
import { LiveClock } from "../../../src/browser/runtime/live-clock.js";
import { Runtime } from "../../../src/browser/runtime/engine.js";
import type { DrawSurface } from "../../../src/browser/runtime/engine.js";
import { asPlaygroundModule } from "../../../src/browser/sketch-types.js";
import type { Msg, UpdateTools } from "../../../src/core/tea.js";
import { localToday } from "../../../src/core/today.js";
import { SketchUsageError } from "../../../src/core/errors.js";
import { parseTeaScript } from "../../../src/headless/inputs-file.js";
import type { Scene } from "../../../src/scene/nodes.js";
import { rafState } from "../../fake-dom.js";

const EMPTY: Scene = { width: 10, height: 10, children: [] };

/** A surface that keeps each model it draws in `drawn`. */
function surface(drawn: unknown[]): () => DrawSurface {
  return () => ({
    textMeasure: { width: () => 0, bounds: (_content, box) => ({ x: box.x, y: box.y, w: 0, h: 0, lines: 0, fontSize: 0, overflow: false }) },
    forgetTextWidths: () => {},
    draw: (model) => {
      drawn.push(model);
      return { placements: new Map(), scene: EMPTY };
    },
    recordScene: () => EMPTY,
  });
}

/** The model is the dates `init` and each `button` saw. */
const accepts = { clock: "date", params: { go: { type: "button" } } } as const;
const module = {
  size: { width: 10, height: 10 },
  accepts,
  init: (u: UpdateTools<typeof accepts>) => [`init ${u.clock.date}`],
  // eslint-disable-next-line max-params -- TEA contract signature
  update: (model: unknown, msg: Msg, u: UpdateTools<typeof accepts>) => (msg.type === "button" && Array.isArray(model) ? [...model, `update ${u.clock.date}`] : model),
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
  const runtime = new Runtime({ module: asPlaygroundModule(module), surface: surface(models), seed: 1, today: "2026-11-29", onCompletedTicks: () => {}, onLog: () => {} });
  runtime.start();
  step();
  runtime.press("go");
  step();
  step();
  assert.deepEqual(models.at(-1), ["init 2026-11-29", "update 2026-11-29"]);
  const script = parseTeaScript(JSON.parse(runtime.inputsJSON()), accepts.params);
  assert.equal(script.clock?.reading.date, "2026-11-29", "a replay of this recording runs on its date");
  assert.deepEqual(script.inputs.map((e) => e.type), ["button"]);
  runtime.restart(2);
  assert.deepEqual(models.at(-1), ["init 2026-11-29"], "a restart keeps the date");
  runtime.stop();
});

test("without a host date, u.clock.date is the viewer's local date; a bad host date throws", () => {
  const models: unknown[] = [];
  const runtime = new Runtime({ module: asPlaygroundModule(module), surface: surface(models), seed: 1, onCompletedTicks: () => {}, onLog: () => {} });
  assert.deepEqual(models[0], [`init ${localToday()}`]);
  runtime.stop();
  assert.throws(() => new Runtime({ module: asPlaygroundModule(module), surface: surface([]), seed: 1, today: "2026-11-31", onCompletedTicks: () => {}, onLog: () => {} }), (e: unknown) => e instanceof SketchUsageError && /today: "2026-11-31" is not a calendar date/u.test(e.message));
});

test("a clockless figure records only admitted actions, applies settings and delivers completed clicks", () => {
  const contract = {
    pointer: ["click"], keys: ["x"], html: ["press"], motion: true,
    params: { a: { type: "boolean", default: false }, b: { type: "boolean", default: false, notify: true } },
  } as const;
  const seen: Msg<typeof contract>[] = [];
  const figure = asPlaygroundModule({
    accepts: contract,
    init(u: UpdateTools<typeof contract>) {
      assert.equal(u.reducedMotion, true);
      for (const field of ["clock", "today", "random", "randomChoice"]) assert.throws(() => Reflect.get(u, field), SketchUsageError);
      return 0;
    },
    update(m: number, msg: Msg<typeof contract>) {
      seen.push(msg);
      return m;
    },
    draw: () => null,
  });
  const runtime = new Runtime({ module: figure, surface: surface([]), seed: 1, reducedMotion: true, onCompletedTicks: () => {}, onLog: () => {} });
  runtime.start();
  step();
  runtime.key({ type: "keydown", key: "y" });
  runtime.key({ type: "keydown", key: "x" });
  runtime.html({ type: "html", key: "a", event: "close" });
  runtime.html({ type: "html", key: "a", event: "press" });
  runtime.setParam("a", true);
  runtime.setParam("b", true);
  runtime.pointer({ type: "mousemove", x: 0, y: 0 });
  for (const action of ["cancel", "drag", "click"]) {
    runtime.pointer({ type: "mousedown", x: 0, y: 0 });
    if (action === "drag") runtime.pointer({ type: "mousemove", x: 10, y: 0 });
    runtime.pointer({ type: "mouseup", x: 1, y: 1, ...(action === "cancel" && { cancelled: true }) });
  }
  step();
  step();
  runtime.stop();
  assert.deepEqual(runtime.paramValues(), { a: true, b: true });
  assert.deepEqual(seen.map((m) => m.type === "pointer" ? m.phase : m.type), ["key", "html", "param", "click"]);
  assert.deepEqual(seen[2], { type: "param", name: "b", value: true });
  assert.ok(seen[3] && !("clicks" in seen[3]));
  const script = parseTeaScript(JSON.parse(runtime.inputsJSON()), contract.params);
  assert.deepEqual(script.inputs.map((i) => i.type), ["keydown", "html", "param", "param", "mousedown", "mouseup", "mousedown", "mousemove", "mouseup", "mousedown", "mouseup"]);
});

test("the declared motion preference is fixed at mount, recorded and replayable", () => {
  const models: unknown[] = [];
  const motion = { motion: true } as const;
  const raw = { ...module, accepts: motion, init: (u: UpdateTools<typeof motion>) => u.reducedMotion };
  const runtime = new Runtime({ module: asPlaygroundModule(raw), surface: surface(models), reducedMotion: true,
    seed: 1, onCompletedTicks: () => {}, onLog: () => {} });
  runtime.restart(2);
  assert.deepEqual(models, [true, true]);
  assert.equal(parseTeaScript(JSON.parse(runtime.inputsJSON()), {}).reducedMotion, true);
  runtime.stop();
});

test("Fence Weaving admits its editing keys and leaves Escape to the page", async () => {
  const file = new URL("../../../gallery/fence-weaving/figure.ts", import.meta.url);
  const figure: object = await import(file.href);
  const models: unknown[] = [];
  const runtime = new Runtime({ module: asPlaygroundModule(figure), surface: surface(models), seed: 1, onCompletedTicks: () => {}, onLog: () => {} });
  runtime.setPaused(true); // Keep the wind and demo still while exercising the key path.
  runtime.start();
  for (const key of ["Escape", "Enter", "z", "Backspace", "w", "Shift"]) runtime.key({ type: "keydown", key });
  step();
  const model = models.at(-1);
  assert.ok(model && typeof model === "object" && "whip" in model && model.whip && "shift" in model && model.shift);
  runtime.key({ type: "keyup", key: "Shift" });
  step();
  const released = models.at(-1);
  assert.ok(released && typeof released === "object" && "shift" in released && !released.shift);
  const recording = parseTeaScript(JSON.parse(runtime.inputsJSON()), {});
  assert.deepEqual(recording.inputs.map(i => "key" in i && i.key), ["Enter", "z", "Backspace", "w", "Shift", "Shift"]);
  runtime.stop();
});

test("one-shot live clock coalesces sleep and precedes other inputs without ticks", t => {
  const start = Date.parse("2026-01-01T00:00:59.900Z");
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: start });
  const contract = { ...accepts, clock: "minute" } as const;
  const seen: string[] = [];
  const drawn: unknown[] = [];
  const runtime = new Runtime({
    module: asPlaygroundModule({
      accepts: contract,
      init: (u: UpdateTools<typeof contract>) => u.clock.minute,
      // eslint-disable-next-line max-params -- TEA update
      update(_n: number, msg: Msg<typeof contract>, u: UpdateTools<typeof contract>) {
        seen.push(msg.type + u.clock.minute);
        return u.clock.minute;
      },
      draw: () => null,
    }),
    surface: surface(drawn), seed: 1, zone: "Asia/Kathmandu",
    onCompletedTicks: () => assert.fail("invented tick"), onLog: () => {},
  });
  runtime.start();
  assert.equal(runtime.clockExpiresAt, start + 100);
  assert.equal(runtime.atRest, true);
  t.mock.timers.tick(99);
  assert.deepEqual(seen, []);
  t.mock.timers.tick(1);
  assert.deepEqual(seen, ["clock46"]);
  runtime.suspend();
  t.mock.timers.tick(180000);
  assert.deepEqual(seen, ["clock46"]);
  runtime.resume();
  runtime.setPaused(true);
  t.mock.timers.tick(120000);
  runtime.setPaused(false);
  t.mock.timers.setTime(start + 360100);
  runtime.press("go");
  step();
  assert.deepEqual(seen, ["clock46", "clock49", "clock51", "clock52", "button52"]);
  assert.equal(drawn.at(-1), 52);
  const script = parseTeaScript(JSON.parse(runtime.inputsJSON()), contract.params);
  assert.equal(script.clock?.zone, "Asia/Kathmandu");
  assert.deepEqual(script.inputs.map(e => e.type), ["clock", "clock", "clock", "clock", "button"]);
  runtime.restart(42);
  assert.equal(drawn.at(-1), 45);
  runtime.stop();
  t.mock.timers.tick(120000);
  assert.equal(drawn.at(-1), 45);
});

test("a wall boundary during simulated sleep preserves the alarm and records the elapsed position", t => {
  t.mock.method(performance, "now", () => rafState.now);
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: Date.parse("2026-01-01T00:00:00Z") });
  const contract = { time: "request", clock: "second" } as const;
  const seen: string[] = [];
  const runtime = new Runtime({
    module: asPlaygroundModule({
      accepts: contract,
      init: () => 0,
      update(n: number, msg: Msg<typeof contract>) { seen.push(msg.type); return n + 1; },
      wake: () => ({ at: 36000 }),
      draw: () => null,
    }),
    surface: surface([]), seed: 1, zone: "UTC",
    onCompletedTicks: () => {}, onLog: () => {},
  });
  runtime.start();
  rafState.now += 1000;
  t.mock.timers.tick(1000);
  assert.deepEqual(seen, ["clock"]);
  assert.equal(runtime.asleepUntil, 36000);
  const script = parseTeaScript(JSON.parse(runtime.inputsJSON()), {});
  assert.deepEqual(script.inputs.map(i => i.tick), [60]);
  runtime.stop();
});

test("an early timer rearms for the remaining time", t => {
  let now = Date.parse("2026-01-01T00:00:00.900Z");
  t.mock.method(Date, "now", () => now);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const clock = new LiveClock("second", { zone: "UTC" });
  const changes: number[] = [];
  clock.sync({ running: true, suspended: false }, () => {
    if (clock.poll()) changes.push(now);
  });
  now += 90;
  t.mock.timers.tick(100);
  assert.deepEqual(changes, []);
  now += 10;
  t.mock.timers.tick(10);
  assert.deepEqual(changes, [now]);
  clock.stop();
});
