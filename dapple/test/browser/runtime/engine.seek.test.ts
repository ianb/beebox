// The browser runtime's timeline: a start script (a moment), `seek` back and
// forward, and `recording`. Every state a seek reaches must be the state a
// straight run reaches: the model here folds every message it gets, the seeded
// random stream and the params into one value, so any difference in order,
// count or content shows.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Runtime } from "../../../src/browser/runtime/engine.js";
import type { DrawSurface, EmittedEvent, StartScript } from "../../../src/browser/runtime/engine.js";
import type { PlaygroundModule } from "../../../src/browser/sketch-types.js";
import type { Msg, UpdateTools } from "../../../src/core/tea.js";
import { parseTeaScript } from "../../../src/headless/inputs-file.js";
import type { TeaScriptInput } from "../../../src/headless/tea-inputs.js";
import { SceneRecorder } from "../../../src/scene/recorder/view.js";
import { rafState } from "../../fake-dom.js";

interface Model {
  readonly ticks: number;
  readonly hash: number;
  readonly trail: readonly string[];
  readonly wakeAt: number;
}

const mix = (hash: number, value: number): number => (Math.imul(hash ^ Math.round(value * 1e6), 16777619) >>> 0);

function isModel(value: unknown): value is Model {
  return typeof value === "object" && value !== null && "hash" in value && "trail" in value;
}

function update(...[model, msg, u]: [Model, Msg, UpdateTools]): Model {
  const speed = Number(u.params["speed"]);
  switch (msg.type) {
    case "tick":
      return { ...model, ticks: model.ticks + 1, hash: mix(mix(model.hash, u.random()), msg.tick * speed), wakeAt: msg.tick + 7 };
    case "pointer":
      return { ...model, hash: mix(model.hash, msg.phase === "leave" ? -1 : msg.x * 31 + msg.y), trail: [...model.trail, `${msg.phase}@${model.ticks}`].slice(-6) };
    case "param":
      return { ...model, hash: mix(model.hash, Number(msg.value)), trail: [...model.trail, `${msg.name}=${String(msg.value)}@${model.ticks}`].slice(-6) };
    default:
      return model;
  }
}

const decl = { speed: { type: "number", min: 0, max: 10, default: 1, notify: true }, on: { type: "boolean", default: false } } as const;

function figure(time: "always" | "request" | "none"): PlaygroundModule {
  return {
    accepts: { time, seed: true, pointer: ["drag"], params: decl },
    size: { width: 100, height: 100 },
    init: (u: UpdateTools): Model => ({ ticks: 0, hash: Math.round(u.random() * 1e6), trail: [], wakeAt: 0 }),
    update: (...[model, msg, u]: [unknown, Msg, UpdateTools]) => (isModel(model) ? update(model, msg, u) : model),
    draw: () => null,
    // Sparse alarms: awake every seventh tick, so a seek crosses silent ticks.
    ...(time === "request" ? { wake: (model: unknown) => ({ at: isModel(model) ? model.wakeAt : 0 }) } : {}),
  };
}

interface Run {
  runtime: Runtime;
  drawn: { model: Model; params: Record<string, unknown> }[];
  events: EmittedEvent[];
  last: () => { model: Model; params: Record<string, unknown> };
}

const EMPTY = new SceneRecorder({ width: 100, height: 100 }).record(() => null).scene;

function run(module: PlaygroundModule, given?: { script?: StartScript; seed?: number; initialParams?: Record<string, number | boolean | string> }): Run {
  const a = given ?? {};
  const drawn: Run["drawn"] = [];
  const events: EmittedEvent[] = [];
  const surface: DrawSurface = {
    textMeasure: { width: () => 0, bounds: (_c, box) => ({ x: box.x, y: box.y, w: 0, h: 0, lines: 0, fontSize: 0, overflow: false }) },
    forgetTextWidths: () => {},
    draw: (model, params) => {
      if (isModel(model)) drawn.push({ model, params: { ...params } });
      return { placements: new Map(), scene: EMPTY };
    },
    recordScene: () => EMPTY,
  };
  const runtime = new Runtime({ module, surface: () => surface, seed: a.seed ?? 7, onCompletedTicks: () => {}, onLog: () => {}, onEvent: (e) => void events.push(e), ...(a.script === undefined ? {} : { script: a.script }), ...(a.initialParams === undefined ? {} : { initialParams: a.initialParams }) });
  return { runtime, drawn, events, last: () => drawn.at(-1) ?? assert.fail("nothing drawn") };
}

const INPUTS: TeaScriptInput[] = [
  { tick: 3, type: "param", name: "speed", value: 2.5 },
  { tick: 40, type: "mousedown", x: 10, y: 20 },
  { tick: 41, type: "mousemove", x: 30, y: 25 },
  { tick: 41, type: "mousemove", x: 50, y: 35 },
  { tick: 44, type: "mouseup", x: 50, y: 35 },
  { tick: 130, type: "param", name: "on", value: true },
  { tick: 260, type: "param", name: "speed", value: 0.5 },
  { tick: 399, type: "mousedown", x: 1, y: 2 },
  { tick: 400, type: "mouseup", x: 1, y: 2 },
];

const upTo = (ticks: number): StartScript => ({ inputs: INPUTS.filter((e) => e.tick < ticks), ticks });

/**
 * The state at `target` as a straight run reaches it: every earlier tick folded by a start script, then, as a
 * person would while it waits there paused, the inputs stamped with `target` itself made live.
 */
function straight(time: "always" | "request", target: number): Run {
  const r = run(figure(time), { script: upTo(target) });
  const held = INPUTS.filter((e) => e.tick === target);
  if (held.length === 0) return r;
  r.runtime.setPaused(true);
  r.runtime.start();
  step();
  for (const e of held) {
    if (e.type === "param") r.runtime.setParam(e.name, e.value);
    else if (e.type === "mousedown" || e.type === "mousemove" || e.type === "mouseup") r.runtime.pointer({ type: e.type, x: e.x ?? 0, y: e.y ?? 0 });
  }
  step();
  assert.equal(r.runtime.tick, target);
  return r;
}

/** One animation frame, a frame's time after the last. */
function step(): void {
  rafState.now += 17;
  for (const [id, cb] of [...rafState.pending.entries()]) {
    rafState.pending.delete(id);
    cb(rafState.now);
  }
}

for (const time of ["always", "request"] as const) {
  test(`${time}: a start script draws once, at its last state`, () => {
    const r = run(figure(time), { script: upTo(500) });
    assert.equal(r.drawn.length, 1);
    assert.equal(r.runtime.tick, 500);
    assert.equal(r.runtime.timeline.furthest, 500);
    assert.equal(r.last().params["speed"], 0.5);
    assert.equal(r.last().params["on"], true);
    assert.equal(r.events.length, 0);
  });

  test(`${time}: seeking back, forward and past the end reaches the state a straight run reaches`, () => {
    const r = run(figure(time), { script: upTo(500) });
    const end = r.last();
    for (const target of [200, 0, 41, 44, 499, 120, 121, 480, 3, 4, 500]) {
      r.runtime.timeline.seek(target);
      assert.equal(r.runtime.tick, target);
      assert.deepEqual(r.last(), straight(time, target).last(), `seek(${target})`);
      assert.equal(r.runtime.timeline.furthest, 500);
    }
    assert.deepEqual(r.last(), end);
    // Past the recording: time plays forward with no inputs.
    r.runtime.timeline.seek(900);
    assert.deepEqual(r.last(), run(figure(time), { script: upTo(900) }).last());
    assert.equal(r.runtime.timeline.furthest, 900);
    // One draw per seek.
    assert.equal(r.drawn.length, 13);
  });

  test(`${time}: the recording at a tick replays to that tick's state`, () => {
    const r = run(figure(time), { script: upTo(500), seed: 11, initialParams: { speed: 3 } });
    r.runtime.timeline.seek(261);
    const rec = r.runtime.timeline.recording();
    assert.deepEqual({ seed: rec.seed, tick: rec.tick, at: rec.at, exact: rec.exact, params: rec.params }, { seed: 11, tick: 261, at: 260, exact: true, params: { speed: 3 } });
    // At a tick with inputs of its own, the moment that holds them is one tick on.
    r.runtime.timeline.seek(260);
    const held = r.runtime.timeline.recording();
    assert.deepEqual({ tick: held.tick, at: held.at, exact: held.exact }, { tick: 260, at: 260, exact: false });
    r.runtime.timeline.seek(261);
    const script = parseTeaScript(rec.inputs, decl);
    const again = run(figure(time), { seed: rec.seed, initialParams: rec.params, script: { inputs: script.inputs, ticks: rec.at + 1 } });
    assert.deepEqual(again.last(), r.last());
  });
}

test("a new input at an earlier tick drops what was recorded after it; until then play folds the recorded inputs again", () => {
  const r = run(figure("always"), { script: upTo(500) });
  r.runtime.timeline.seek(100);
  r.runtime.start();
  step();
  // Play on through tick 130, where `on` was set: it is set again, and the host hears it as replayed.
  for (let i = 0; i < 60 && r.runtime.tick <= 131; i++) step();
  assert.equal(r.last().params["on"], true);
  assert.deepEqual(r.events.filter((e) => e.type === "param").map((e) => [e.tick, e.replayed]), [[130, true]]);
  assert.equal(r.runtime.timeline.furthest, 500);
  r.runtime.setPaused(true);
  const at = r.runtime.tick;
  r.runtime.setParam("speed", 9);
  step();
  assert.equal(r.runtime.timeline.furthest, at);
  const rec = r.runtime.timeline.recording();
  const ticks = rec.inputs.flatMap((e) => (typeof e === "object" && e !== null && "tick" in e ? [e.tick] : []));
  assert.deepEqual(ticks, [3, 40, 41, 41, 44, 130, at]);
  // Made while it waited at this tick: the moment that holds it is one tick later.
  assert.deepEqual({ at: rec.at, exact: rec.exact }, { at, exact: false });
  // Seeking away and back keeps the input made while paused.
  const here = r.last();
  r.runtime.timeline.seek(10);
  r.runtime.timeline.seek(at);
  assert.deepEqual(r.last(), here);
});

test("seeks through thousands of ticks start from checkpoints, and agree with a straight run", () => {
  const r = run(figure("always"), { script: upTo(6000) });
  for (const target of [5999, 3000, 3001, 2999, 119, 120, 121, 5000]) {
    r.runtime.timeline.seek(target);
    assert.deepEqual(r.last(), run(figure("always"), { script: upTo(target) }).last(), `seek(${target})`);
  }
  const started = performance.now();
  for (let i = 0; i < 200; i++) r.runtime.timeline.seek(1000 + ((i * 37) % 4000));
  const each = (performance.now() - started) / 200;
  // A drag moves a few times a frame: each seek replays at most a checkpoint's spacing.
  assert.ok(each < 8, `a seek took ${each.toFixed(2)} ms`);
});

test("without time, seek counts inputs", () => {
  const inputs = parseTeaScript([{ type: "param", name: "speed", value: 2 }, { type: "mousedown", x: 3, y: 4 }, { type: "mouseup", x: 3, y: 4 }, { type: "param", name: "on", value: true }], decl).inputs;
  const r = run(figure("none"), { script: { inputs } });
  assert.equal(r.runtime.tick, 0);
  assert.deepEqual(r.last().model.trail, ["speed=2@0", "down@0", "up@0"]);
  assert.equal(r.last().params["on"], true);
  const rec = r.runtime.timeline.recording();
  assert.deepEqual({ at: rec.at, exact: rec.exact, tick: rec.tick }, { at: 4, exact: true, tick: 0 });
  r.runtime.timeline.seek(2);
  assert.deepEqual(r.last().model.trail, ["speed=2@0", "down@0"]);
  assert.equal(r.last().params["on"], false);
  assert.equal(r.runtime.timeline.recording().at, 2);
  r.runtime.timeline.seek(4);
  assert.equal(r.last().params["on"], true);
});

test("restart clears the recording and takes a new seed", () => {
  const r = run(figure("always"), { script: upTo(300) });
  r.runtime.restart(99);
  assert.equal(r.runtime.tick, 0);
  assert.equal(r.runtime.timeline.furthest, 0);
  assert.equal(r.runtime.seed, 99);
  assert.deepEqual(r.last(), run(figure("always"), { seed: 99 }).last());
  assert.equal(r.runtime.timeline.recording().inputs.length, 0);
});

// ── Against live play (not the script fold): what an independent review of the seek asked for ──

/** Play `frames` animation frames live, making `inputs` on their way (by frame), and note the state shown at each tick. */
function played(module: PlaygroundModule, a: { frames: number; inputs: ReadonlyMap<number, (rt: Runtime) => void> }): { r: Run; shown: Map<number, Run["drawn"][number]>; stamped: Set<number> } {
  const r = run(module);
  r.runtime.start();
  const shown = new Map<number, Run["drawn"][number]>();
  for (let frame = 0; frame < a.frames; frame++) {
    a.inputs.get(frame)?.(r.runtime);
    step();
    shown.set(r.runtime.tick, r.last());
  }
  const lines = r.runtime.timeline.recording().inputs;
  const stamped = new Set(lines.flatMap((e) => (typeof e === "object" && e !== null && "tick" in e && typeof e.tick === "number" ? [e.tick] : [])));
  return { r, shown, stamped };
}

// Always-on time only: a figure asleep between alarms is woken by timers on the real clock, which this harness does not drive.
for (const time of ["always"] as const) {
  test(`${time}: a seek reaches the state live play showed at that tick, from a checkpoint and from the start`, () => {
    const inputs = new Map<number, (rt: Runtime) => void>([
      [5, (rt) => rt.setParam("speed", 4)],
      [40, (rt) => rt.pointer({ type: "mousedown", x: 10, y: 20 })],
      [41, (rt) => rt.pointer({ type: "mousemove", x: 30, y: 25 })],
      [43, (rt) => rt.pointer({ type: "mouseup", x: 30, y: 25 })],
      [150, (rt) => rt.setParam("on", true)],
      [151, (rt) => rt.pointer({ type: "mousedown", x: 1, y: 2 })],
      [290, (rt) => rt.pointer({ type: "mouseup", x: 1, y: 2 })],
    ]);
    const { r, shown, stamped } = played(figure(time), { frames: 330, inputs });
    assert.ok(stamped.size >= 6 && shown.size > 250, `${stamped.size} input ticks, ${shown.size} ticks shown`);
    const end = r.runtime.tick;
    // Every tick live play showed that has no input of its own (an input stamped T is folded after T is shown, and a seek to T includes it).
    const ticks = [...shown.keys()].filter((t) => !stamped.has(t));
    for (const target of [...ticks.filter((_t, i) => i % 7 === 0), ...ticks.slice(-3)].toReversed()) {
      r.runtime.timeline.seek(target);
      assert.deepEqual(r.last(), shown.get(target), `seek(${target})`);
    }
    // And forward again, to the end.
    r.runtime.timeline.seek(end);
    assert.deepEqual(r.last(), shown.get(end));
  });
}

test("play from an earlier tick folds the recorded inputs again and shows what it showed the first time", () => {
  const inputs = new Map<number, (rt: Runtime) => void>([[30, (rt) => rt.setParam("speed", 4)], [60, (rt) => rt.pointer({ type: "mousedown", x: 3, y: 4 })], [61, (rt) => rt.pointer({ type: "mouseup", x: 3, y: 4 })]]);
  const { r, shown, stamped } = played(figure("always"), { frames: 120, inputs });
  const end = r.runtime.tick;
  r.runtime.timeline.seek(10);
  for (let i = 0; i < 200 && r.runtime.tick < end; i++) {
    step();
    const t = r.runtime.tick;
    // Reaching a tick with recorded inputs, play has them (as a seek there does); elsewhere it shows what it showed before.
    if (!stamped.has(t) && shown.has(t)) assert.deepEqual(r.last(), shown.get(t), `replayed tick ${t}`);
  }
  assert.equal(r.runtime.timeline.furthest, end);
  assert.equal(r.runtime.atRest, false);
  // At a tick with a recorded input, what play shows is what a seek to it shows.
  const at = [...stamped][0] ?? assert.fail("no input");
  r.runtime.timeline.seek(at - 5);
  for (let i = 0; i < 40 && r.runtime.tick < at; i++) step();
  if (r.runtime.tick === at) {
    const live = r.last();
    r.runtime.timeline.seek(at);
    assert.deepEqual(r.last(), live);
  }
});

test("a pointer after a seek hits the drawing of the state before it, across sleeping ticks", () => {
  // Asleep unless woken: each press names what it hit, and the drawing is named for the model.
  const hits: PlaygroundModule = {
    accepts: { time: "request", pointer: ["down"] },
    size: { width: 100, height: 100 },
    init: () => "init",
    update: (model: unknown, msg: Msg) => (msg.type === "pointer" && msg.phase === "down" ? `hit-${String(msg.target)}`.slice(0, 40) : model),
    wake: () => "never",
    draw: () => null,
  };
  const scene = (model: unknown): typeof EMPTY => new SceneRecorder({ width: 100, height: 100 }).record((d) => d.rect(0, 0, 100, 100, { fill: "#000", name: String(model) })).scene;
  const make = (script: StartScript): { rt: Runtime; model: () => unknown } => {
    let last: unknown;
    const surface: DrawSurface = {
      textMeasure: { width: () => 0, bounds: (_c, box) => ({ x: box.x, y: box.y, w: 0, h: 0, lines: 0, fontSize: 0, overflow: false }) },
      forgetTextWidths: () => {},
      draw: (model) => {
        last = model;
        return { placements: new Map(), scene: scene(model) };
      },
      recordScene: (model) => scene(model),
    };
    return { rt: new Runtime({ module: hits, surface: () => surface, seed: 1, onCompletedTicks: () => {}, onLog: () => {}, script }), model: () => last };
  };
  const presses: TeaScriptInput[] = [{ tick: 2, type: "mousedown", x: 5, y: 5 }, { tick: 7, type: "mousedown", x: 5, y: 5 }];
  const straight12 = make({ inputs: presses, ticks: 12 });
  assert.equal(straight12.model(), "hit-hit-init");
  const sought = make({ inputs: presses, ticks: 12 });
  sought.rt.timeline.seek(2);
  assert.equal(sought.model(), "hit-init");
  sought.rt.timeline.seek(12);
  assert.equal(sought.model(), "hit-hit-init");
});

test("inputs still waiting for a frame are folded before a seek, each in its own position without time", () => {
  const r = run(figure("none"));
  r.runtime.pointer({ type: "mousedown", x: 1, y: 2 });
  r.runtime.pointer({ type: "mouseup", x: 1, y: 2 });
  r.runtime.timeline.seek(2);
  assert.deepEqual(r.last().model.trail, ["down@0", "up@0"]);
  r.runtime.timeline.seek(1);
  assert.deepEqual(r.last().model.trail, ["down@0"]);
});

test("a seek or restart asked for from an event waits for the fold in progress; a recording given out cannot change the log", async () => {
  const r = run(figure("always"));
  let asked = false;
  r.events.push = (...events: EmittedEvent[]): number => {
    if (!asked && events.some((e) => e.type === "param")) {
      asked = true;
      r.runtime.timeline.seek(0);
    }
    return events.length;
  };
  r.runtime.start();
  for (let i = 0; i < 12; i++) step();
  r.runtime.setParam("speed", 4);
  step();
  assert.ok(asked);
  await Promise.resolve();
  assert.equal(r.runtime.tick, 0);
  assert.deepEqual(r.last(), run(figure("always")).last());
  // Change what recording() returned: the next replay is unmoved.
  const rt = run(figure("always"), { script: upTo(200) }).runtime;
  const line = rt.timeline.recording().inputs.find((e) => typeof e === "object" && e !== null && "value" in e);
  if (typeof line === "object" && line !== null) Object.assign(line, { value: 99 });
  rt.timeline.seek(10);
  rt.timeline.seek(200);
  assert.equal(rt.paramValues()["speed"], 2.5);
});

test("a seek to a number that is not finite does nothing, and a far one is bounded", () => {
  const r = run(figure("request"), { script: upTo(50) });
  r.runtime.timeline.seek(Number.POSITIVE_INFINITY);
  r.runtime.timeline.seek(Number.NaN);
  assert.equal(r.runtime.tick, 50);
  r.runtime.timeline.seek(1e12);
  assert.equal(r.runtime.tick, 50 + 216000);
});

test("the soundtrack clock drives ticks, waits on buffering and follows seeks in both directions", () => {
  const { runtime, last } = run(figure("always"), { script: upTo(60) });
  let playing = false;
  const audio: Partial<HTMLAudioElement> = {
    currentTime: 0, duration: 120, play: () => { playing = true; return Promise.resolve(); },
    pause: () => { playing = false; }, removeAttribute: () => {}, load: () => {},
  };
  runtime.setPaused(true);
  // eslint-disable-next-line no-restricted-syntax -- only the media clock and transport are used by this fake
  runtime.bindSoundtrack(audio as HTMLAudioElement);
  runtime.start();
  assert.equal(audio.currentTime, 1);
  runtime.setPaused(false);
  assert.ok(playing);
  step();
  step();
  assert.equal(runtime.tick, 60);
  audio.currentTime = 1.05;
  step();
  assert.equal(runtime.tick, 63);
  runtime.suspend();
  audio.currentTime = 16.008;
  runtime.resume();
  step();
  assert.equal(audio.currentTime, 16.008);
  assert.equal(last().model.ticks, 960);
  audio.currentTime = 0.05;
  step();
  assert.equal(runtime.tick, 3);
  assert.deepEqual(last(), straight("always", 3).last());
  runtime.setPaused(true);
  assert.equal(playing, false);
  runtime.timeline.seek(900);
  assert.equal(audio.currentTime, 15);
  runtime.restart();
  assert.equal(audio.currentTime, 0);
  runtime.setPaused(false);
  runtime.stop();
  assert.equal(playing, false);
});
