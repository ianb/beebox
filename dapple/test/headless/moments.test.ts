import { TickRecorder } from "../../src/headless/recorder/tick-recorder.js";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { figureManifest, manifestFacts } from "../../src/headless/manifest.js";
import { momentRun, readManifest, validateManifest } from "../../src/headless/moments.js";
import { toTeaModule } from "../../src/headless/tea-load.js";
import { tmpDir } from "../helpers.js";

test("a manifest reserves its schema and leaves host extensions open", () => {
  validateManifest({ hosts: { gallery: { fill: true }, other: { extension: 1 } } });
  for (const bad of [
    { fill: true }, { preview: "missing" }, { moments: { a: { tick: 0 } } },
    { moments: { a: { clock: { date: "2026-02-29" } } } }, { moments: { a: { inputs: "../outside.json" } } },
    { accepts: { drag: true } }, { size: { width: 10, height: 12, other: true } }, { presentation: { panel: 1 } },
    { renderers: { checked: ["svg"] } }, { renderers: { accepted: ["all"] } }, { renderers: { preferred: "webgpu" } },
  ]) assert.throws(() => validateManifest(bad), JSON.stringify(bad));
});

test("a host derives the generated manifest fields from a module it loaded itself", () => {
  const mod = toTeaModule({ accepts: { pointer: ["click"] }, size: { width: 320, height: 200 }, images: { b: new Uint8Array(1), a: new Uint8Array(1) }, update: () => 0, draw: () => null, summary: () => ({}) });
  const facts = manifestFacts(mod);
  assert.deepEqual(facts, { inputVersion: 1, accepts: { time: "none", pointer: ["click"] }, size: { width: 320, height: 200 }, images: ["a", "b"], sound: false, summary: true });
  validateManifest(facts);
});

test("a moment replays the recorded preference and initial settings through a position", () => {
  const dir = tmpDir();
  const file = "tour.json";
  const base = { init: () => 0, update: () => 0, draw: () => null };
  const accepts = { keys: ["a"], clock: "date", seed: true, motion: true, params: { color: { type: "boolean", default: false } } };
  const module = toTeaModule({ ...base, accepts });
  const moment = { inputs: file, at: 1, seed: 6, params: { color: true }, clock: { date: "2026-12-14" } };
  const actions = [{ type: "keydown", key: "a" }, { type: "keyup", key: "a" }];
  writeFileSync(join(dir, file), JSON.stringify([{ type: "motion", reduced: true }, ...actions]));
  const recipe = { module, manifest: { moments: { here: moment } }, name: "here" };
  const run = momentRun(dir, recipe);
  assert.equal(run.reducedMotion, true);
  assert.equal(run.today, moment.clock.date);
  assert.equal(run.seed, 6);
  assert.deepEqual(run.initialParams, moment.params);
  assert.deepEqual(run.inputs.map(i => i.type), ["keydown"]);
  assert.throws(() => momentRun(dir, { ...recipe, name: "toString" }), /unknown moment/u);
  assert.throws(() => momentRun(dir, { ...recipe, manifest: { moments: { here: { ...moment, reducedMotion: false } } } }), /motion differs/u);
  writeFileSync(join(dir, file), JSON.stringify(actions.map((e, i) => ({ ...e, tick: i + 1 }))));
  const timed = momentRun(dir, { ...recipe, module: toTeaModule({ ...base, accepts: { ...accepts, time: "always" } }) });
  assert.equal(timed.ticks, 2);
  assert.deepEqual(timed.inputs.map(i => i.tick), [1]);
});

test("check renders every SVG moment and requires explicit acceptance of each unsupported kind", async () => {
  const dir = tmpDir();
  const entry = join(dir, "figure.ts");
  writeFileSync(entry, `export const accepts = {params:{ink:{type:"boolean",default:false}}};
    export const init = () => 0, update = () => 0;
    export const draw = (d, m, p) => d.line(0,0,50,50,{stroke:"black",strokeWidth:2,...(p.ink && {brush:"bristle"})});`);
  const out = join(dir, "dapple.json");
  const manifest = { moments: { plain: {}, painted: { params: { ink: true } } }, preview: "plain", renderers: { checked: ["svg"] } };
  writeFileSync(out, JSON.stringify(manifest));
  await figureManifest(entry);
  await assert.rejects(figureManifest(entry, { check: true }), /painted: bristle unsupported in SVG/u);
  writeFileSync(out, JSON.stringify({ ...readManifest(dir), renderers: { ...manifest.renderers, accepted: ["bristle"] } }));
  await figureManifest(entry, { check: true });
});

test("a tick 30 moment keeps short call sites even with a large inline asset", async t => {
  const dir = tmpDir();
  const entry = join(dir, "figure.ts");
  writeFileSync(entry, `export const accepts = { time: "always" };
    let starts = 0;
    export const init = () => {
      if (++starts !== 1) throw Error("cached module");
      return "${"a".repeat(100_000)}";
    };
    export const update = (m, msg) => {
      if (msg.tick === 30 && new Error().stack.length > 10000) throw Error("bundle in stack");
      return m;
    };
    export const draw = (d, m) => d.circle(1, 1, m.length / 100000, { fill: "red" });`);
  writeFileSync(join(dir, "dapple.json"), JSON.stringify({ moments: { cover: { at: 30 } }, renderers: { checked: ["svg"] } }));
  await figureManifest(entry);
  const policy = t.mock.method(TickRecorder.prototype, "shouldCapture");
  for (let run = 0; run < 2; run++) {
    await figureManifest(entry, { check: true });
    assert.equal(policy.mock.callCount(), 31);
    assert.deepEqual(policy.mock.calls.filter(c => c.result).map(c => c.arguments[0]), [0, 30]);
    policy.mock.resetCalls();
  }
});

test("a soundtrack names a local asset with credit and optional looping", () => {
  const validate = (src: string, loop: unknown): void =>
    validateManifest({ presentation: { soundtrack: { src, title: "Test", artist: "A", credit: "B", loop } } });
  validate("assets/one.mp3", true);
  for (const path of ["assets/../secret.mp3", "https://example.com/a.mp3", "assets/file.js", "/assets/audio.wav"]) {
    assert.throws(() => validate(path, false), /local audio/u);
  }
  assert.throws(() => validate("assets/test.wav", "yes"), /boolean/u);
});
