// The same-drawing warnings: idle redraws (the model changes, the drawing does not) and static parts rebuilt
// every redraw while the rest moves.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Drawing, View } from "../../../src/core/tea.js";
import { PAGE_LIMITS, RUN_LIMITS, SameDrawingWatch } from "../../../src/scene/same-drawing/watch.js";
import { SceneRecorder } from "../../../src/scene/recorder/view.js";

const IDLE = RUN_LIMITS.idleRedraws;

/** Frames 0..frames-1 drawn by `draw(v, frame)`, each with a new model (`model(frame)`, default `{ frame }`) unless `sameModel`; every warning by frame. */
function run(a: { frames: number; draw: (v: View, frame: number) => Drawing; sameModel?: boolean; model?: (frame: number) => unknown; sounded?: (frame: number) => boolean; watch?: SameDrawingWatch; controls?: (frame: number) => unknown[] }): { frame: number; text: string }[] {
  const rec = new SceneRecorder({ width: 400, height: 300 });
  const watch = a.watch ?? new SameDrawingWatch(RUN_LIMITS);
  const params = {};
  const kept = {};
  const out: { frame: number; text: string }[] = [];
  for (let frame = 0; frame < a.frames; frame++) {
    const { scene, controls } = rec.record((v) => a.draw(v, frame));
    const model = a.sameModel === true ? kept : (a.model?.(frame) ?? { frame });
    for (const text of watch.drew({ frame, scene, controls: a.controls?.(frame) ?? controls, model, params, sounded: a.sounded?.(frame) ?? false })) out.push({ frame, text });
  }
  return out;
}

/** A closed outline of `n` points: heavy enough alone to count as static art. */
function hills(v: View, n: number): Drawing {
  return v.polygon(Array.from({ length: n }, (_, i): [number, number] => [i * (400 / n), 200 + (i % 7) * 3]), { fill: "#4a6", name: "hills" });
}

test("an unchanged drawing from a model that changes every frame warns once, after the limit's idle redraws", () => {
  const draw = (v: View): Drawing => [v.background("#fff"), v.circle(100, 100, 20, { fill: "#c33" })];
  assert.deepEqual(run({ frames: IDLE, draw }), []);
  const warned = run({ frames: 300, draw });
  assert.equal(warned.length, 1);
  assert.equal(warned[0]?.frame, IDLE);
  assert.match(warned[0]?.text ?? "", /return the same model from `update` on `tick`/u);
});

test("redraws from the same model object are not counted", () => {
  assert.deepEqual(run({ frames: 300, sameModel: true, draw: (v) => v.circle(100, 100, 20, { fill: "#c33" }) }), []);
});

test("an ease that never quite arrives counts as unchanged once it is within a billionth", () => {
  // x += (0 - x) * 0.22 from 1: below 1e-9 after about 84 frames, never exactly 0 in 300.
  const xs: number[] = [1];
  for (let i = 1; i < 300; i++) xs.push((xs[i - 1] ?? 0) * 0.78);
  const warned = run({ frames: 300, draw: (v, f) => v.at({ rotate: xs[f] ?? 0 }, v.rect(0, 0, 50, 10, { fill: "#333" })) });
  assert.equal(warned.length, 1);
  assert.ok((warned[0]?.frame ?? 0) > 84 + IDLE - 5);
});

test("motion far below a pixel in local units, under a large scale, is not idle", () => {
  const warned = run({ frames: 300, draw: (v, f) => v.at({ scale: 10_000 }, v.rect((f % 2) * 0.00009, 0, 0.01, 0.01, { fill: "#333" })) });
  assert.deepEqual(warned, []);
});

test("a drawing that changes every frame never warns, even beside small static art", () => {
  const warned = run({ frames: 300, draw: (v, f) => [v.background("#fff"), hills(v, 50), v.circle(f, 100, 20, { fill: "#c33" })] });
  assert.deepEqual(warned, []);
});

test("large static art rebuilt while something else moves warns, naming it; in a picture it does not", () => {
  const warned = run({ frames: 300, draw: (v, f) => [v.background("#fff"), hills(v, 500), v.circle(f, 100, 20, { fill: "#c33" })] });
  assert.equal(warned.length, 1);
  assert.match(warned[0]?.text ?? "", /polygon "hills"/u);
  assert.match(warned[0]?.text ?? "", /v\.picture/u);
  const pictured = run({
    frames: 300,
    draw: (v, f) => [v.background("#fff"), v.place(v.picture({ key: "hills" }, () => hills(v, 500)), 0, 0), v.circle(f, 100, 20, { fill: "#c33" })],
  });
  assert.deepEqual(pictured, []);
});

test("two large parts that take turns changing are not static art", () => {
  const warned = run({
    frames: 300,
    draw: (v, f) => [
      v.group({}, hills(v, 500 + Math.floor(f / 2) * 2)),
      v.group({}, hills(v, 500 + Math.floor((f + 1) / 2) * 2)),
    ],
  });
  assert.deepEqual(warned, []);
});

test("many placements of a kept picture beside a moving shape are not static art", () => {
  const warned = run({
    frames: 300,
    draw: (v, f) => {
      const dot = v.picture({ key: "dot" }, () => v.circle(2, 2, 2, { fill: "#000" }));
      return [Array.from({ length: 600 }, (_, i) => v.place(dot, (i % 30) * 10, Math.floor(i / 30) * 10)), v.circle(f, 100, 20, { fill: "#c33" })];
    },
  });
  assert.deepEqual(warned, []);
});

test("a shader input that changes is not idle, however small the change", () => {
  const code = "fn shade(px: Pixel) -> vec3f { return vec3f(inputs.level * 1e9, 0.0, 0.0); }";
  const warned = run({ frames: 200, draw: (v, f) => v.group({ effects: { shader: { code, inputs: { level: (f % 60) * 1e-11 } } } }, v.rect(0, 0, 50, 50, { fill: "#fff" })) });
  assert.deepEqual(warned, []);
});

test("a control that moves over still art is not idle", () => {
  const warned = run({ frames: 200, draw: (v) => v.rect(0, 0, 50, 50, { fill: "#333" }), controls: (f) => [{ name: "answer", box: { x: f, y: 0, w: 40, h: 20 } }] });
  assert.deepEqual(warned, []);
});

test("static art beside a sibling that changes now and then still warns", () => {
  const warned = run({
    frames: 200,
    draw: (v, f) => [v.group({}, [hills(v, 500), v.circle(Math.floor(f / 30), 50, 5, { fill: "#000" })]), v.circle(f, 100, 20, { fill: "#c33" })],
  });
  assert.equal(warned.length, 1);
  assert.match(warned[0]?.text ?? "", /polygon "hills"/u);
});

test("a frame number that goes back (a restart) starts a new run, and the warning can come again", () => {
  const watch = new SameDrawingWatch(RUN_LIMITS);
  const draw = (v: View): Drawing => v.circle(100, 100, 20, { fill: "#c33" });
  assert.deepEqual(run({ frames: IDLE, draw, watch }), []);
  const again = run({ frames: 200, draw, watch });
  assert.equal(again.length, 1);
  assert.equal(again[0]?.frame, IDLE);
});

test("redraws only for new params warn without the advice about tick", () => {
  const rec = new SceneRecorder({ width: 400, height: 300 });
  const watch = new SameDrawingWatch(RUN_LIMITS);
  const model = {};
  const out: string[] = [];
  for (let frame = 0; frame <= IDLE; frame++) {
    const { scene, controls } = rec.record((v) => v.circle(100, 100, 20, { fill: "#c33" }));
    out.push(...watch.drew({ frame, scene, controls, model, params: { unused: frame }, sounded: false }));
  }
  assert.equal(out.length, 1);
  assert.doesNotMatch(out[0] ?? "", /tick|[Cc]hanging/u);
  assert.match(out[0] ?? "", /Keep the drawing in a `v\.picture`/u);
});

const still = (v: View): Drawing => v.circle(100, 100, 20, { fill: "#c33" });

test("page limits stay quiet at 59 idle redraws where run limits warn at 10", () => {
  assert.deepEqual(run({ frames: 60, draw: still, watch: new SameDrawingWatch(PAGE_LIMITS) }), []);
  assert.equal(run({ frames: 60, draw: still, watch: new SameDrawingWatch(RUN_LIMITS) })[0]?.frame, 10);
});

test("idle redraws whose model started a sound do not count", () => {
  assert.deepEqual(run({ frames: 200, draw: still, sounded: () => true }), []);
  // A step sequencer sounding every other frame: each sounding redraw ends the run of idle ones.
  assert.deepEqual(run({ frames: 200, draw: still, sounded: (f) => f % 2 === 0 }), []);
  // Sounding once, then quiet: the quiet redraws after it count from there.
  assert.equal(run({ frames: 200, draw: still, sounded: (f) => f === 5 })[0]?.frame, 5 + IDLE);
});

/** The one idle warning `model(frame)` gives over a still drawing. */
const warning = (model: (frame: number) => unknown): string => run({ frames: 40, draw: still, model })[0]?.text ?? "";

test("the idle warning names the model fields that changed", () => {
  assert.match(warning((f) => ({ t: f / 60, on: true })), /Changing: `t` \(10 of 10 idle redraws\)\. To keep when something started, set a flag in the click and stamp `msg\.frame` in the next `tick`\./u);
  const nested = warning((f) => ({ ball: { x: 5, vy: f * 1e-3 } }));
  assert.match(nested, /Changing: `ball\.vy` \(10 of 10 idle redraws\)\./u);
  assert.doesNotMatch(nested, /stamp/u);
  assert.match(warning((f) => ({ balls: [{ y: 0 }, { y: 0 }, { y: f }] })), /`balls\[2\]\.y`/u);
});

test("a new model equal to the last one is named as such", () => {
  assert.match(warning(() => ({ dusk: 0.5 })), /`update` returned a new model equal to the last one; return `model` itself\./u);
});

test("values that are not plain data are compared by identity and named", () => {
  assert.match(warning((f) => ({ m: new Map([["a", 1]]), n: f > 1000 })), /Changing: `m` /u);
});

test("an array that only grew holes, and a field set to undefined, are changes", () => {
  // `[]` and a one-hole array (length 1, no element) differ only in `length`.
  assert.match(warning((f) => ({ xs: Object.assign([], { length: f % 2 }) })), /Changing: `xs\.length` /u);
  assert.match(warning((f) => (f % 2 === 0 ? {} : { x: undefined })), /Changing: `x` /u);
  assert.match(warning((f) => ({ "a.b": f, a: { b: f } })), /`\["a\.b"\]` \(10 of 10 idle redraws\), `a\.b` \(10 of 10 idle redraws\)/u);
});

test("a model too large to walk is not compared, and gets no field text", () => {
  const text = warning((f) => ({ xs: Array.from({ length: 20_000 }, () => 0), tail: f }));
  assert.match(text, /returned the same drawing/u);
  assert.doesNotMatch(text, /Changing|equal to the last/u);
});

test("the summary counts idle redraws after both warnings fired, with their fields", () => {
  const watch = new SameDrawingWatch(RUN_LIMITS, { summary: true });
  // Moving for 20 frames, still with a ticking `t` for 30, moving again, still again for 30.
  const x = (f: number): number => (f < 20 ? f : f < 50 ? 20 : f < 60 ? f - 30 : 30);
  const warned = run({ frames: 90, draw: (v, f) => v.circle(x(f), 100, 20, { fill: "#c33" }), model: (f) => ({ t: f }), watch });
  assert.equal(warned.length, 1);
  assert.deepEqual(watch.summary(), ["idle: 59 of 89 redraws drew the same drawing (longest run 30, frames 20–50); changing: `t` (59)."]);
});

test("the summary names static parts that stayed for a while without warning", () => {
  const watch = new SameDrawingWatch(RUN_LIMITS, { summary: true });
  assert.deepEqual(run({ frames: 12, draw: (v, f) => [hills(v, 150), v.circle(f, 100, 20, { fill: "#c33" })], watch }), []);
  assert.match(watch.summary().join("\n"), /^static: 151 nodes, glyphs and points stayed the same for 11 redraws \(frames 0–11\), most in polygon "hills"; a `v\.picture` keeps them\.$/u);
});
