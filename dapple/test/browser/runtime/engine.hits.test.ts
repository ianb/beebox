// Which scene the browser runtime hit-tests a pointer message against
// (plan:dapple-layout-text-hits.subplan, chunk B2): the scene of the state
// at the end of the last tick run, as headless. The last draw's scene counts
// when it was drawn from that state (a still figure keeps its constructor's
// draw); a paused draw does not, and a state with no draw is recorded again,
// once, without being shown. A fake surface names each scene by its model.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { Runtime } from "../../../src/browser/runtime/engine.js";
import type { DrawSurface, EmittedEvent } from "../../../src/browser/runtime/engine.js";
import type { PlaygroundModule } from "../../../src/browser/sketch-types.js";
import type { Msg } from "../../../src/core/tea.js";
import type { TextMeasure, TextMeasurer } from "../../../src/core/text/measure.js";
import { openTextMeasurer } from "../../../src/device/open.js";
import type { Scene } from "../../../src/scene/nodes.js";
import { SceneRecorder } from "../../../src/scene/recorder/view.js";
import { parseTeaScript } from "../../../src/headless/inputs-file.js";
import { ScriptedPointer, gestureMsg } from "../../../src/headless/tea-runtime/pointer.js";
import { rafState } from "../../fake-dom.js";

let text: TextMeasurer | undefined;
before(async () => {
  text = await openTextMeasurer();
});

const textMeasure: TextMeasure = { width: () => 0, bounds: (_content, box) => ({ x: box.x, y: box.y, w: 0, h: 0, lines: 0, fontSize: 0, overflow: false }) };

/** A model that counts clicks; ticks change nothing, so the figure is still. */
const module: PlaygroundModule = {
  accepts: { time: "always", pointer: ["drag", "hover"], keys: ["a"] },
  size: { width: 10, height: 10 },
  init: () => 0,
  update: (model: unknown, msg: Msg) => (msg.type === "pointer" && msg.phase === "down" && typeof model === "number" ? model + 1 : model),
  draw: () => null,
};

/** A surface whose scene is one rect over the canvas named `m<model>`; it notes the models it drew and recorded for hits. */
function fakeSurface(): { draws: unknown[]; records: unknown[]; surface: () => DrawSurface } {
  const t = text;
  if (t === undefined) throw new Error("no text measurer");
  const recorder = new SceneRecorder({ width: 10, height: 10 }, { text: t });
  const scene = (model: unknown): Scene => recorder.record((d) => d.rect(0, 0, 10, 10, { fill: "#000", name: `m${String(model)}` })).scene;
  const draws: unknown[] = [];
  const records: unknown[] = [];
  const surface: DrawSurface = {
    textMeasure,
    forgetTextWidths: () => {},
    draw: (model) => {
      draws.push(model);
      return { placements: new Map(), scene: scene(model) };
    },
    recordScene: (model) => {
      records.push(model);
      return scene(model);
    },
  };
  return { draws, records, surface: () => surface };
}

/** One animation frame, a frame's time after the last. */
function step(): void {
  rafState.now += 17;
  for (const [id, cb] of [...rafState.pending.entries()]) {
    rafState.pending.delete(id);
    cb(rafState.now);
  }
}

function start(): { runtime: Runtime; fake: ReturnType<typeof fakeSurface>; events: EmittedEvent[]; tick: () => number } {
  const fake = fakeSurface();
  const events: EmittedEvent[] = [];
  let tick = 0;
  const runtime = new Runtime({ module, surface: fake.surface, seed: 1, onCompletedTicks: (f) => void (tick = f), onLog: () => {}, onEvent: (e) => void events.push(e) });
  runtime.start();
  // The loop's first animation frame only notes the time.
  step();
  return { runtime, fake, events, tick: () => tick };
}

const click = { type: "mousedown", x: 5, y: 5 } as const;

test("a click at tick 0 hits the initial drawing", () => {
  const { runtime, events } = start();
  runtime.pointer(click);
  step();
  assert.equal(events[0]?.tick, 0);
  assert.deepEqual(events[0]?.targets, ["m0"]);
  runtime.stop();
});

test("a still figure's first click at tick 100 uses the constructor's draw", () => {
  const { runtime, fake, events, tick } = start();
  while (tick() < 100) step();
  runtime.pointer(click);
  step();
  assert.equal(events[0]?.tick, 100);
  assert.deepEqual(events[0]?.targets, ["m0"]);
  assert.deepEqual(fake.draws, [0, 1], "the constructor's draw, then the click's");
  assert.deepEqual(fake.records, [], "no extra record: the kept draw is of the tick's end state");
  runtime.stop();
});

test("a paused draw does not become the hit scene; the end state is recorded again once", () => {
  const { runtime, fake, events } = start();
  for (let i = 0; i < 5; i++) step();
  runtime.setPaused(true);
  for (let i = 0; i < 3; i++) {
    runtime.pointer(click);
    step();
  }
  // Each paused click drew the new count at once, but the tick did not move.
  assert.deepEqual(fake.draws, [0, 1, 2, 3]);
  assert.deepEqual(events.map((e) => e.targets), [["m0"], ["m0"], ["m0"]]);
  assert.deepEqual(fake.records, [0], "the first mismatch records the end state; later clicks reuse it");
  runtime.setPaused(false);
  step();
  step();
  runtime.pointer(click);
  step();
  assert.deepEqual(events[3]?.targets, ["m3"], "running again, the end state is the latest model");
  runtime.stop();
});

test("only mouse entries carry targets", () => {
  const { runtime, events } = start();
  step();
  runtime.key({ type: "keydown", key: "a" });
  step();
  assert.equal(events[0]?.type, "keydown");
  assert.equal(events[0] !== undefined && "targets" in events[0], false);
  runtime.stop();
});

test("a recorded shift double-click replays headless to the same messages, without a hidden click count", () => {
  const seen: Msg[] = [];
  const recording: PlaygroundModule = { ...module, update: (model: unknown, msg: Msg) => (msg.type === "tick" ? model : (seen.push(msg), model)) };
  const fake = fakeSurface();
  const runtime = new Runtime({ module: recording, surface: fake.surface, seed: 1, onCompletedTicks: () => {}, onLog: () => {} });
  runtime.start();
  step();
  const press = { x: 5, y: 5, shift: true, alt: false, ctrl: false, meta: false, pointerType: "mouse", button: "left" } as const;
  for (const gap of [3, 5]) {
    for (let i = 0; i < gap; i++) step();
    runtime.pointer({ type: "mousedown", ...press });
    step();
    runtime.pointer({ type: "mouseup", ...press });
    step();
  }
  runtime.stop();
  const log: unknown = JSON.parse(runtime.inputsJSON());
  assert.deepEqual(Array.isArray(log) ? log.slice(1).map((e: { shift?: boolean; button?: string }) => [e.shift, e.button]) : [], [[true, undefined], [true, undefined], [true, undefined], [true, undefined]], "the log keeps shift and leaves out the default button");
  const pointer = new ScriptedPointer(false);
  const replayed = parseTeaScript(log, {}).inputs.flatMap((e) => (e.type === "mousedown" || e.type === "mouseup" ? [pointer.msg({ ...e, tick: e.tick ?? 0 }, undefined)] : []));
  const strip = (m: Msg): unknown => ({ ...m, target: undefined, targets: [] });
  assert.deepEqual(replayed.map(strip), seen.map(strip));
  assert.deepEqual(seen.map((m) => (m.type === "pointer" && (m.phase === "down" || m.phase === "up") ? Reflect.get(m, "clicks") : 0)), [undefined, undefined, undefined, undefined]);
});

// Wheel and pinch (plan:dapple-wheel-and-pinch, B2): one recorded line per
// call, unrounded, built only from the gesture's own fields; each line parses
// back and replays to the message the browser folded. An undeclared gesture
// throws; a sample that could not replay is dropped.
test("recorded wheel and pinch lines replay headless to the same messages", () => {
  const seen: Msg[] = [];
  const recording: PlaygroundModule = { ...module, accepts: { time: "always", wheel: true, pinch: true }, update: (model: unknown, msg: Msg) => (msg.type === "tick" ? model : (seen.push(msg), model)) };
  const fake = fakeSurface();
  const runtime = new Runtime({ module: recording, surface: fake.surface, seed: 1, today: "2026-11-29", onCompletedTicks: () => {}, onLog: () => {} });
  runtime.start();
  step();
  // A whole message passed as the argument: its target and tick must not reach the log.
  const asArgument = { type: "wheel", x: 3, y: 4, dx: 0, dy: 33.333333, target: "park", targets: ["park"], tick: 99 } as const;
  runtime.wheel(asArgument);
  runtime.wheel({ x: 3, y: 4, dx: 12.5, dy: -12.5 });
  runtime.wheel({ x: 3, y: 4, dx: 0, dy: 0 });
  runtime.pinch({ x: 6, y: 2, scale: 1.0123 });
  runtime.pinch({ x: 6, y: 2, scale: 1 });
  runtime.pinch({ x: 6, y: 2, scale: Number.POSITIVE_INFINITY });
  step();
  runtime.stop();
  const log: unknown = JSON.parse(runtime.inputsJSON());
  assert.deepEqual(log, [
    { type: "today", date: "2026-11-29" },
    { tick: 0, type: "wheel", x: 3, y: 4, dx: 0, dy: 33.333333 },
    { tick: 0, type: "wheel", x: 3, y: 4, dx: 12.5, dy: -12.5 },
    { tick: 0, type: "pinch", x: 6, y: 2, scale: 1.0123 },
  ], "degenerate samples are dropped; nothing else is kept");
  const replayed = parseTeaScript(log, {}).inputs.flatMap((e) => (e.type === "wheel" || e.type === "pinch" ? [gestureMsg({ ...e, tick: e.tick ?? 0 }, undefined)] : []));
  const strip = (m: Msg): unknown => ({ ...m, target: undefined, targets: [] });
  assert.deepEqual(replayed.map(strip), seen.map(strip));
  const keysOnly = new Runtime({ module, surface: fakeSurface().surface, seed: 1, onCompletedTicks: () => {}, onLog: () => {} });
  assert.throws(() => keysOnly.pinch({ x: 1, y: 1, scale: 2 }), /gestures do not include "pinch"/u);
  keysOnly.stop();
});

// A wheel or pinch message finds its hit when first read (hit-scene.ts lazyAt), against the state it was made in.
test("a wheel message read ticks later still names what was under it when it was made", () => {
  const seen: Msg[] = [];
  const counting: PlaygroundModule = { ...module, accepts: { time: "always", wheel: true }, update: (model: unknown, msg: Msg) => (msg.type === "wheel" && typeof model === "number" ? (seen.push(msg), model + 1) : model) };
  const fake = fakeSurface();
  const events: EmittedEvent[] = [];
  const runtime = new Runtime({ module: counting, surface: fake.surface, seed: 1, onCompletedTicks: () => {}, onLog: () => {}, onEvent: (e) => void events.push(e) });
  runtime.start();
  step();
  step();
  for (let i = 0; i < 3; i++) {
    runtime.wheel({ x: 5, y: 5, dx: 0, dy: 10 });
    step();
  }
  for (let i = 0; i < 5; i++) step();
  runtime.stop();
  assert.deepEqual(seen.map((m) => (m.type === "wheel" ? m.target : undefined)), ["m0", "m1", "m2"]);
  assert.deepEqual(events.map((e) => e.targets), [["m0"], ["m1"], ["m2"]]);
  assert.deepEqual(JSON.parse(JSON.stringify(seen[0])).targets, ["m0"], "a spread or JSON sees the targets");
  assert.deepEqual(fake.records, [], "each tick drew its end state: nothing recorded again");
});

test("a wheel message whose state was not drawn takes its scene again when it is made, not when it is read", () => {
  const seen: Msg[] = [];
  const counting: PlaygroundModule = { ...module, accepts: { time: "always", wheel: true, pointer: ["down"] }, update: (model: unknown, msg: Msg) => (msg.type === "wheel" ? (seen.push(msg), model) : msg.type === "pointer" && msg.phase === "down" && typeof model === "number" ? model + 1 : model) };
  const fake = fakeSurface();
  const runtime = new Runtime({ module: counting, surface: fake.surface, seed: 1, onCompletedTicks: () => {}, onLog: () => {} });
  runtime.start();
  step();
  step();
  runtime.setPaused(true);
  // A paused click draws model 1 at once; the tick did not move, so its end state (model 0) is not the shown one.
  runtime.pointer(click);
  step();
  runtime.wheel({ x: 5, y: 5, dx: 0, dy: 10 });
  step();
  assert.deepEqual(fake.records, [0], "recorded when the message was made, before anything read it");
  runtime.setPaused(false);
  for (let i = 0; i < 3; i++) step();
  runtime.stop();
  assert.equal(seen[0]?.type === "wheel" ? seen[0].target : undefined, "m0");
  assert.deepEqual(fake.records, [0], "the read walked the kept scene, recording nothing");
});

function session(sketch: PlaygroundModule) {
  const fake = fakeSurface();
  const events: EmittedEvent[] = [];
  const heard: string[] = [];
  const runtime = new Runtime({
    module: sketch, surface: fake.surface, seed: 1, onCompletedTicks: () => {}, onLog: () => {},
    onVoice: v => heard.push(v.id), onEvent: e => events.push(e), onError: error => assert.fail(String(error)),
  });
  runtime.start();
  return { runtime, fake, events, heard };
}

test("no-time stillness, invalidations, successive hit scenes and one immediate voice", () => {
  let init = 0;
  const updates: string[] = [];
  const { runtime, events, fake, heard } = session({
    ...module, accepts: { pointer: ["down"] }, init: () => { init++; return 0; },
    update(m, msg) { updates.push(msg.type); return Number(m) + 1; },
    sound: m => m ? [{ kind: "noise", id: "once", at: "now", duration: 0.1 }] : [],
  });
  for (let i = 0; i < 120; i++) step();
  assert.deepEqual([init, updates.length, fake.draws.length, rafState.pending.size], [1, 0, 1, 0]);
  runtime.invalidate();
  step();
  runtime.fontsLoaded();
  step();
  assert.deepEqual(fake.draws, [0, 0, 0]);
  runtime.pointer(click);
  runtime.pointer(click);
  assert.equal(runtime.atRest, false);
  step();
  assert.deepEqual(events.map(e => e.targets), [["m0"], ["m1"]]);
  assert.deepEqual(updates, ["pointer", "pointer"]);
  assert.deepEqual(heard, ["once"]);
  assert.equal(runtime.atRest, true);
  assert.doesNotMatch(runtime.inputsJSON(), /"tick"/u);
  assert.equal(rafState.pending.size, 0);
  runtime.stop();
});

const requested = { time: "request", pointer: ["down"] } as const;

test("a second press at the midpoint interrupts the dip, suspension adds no elapsed ticks", t => {
  t.mock.method(performance, "now", () => rafState.now);
  const { runtime, events, fake } = session({
    ...module, accepts: requested, wake: m => m ? "next" : "never",
    update: (m, msg) => msg.type === "tick" ? Number(m) - 1 : 8,
  });
  runtime.pointer(click);
  for (let i = 0; i < 4; i++) step();
  assert.equal(fake.draws.at(-1), 4);
  runtime.pointer(click);
  step();
  runtime.suspend();
  rafState.now += 600000;
  assert.equal(rafState.pending.size, 0);
  runtime.resume();
  for (let i = 0; i < 10; i++) step();
  assert.deepEqual(events.map(e => e.tick), [0, 4]);
  assert.deepEqual(fake.draws, [0, 7, 6, 5, 4, 7, 6, 5, 4, 3, 2, 1, 0]);
  assert.equal(runtime.atRest, true);
  assert.equal(rafState.pending.size, 0);
  runtime.stop();
});

test("sleeping time advances, pause freezes it, audio wakes alone, and an input can cancel an alarm", t => {
  t.mock.method(performance, "now", () => rafState.now);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const ticks: number[] = [];
  const sketch: PlaygroundModule = {
    ...module, accepts: requested, wake: m => m ? "never" : { at: 36000 },
    sound: () => [{ id: "while asleep", kind: "noise", at: 5, duration: 0.1 }],
    update(_m, msg) { if (msg.type === "tick") ticks.push(msg.tick); return 1; },
  };
  const { runtime, heard } = session(sketch);
  assert.equal(runtime.asleepUntil, 36000);
  assert.equal(runtime.atRest, false);
  assert.equal(rafState.pending.size, 0);
  const elapse = (ms: number): void => { rafState.now += ms; t.mock.timers.tick(ms); };
  elapse(101);
  assert.deepEqual(heard, ["while asleep"]);
  runtime.setPaused(true);
  elapse(700000);
  runtime.setPaused(false);
  elapse(599899);
  assert.deepEqual(ticks, []);
  elapse(17);
  assert.deepEqual(ticks, [36000]);
  assert.equal(runtime.atRest, true);
  runtime.stop();
  const b = session(sketch);
  elapse(600000);
  b.runtime.pointer(click);
  step();
  assert.equal(b.events[0]?.tick, 36000);
  assert.deepEqual(ticks, [36000]);
  assert.equal(b.runtime.atRest, true);
  b.runtime.stop();
});

test("a late frame catches up to a sleeping alarm before resolving the next input's hit", t => {
  t.mock.method(performance, "now", () => rafState.now);
  const { runtime, fake, events } = session({
    ...module, accepts: requested, wake: m => m ? "never" : { at: 5 },
    update: m => Number(m) + 1,
  });
  rafState.now += 150;
  runtime.pointer(click);
  step();
  assert.deepEqual(fake.records, [1]);
  assert.deepEqual(events[0]?.targets, ["m1"]);
  assert.equal(events[0]?.tick, 9);
  assert.deepEqual(fake.draws, [0, 2]);
  runtime.stop();
});

test("after a wall redraw and silent positions the next hit sees the new drawing", t => {
  t.mock.method(performance, "now", () => rafState.now);
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: Date.parse("2026-01-01T00:00:00Z") });
  const events: EmittedEvent[] = [];
  const runtime = new Runtime({
    module: {
      ...module, accepts: { time: "request", clock: "second", pointer: ["drag"] },
      wake: () => "never", update: (m, msg) => msg.type === "clock" ? 1 : m,
    },
    surface: fakeSurface().surface, seed: 1, zone: "UTC",
    onCompletedTicks: () => {}, onLog: () => {}, onEvent: e => events.push(e),
  });
  runtime.start();
  rafState.now += 1000;
  t.mock.timers.tick(1000);
  rafState.now += 500;
  runtime.pointer(click);
  step();
  runtime.stop();
  assert.deepEqual(events.map(e => e.tick), [60, 90]);
  assert.deepEqual(events[1]?.targets, ["m1"]);
});
