import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpDir } from "../helpers.js";
import { SeededRandom } from "../../src/core/prng.js";
import type { DrawTools, Msg, UpdateTools } from "../../src/core/tea.js";
import { openTextMeasurer } from "../../src/device/open.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";
import type { Scene } from "../../src/scene/nodes.js";
import { TickRecorder } from "../../src/headless/recorder/tick-recorder.js";
import { guardParams, startParams } from "../../src/headless/tea-runtime/guards.js";
import { TeaRunner } from "../../src/headless/tea-runtime/fold.js";
import { validateRun } from "../../src/headless/tea-runtime/run-options.js";
import { toTeaModule } from "../../src/headless/tea-load.js";
import { parseTeaScript, clockOptions } from "../../src/headless/inputs-file.js";
import { readIndex } from "../../src/headless/animation/index.js";
import { animate } from "../../src/headless/animation/animate.js";
import { sheet } from "../../src/headless/animation/sheet.js";

const press = { type: "mousedown", x: 4, y: 4 };
const request = { time: "request", pointer: ["down"] };
const alarm = { at: 36000 };

// Exercise the real runner, script parser, hit scenes and output writers. A
// one-pixel stand-in encodes the model number instead of opening a GPU device.
async function run(sketch: Record<string, unknown>, o?: { script?: unknown; ticks?: number; restLimit?: number }) {
  const dir = tmpDir();
  const draws: number[] = [];
  const module = toTeaModule({
    init: () => 0, update: (m: unknown) => m,
    draw: (d: DrawTools, model: number) => {
      draws.push(model);
      return d.rect(0, 0, 10, 10, { name: "m" + model, fill: "#000" });
    }, ...sketch,
  });
  const script = parseTeaScript(o?.script ?? [], module.params);
  const { inputs } = script;
  const options = { module, ...clockOptions({}, script), sketchPath: "test.ts", inputsPath: undefined, inputs, seed: 7, tickRate: 60, every: 1, outDir: dir,
    ...(o?.ticks !== undefined && { ticks: o.ticks }), ...(o?.restLimit !== undefined && { restLimit: o.restLimit }) };
  validateRun(options);
  const recorder = new TickRecorder({ outDir: dir, ticks: o?.ticks ?? 0, untimed: module.accepts?.time === "none", every: 1, ratio: 1 });
  const rec = new SceneRecorder({ width: 10, height: 10 }, { text: await openTextMeasurer() });
  let scene: Scene | undefined;
  const result = await new TeaRunner(options, {
    recorder, state: { params: guardParams(module.params, startParams(module.params, {})) }, images: new Map(),
    surface: {
      adapter: undefined, text: { width: () => 0, bounds: () => assert.fail() },
      draw(paint) { scene = rec.record(paint).scene; },
      hitScene: () => scene, htmlNodes: () => [], readMarkdown: () => assert.fail(),
      sameDrawing: () => [], prepare: async () => {}, measure: async () => [], finish() {}, close() {},
      capture: async () => ({
        pixels: { width: 1, height: 1, data: new Uint8ClampedArray([draws.at(-1) ?? 0, 0, 0, 255]) },
        lines: [], block: undefined, warnings: [],
      }),
    },
  }).run();
  return { dir, draws, result, index: readIndex(dir), out: join(dir, "test.webp") };
}

test("untimed inputs hit successive scenes, name images and play an immediate sound once", async () => {
  const updates: string[] = [];
  const { result, index, draws, dir, out } = await run({
    accepts: { pointer: ["down"] },
    update(m: number, msg: Msg) { updates.push(msg.type); return m + 1; },
    sound: (m: number) => m ? [{ id: "press", kind: "noise", at: "now", duration: 0.05 }] : [],
  }, { script: [{ type: "mousedown", target: "m0" }, { type: "snapshot", label: "First press" }, { type: "mousedown", target: "m1" }] });
  assert.deepEqual(result.errors, []);
  assert.deepEqual([result.ticksRun, result.inputsRun], [0, 2]);
  assert.deepEqual(updates, ["pointer", "pointer"]);
  assert.deepEqual(draws, [0, 1, 2]);
  assert.equal(index?.captures[1]?.file, "input-0001-first-press.png");
  const wav = readFileSync(join(dir, "sound.wav")).subarray(44);
  assert.equal(wav.length, 2 * 2205);
  assert.ok(wav.subarray(0, 100).some(x => x));
  assert.deepEqual((await sheet({ dir, out: join(dir, "sheet.png"), inputs: [0, 2] })).cells.map(c => c.tick), [0, 2]);
  await assert.rejects(animate({ dir, out }), /--fps/u);
  assert.equal((await animate({ dir, out, fps: 2 })).frames, 3);
});

test("a dip can be interrupted at its midpoint, then runs to rest before the next press", async () => {
  const starts: number[] = [];
  const sketch = {
    accepts: request, wake: (m: number) => m ? "next" : "never",
    update(m: number, msg: Msg) {
      if (msg.type === "tick") return m - 1;
      starts.push(m);
      return 8;
    },
  };
  const half = { type: "advance", ticks: 4, label: "halfway" };
  const a = await run(sketch, { script: [press, half, press, press, { type: "snapshot", label: "done" }] });
  assert.deepEqual(a.result.errors, []);
  assert.deepEqual(starts, [0, 4, 0]);
  assert.deepEqual(a.index?.captures.filter(c => c.labels.length).map(c => [c.position, c.labels]), [[3, ["halfway"]], [19, ["done"]]]);
  const b = await run(sketch, { script: [0, 4, 12].map(tick => ({ tick, ...press })) });
  assert.deepEqual(b.draws, a.draws);
  assert.equal(b.draws.at(-1), 0);
});

test("an absolute deadline fires once, or is cancelled by input at that very position", async () => {
  const events: number[][] = [];
  let queries = 0;
  const sketch = {
    accepts: { ...request, seed: true }, wake(m: number) { queries++; return m ? "never" : alarm; },
    update(...[_m, msg, u]: [number, Msg, UpdateTools<{ seed: true }>]) {
      if (msg.type === "tick") events.push([msg.tick, msg.t, u.random()]);
      return 1;
    },
  };
  const a = await run(sketch, { script: [{ ...press, tick: alarm.at }] });
  assert.deepEqual(a.result.errors, []);
  assert.deepEqual(events, []);
  const b = await run(sketch);
  assert.deepEqual(b.result.errors, []);
  assert.equal(queries, 4);
  assert.deepEqual(events, [[36000, 600, new SeededRandom(7).next()]]);
  assert.deepEqual(b.draws, [0, 1]);
  assert.equal(b.index?.captures[0]?.through, 35999);
  assert.equal((await animate(b)).frames, 36001);
});

test("a future voice has a silent lead-in and a full tail while the model rests", async () => {
  const a = await run({ accepts: request, wake: () => "never", sound: () => [{ kind: "noise", id: "late", at: 4, duration: 0.05 }] });
  assert.deepEqual(a.draws, [0]);
  const samples = readFileSync(join(a.dir, "sound.wav")).subarray(44);
  assert.equal(samples.length, 2 * (2940 + 2205));
  assert.ok(!samples.subarray(0, 5880).some(x => x));
  assert.ok(samples.subarray(5880, 5980).some(x => x));
});

test("a repeating alarm has an exact horizon and a bounded rest diagnostic", async () => {
  const sketch = { accepts: request, wake: (m: number) => ({ at: m + 10 }), update: (m: number) => m + 10 };
  const a = await run(sketch, { ticks: 25 });
  assert.equal(a.result.ticksRun, 25);
  assert.deepEqual(a.draws, [0, 10, 20]);
  const b = await run(sketch, { restLimit: 3 });
  assert.match(b.result.errors.join(" "), /did not reach rest after 3 deliveries.*40.*--ticks.*--rest-limit/u);
  assert.equal(b.index?.complete, false);
  const c = await run({ accepts: request, wake: () => alarm });
  assert.match(c.result.errors.join(" "), /stale alarm.*36000/u);
  let calls = 0;
  await run({ accepts: request, wake() { calls++; return "next"; } }, { ticks: 60 });
  assert.equal(calls, 1);
});

test("time and script contracts fail before running", async () => {
  const accepts = { time: "none" };
  await assert.rejects(run({ accepts }, { ticks: 1 }), /Omit --ticks/u);
  await assert.rejects(run({ accepts }, { script: [{ type: "snapshot", tick: 0 }] }), /input\[0\]: snapshot at tick 0: this figure has no time.*Remove the tick field/u);
  await assert.rejects(run({ accepts }, { script: [{ type: "advance", ticks: 2, label: "start" }] }), /input\[0\]: advance by 2 ticks: this figure has no time.*"type":"snapshot","label":"start"/u);
  await assert.rejects(run({ accepts: request }), /export wake/u);
  await assert.rejects(run({ accepts, wake: () => "never" }), /export wake/u);
  assert.throws(() => parseTeaScript([press, { tick: 3, ...press }], {}), /cannot mix/u);
});

test("a parameter alone can arm an alarm, explicit rest observes it, and a fixed horizon can interrupt it", async () => {
  const script = [{ type: "param", name: "enabled", value: true }];
  const queried: boolean[] = [];
  const sketch = {
    accepts: { time: "request", params: { enabled: { type: "boolean", default: false } } },
    wake(m: number, p: { enabled: boolean }) { queried.push(p.enabled); return !m && p.enabled ? { at: 100 } : "never"; },
    update(_m: number, msg: Msg) { assert.equal(msg.type, "tick"); return 1; },
  };
  const a = await run(sketch, { script: [...script, { type: "rest", label: "fired" }] });
  assert.deepEqual(a.result.errors, []);
  assert.deepEqual(queried, [false, true, true]);
  assert.equal(a.result.ticksRun, 101);
  assert.deepEqual(a.index?.captures.at(-1)?.labels, ["fired"]);
  const b = await run(sketch, { script, ticks: 10 });
  assert.equal(b.result.ticksRun, 10);
  assert.deepEqual(b.draws, [0]);
});

test("clock replay trusts recorded readings, preserves input order and keys snapshots by their prefix", async () => {
  const accepts = { clock: "hour", params: { go: { type: "button" } } } as const;
  type U = UpdateTools<typeof accepts>;
  const seen: string[] = [];
  const figure = {
    accepts,
    init(u: U) {
      assert.ok(Object.isFrozen(u.clock));
      assert.deepEqual(Object.keys(u.clock), ["date", "hour"]);
      return u.clock.hour;
    },
    // eslint-disable-next-line max-params -- TEA update
    update(m: number, msg: Msg<typeof accepts>, u: U) {
      seen.push(msg.type + u.clock.hour);
      return m;
    },
  };
  const date = "2026-04-01";
  const start = { type: "clock-start", instant: date + "T01:00:00Z", zone: "UTC", reading: { date, hour: 8 } };
  const change = { type: "clock", instant: date + "T02:00:00Z", reading: { date, hour: 9 } };
  const go = { type: "button", name: "go" };
  const replay = (hour: number) => run(figure, { script: [start, go, { ...change, reading: { date, hour } }, go] });
  const a = await replay(9);
  assert.deepEqual(a.result.errors, []);
  assert.equal(a.result.ticksRun, 0);
  assert.deepEqual(a.draws, [8, 8, 8, 8]);
  assert.deepEqual(seen, ["button8", "clock9", "button9"]);
  const b = await replay(10);
  const history = (r: typeof a) => r.index?.captures.map(c => c.history);
  assert.ok(history(a)?.every(h => h?.length === 64));
  assert.deepEqual(history(a)?.slice(0, 2), history(b)?.slice(0, 2));
  assert.notEqual(history(a)?.[2], history(b)?.[2]);
  assert.deepEqual(history(a), history(await replay(9)));
  await assert.rejects(run(figure, { script: [start, { ...change, reading: { date, hour: 5, minute: 6 } }] }), /grain/u);
  await assert.rejects(run({ accepts: {} }, { script: [{ type: "clock", instant: change.instant }] }), /not allowed/u);
});

test("a scripted clock wakes request time once and does not advance with simulated time", async () => {
  const accepts = { time: "request", clock: "second" } as const;
  const seen: string[] = [];
  const { result } = await run({
    accepts, wake: (n: number) => n ? { at: 300 } : "never",
    // eslint-disable-next-line max-params -- TEA update
    update(_m: number, msg: Msg<typeof accepts>, u: UpdateTools<typeof accepts>) {
      seen.push(msg.type + u.clock.second);
      return msg.type === "clock" ? 1 : 0;
    },
  }, { script: [{ tick: 2, type: "clock", instant: "2026-01-01T01:00:03+01:00" }] });
  assert.deepEqual(result.errors, []);
  assert.deepEqual(seen, ["clock3", "tick3"]);
  assert.equal(result.ticksRun, 301);
});

test("untimed rest captures the current drawing and keeps the label without adding an action", async () => {
  const { result, draws } = await run({ accepts: { pointer: ["down"] }, update: () => 1 }, {
    script: [{ type: "rest", label: "start" }, press, { type: "rest", label: "end" }],
  });
  assert.deepEqual(draws, [0, 1]);
  assert.equal(result.inputsRun, 1);
  assert.deepEqual(result.imageFiles, ["input-0000-start.png", "input-0001-end.png"]);
});

test("a refused pointer names the position, accepted kinds and a legal replacement", async () => {
  const release = { ...press, type: "mouseup" };
  const accepts = { pointer: ["hover", "down"] };
  await assert.rejects(run({ accepts }, { script: [press, release] }),
    /input\[1\] mouseup in sequence.*figure.ts accepts.pointer is \["hover", "down"\].*mouseup needs "up", "drag" or "click".*pointer: \["hover", "down", "up"\].*keep mousedown and omit mouseup/u);
  await assert.rejects(run({ accepts: { time: "always", ...accepts } }, { script: [{ ...release, tick: 11 }] }), /mouseup at tick 11.*"up"/u);
  await assert.rejects(run({ accepts: { pointer: ["click"] } }, { script: [{ ...press, type: "mousemove" }] }), /during a press.*pointer: \["click", "hover"\].*phase "move"/u);
});
