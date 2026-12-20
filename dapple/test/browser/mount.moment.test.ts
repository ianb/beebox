// mountFigure started at a manifest moment, and the handle's transport for a
// host that builds its own controls: paused, setPaused, tick, furthestTick,
// seed, params, restart, seek and recording. Own process, so the fake DOM
// stays contained.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mountFigure } from "@ianb/dapple/browser";
import type { MountHandle, SceneFigure } from "@ianb/dapple/browser";
import type { Msg } from "@ianb/dapple";
import { FakeElement, asHTMLElement, fakeGpu, runFrames, settle } from "../fake-dom.js";

interface Model {
  readonly ticks: number;
  readonly downs: number;
}

const accepts = { time: "always", pointer: ["down"], params: { gain: { type: "number", min: 0, max: 10, default: 1 }, on: { type: "boolean", default: false } } } as const;
const module = {
  size: { width: 20, height: 20 },
  accepts,
  init: (): Model => ({ ticks: 0, downs: 0 }),
  update: (model: Model, msg: Msg): Model => (msg.type === "tick" ? { ...model, ticks: model.ticks + 1 } : msg.type === "pointer" ? { ...model, downs: model.downs + 1 } : model),
  summary: (model: Model) => ({ ...model }),
  draw: () => null,
};

const manifest = { moments: { late: { inputs: "late.json", at: 89, seed: 5, params: { gain: 4 } } } };
const late = [
  { tick: 10, type: "mousedown", x: 3, y: 3 },
  { tick: 30, type: "param", name: "on", value: true },
  { tick: 200, type: "mousedown", x: 3, y: 3 },
];

interface Mounted {
  handle: MountHandle;
  errors: unknown[];
  params: unknown[];
  host: FakeElement;
  inspected: SceneFigure | undefined;
}

function mount(extra: object): Mounted {
  const errors: unknown[] = [];
  const params: unknown[] = [];
  const host = new FakeElement("div");
  const seen: { figure: SceneFigure | undefined } = { figure: undefined };
  const handle = mountFigure(asHTMLElement(host), { module, manifest, gpu: fakeGpu(), panel: false, onError: (e) => errors.push(e), onParamsChange: (values) => params.push({ ...values }), inspect: (f) => void (seen.figure = f), ...extra });
  return { handle, errors, params, host, get inspected() { return seen.figure; } };
}

test("a mount started at a moment waits there, with the recipe's seed and params, and its inputs up to `at` folded", async () => {
  const m = mount({ moment: "late", momentInputs: late });
  assert.equal(m.handle.paused, true, "before it runs: it will start paused");
  assert.equal(m.handle.tick, 0);
  assert.equal(m.handle.recording(), undefined);
  await settle();
  assert.deepEqual(m.errors, []);
  assert.equal(m.handle.paused, true);
  assert.equal(m.handle.tick, 90);
  assert.equal(m.handle.furthestTick, 90);
  assert.equal(m.inspected?.completedTicks(), 90, "the figure's own count begins where the moment ended");
  assert.equal(m.handle.seed, 5);
  assert.deepEqual({ ...m.handle.params }, { gain: 4, on: true });
  const rec = m.handle.recording();
  assert.deepEqual({ seed: rec?.seed, tick: rec?.tick, at: rec?.at, exact: rec?.exact, params: rec?.params }, { seed: 5, tick: 90, at: 89, exact: true, params: { gain: 4 } });
  // The inputs file: the two inputs before tick 90.
  assert.deepEqual(rec?.inputs, late.slice(0, 2));
  runFrames(5);
  assert.equal(m.handle.tick, 90, "paused: time does not move");
  m.handle();
});

test("the handle's transport: play, pause, seek back and forward, restart", async () => {
  const m = mount({ moment: manifest.moments.late, momentInputs: late, autoplay: true });
  await settle();
  assert.equal(m.handle.paused, false);
  runFrames(8);
  const played = m.handle.tick;
  assert.ok(played > 90, `played on from the moment (${played})`);
  m.handle.setPaused(true);
  assert.equal(m.handle.paused, true);
  m.handle.seek(20);
  assert.equal(m.handle.tick, 20);
  assert.deepEqual({ ...m.handle.params }, { gain: 4, on: false });
  assert.deepEqual(m.params.at(-1), { gain: 4, on: false }, "the host hears the params a seek leaves");
  assert.equal(m.handle.furthestTick, played);
  m.handle.seek(played + 100);
  assert.equal(m.handle.tick, played + 100);
  assert.equal(m.handle.furthestTick, played + 100);
  assert.deepEqual({ ...m.handle.params }, { gain: 4, on: true });
  m.handle.restart(9);
  assert.equal(m.handle.tick, 0);
  assert.equal(m.handle.seed, 9);
  assert.equal(m.handle.furthestTick, 0);
  assert.deepEqual({ ...m.handle.params }, { gain: 4, on: false }, "the run's starting params, not the defaults");
  assert.deepEqual(m.errors, []);
  m.handle();
  m.handle.seek(5);
  assert.equal(m.handle.tick, 0, "after dispose, nothing");
});

test("transport and panel off, the host still drives the figure; calls before it runs wait", async () => {
  const m = mount({ autoplay: false });
  m.handle.setParam("gain", 7);
  m.handle.seek(42);
  await settle();
  runFrames(2);
  assert.equal(m.handle.tick, 42);
  assert.equal(m.handle.params["gain"], 7);
  const built = JSON.stringify(m.host.children.map((c) => c.children.map((x) => x.className)));
  assert.doesNotMatch(built, /dapple-toolbar|dapple-panel/u);
  m.handle();
});

test("a moment the mount cannot start at throws, as a bad module does", () => {
  assert.throws(() => mount({ moment: "missing" }), /unknown moment "missing"/u);
  // Nothing of the failed mount is left in the page.
  const host = new FakeElement("div");
  assert.throws(() => mountFigure(asHTMLElement(host), { module, manifest, gpu: fakeGpu(), moment: { at: -1 } }), /moment\.at must be a nonnegative position/u);
  assert.equal(host.children.length, 0);
  assert.throws(() => mount({ moment: "late" }), /names the inputs file late.json: pass its parsed content as momentInputs/u);
  assert.throws(() => mount({ moment: { params: { gain: 99 } } }), /initial param "gain"/u);
  assert.throws(() => mount({ moment: { inputs: "x.json" }, momentInputs: [{ tick: 1, type: "keydown", key: "a" }] }), /not allowed by accepts/u);
});
