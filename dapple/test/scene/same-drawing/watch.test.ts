// The same-drawing warnings: idle redraws (the model changes, the drawing does not) and static parts rebuilt
// every redraw while the rest moves.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Drawing, DrawTools } from "../../../src/core/tea.js";
import { PAGE_LIMITS, RUN_LIMITS, SameDrawingWatch } from "../../../src/scene/same-drawing/watch.js";
import { SceneRecorder } from "../../../src/scene/recorder/view.js";

const IDLE = RUN_LIMITS.idleRedraws;

/** Ticks 0..ticks-1 drawn by `draw(d, tick)`, each with a new model (`model(tick)`, default `{ tick }`) unless `sameModel`; every warning by tick. */
function run(a: { ticks: number; draw: (d: DrawTools, tick: number) => Drawing; sameModel?: boolean; model?: (tick: number) => unknown; sounded?: (tick: number) => boolean; watch?: SameDrawingWatch; controls?: (tick: number) => unknown[] }): { tick: number; text: string }[] {
  const rec = new SceneRecorder({ width: 400, height: 300 });
  const watch = a.watch ?? new SameDrawingWatch(RUN_LIMITS);
  const params = {};
  const kept = {};
  const out: { tick: number; text: string }[] = [];
  for (let tick = 0; tick < a.ticks; tick++) {
    const { scene, controls } = rec.record((d) => a.draw(d, tick));
    const model = a.sameModel === true ? kept : (a.model?.(tick) ?? { tick });
    for (const text of watch.drew({ tick, scene, controls: a.controls?.(tick) ?? controls, model, params, sounded: a.sounded?.(tick) ?? false })) out.push({ tick, text });
  }
  return out;
}

/** A closed outline of `n` points: heavy enough alone to count as static art. */
function hills(d: DrawTools, n: number): Drawing {
  return d.polygon(Array.from({ length: n }, (_, i): [number, number] => [i * (400 / n), 200 + (i % 7) * 3]), { fill: "#4a6", name: "hills" });
}

test("an unchanged drawing from a model that changes every tick warns once, after the limit's idle redraws", () => {
  const draw = (d: DrawTools): Drawing => [d.background("#fff"), d.circle(100, 100, 20, { fill: "#c33" })];
  assert.deepEqual(run({ ticks: IDLE, draw }), []);
  const warned = run({ ticks: 300, draw });
  assert.equal(warned.length, 1);
  assert.equal(warned[0]?.tick, IDLE);
  assert.match(warned[0]?.text ?? "", /return the same model from `update` on `tick`/u);
});

test("redraws from the same model object are not counted", () => {
  assert.deepEqual(run({ ticks: 300, sameModel: true, draw: (d) => d.circle(100, 100, 20, { fill: "#c33" }) }), []);
});

test("an ease that never quite arrives counts as unchanged once it is within a billionth", () => {
  // x += (0 - x) * 0.22 from 1: below 1e-9 after about 84 ticks, never exactly 0 in 300.
  const xs: number[] = [1];
  for (let i = 1; i < 300; i++) xs.push((xs[i - 1] ?? 0) * 0.78);
  const warned = run({ ticks: 300, draw: (d, f) => d.group({ rotate: (xs[f] ?? 0) * (180 / Math.PI) }, d.rect(0, 0, 50, 10, { fill: "#333" })) });
  assert.equal(warned.length, 1);
  assert.ok((warned[0]?.tick ?? 0) > 84 + IDLE - 5);
});

test("motion far below a pixel in local units, under a large scale, is not idle", () => {
  const warned = run({ ticks: 300, draw: (d, f) => d.group({ scale: 10_000 }, d.rect((f % 2) * 0.00009, 0, 0.01, 0.01, { fill: "#333" })) });
  assert.deepEqual(warned, []);
});

test("a drawing that changes every tick never warns, even beside small static art", () => {
  const warned = run({ ticks: 300, draw: (d, f) => [d.background("#fff"), hills(d, 50), d.circle(f, 100, 20, { fill: "#c33" })] });
  assert.deepEqual(warned, []);
});

test("large static art rebuilt while something else moves warns, naming it; in a symbol it does not", () => {
  const warned = run({ ticks: 300, draw: (d, f) => [d.background("#fff"), hills(d, 500), d.circle(f, 100, 20, { fill: "#c33" })] });
  assert.equal(warned.length, 1);
  assert.match(warned[0]?.text ?? "", /polygon "hills"/u);
  assert.match(warned[0]?.text ?? "", /d\.symbol/u);
  const symbold = run({
    ticks: 300,
    draw: (d, f) => [d.background("#fff"), d.use(d.symbol({ key: "hills" }, () => hills(d, 500)), 0, 0), d.circle(f, 100, 20, { fill: "#c33" })],
  });
  assert.deepEqual(symbold, []);
});

test("two large parts that take turns changing are not static art", () => {
  const warned = run({
    ticks: 300,
    draw: (d, f) => [
      d.group({ isolate: true }, hills(d, 500 + Math.floor(f / 2) * 2)),
      d.group({ isolate: true }, hills(d, 500 + Math.floor((f + 1) / 2) * 2)),
    ],
  });
  assert.deepEqual(warned, []);
});

test("many placements of a kept symbol beside a moving shape are not static art", () => {
  const warned = run({
    ticks: 300,
    draw: (d, f) => {
      const dot = d.symbol({ key: "dot" }, () => d.circle(2, 2, 2, { fill: "#000" }));
      return [Array.from({ length: 600 }, (_, i) => d.use(dot, (i % 30) * 10, Math.floor(i / 30) * 10)), d.circle(f, 100, 20, { fill: "#c33" })];
    },
  });
  assert.deepEqual(warned, []);
});

test("a shader input that changes is not idle, however small the change", () => {
  const code = "fn shade(px: Pixel) -> vec3f { return vec3f(inputs.level * 1e9, 0.0, 0.0); }";
  const warned = run({ ticks: 200, draw: (d, f) => d.group({ effects: { shader: { code, inputs: { level: (f % 60) * 1e-11 } } } }, d.rect(0, 0, 50, 50, { fill: "#fff" })) });
  assert.deepEqual(warned, []);
});

test("a control that moves over still art is not idle", () => {
  const warned = run({ ticks: 200, draw: (d) => d.rect(0, 0, 50, 50, { fill: "#333" }), controls: (f) => [{ name: "answer", box: { x: f, y: 0, w: 40, h: 20 } }] });
  assert.deepEqual(warned, []);
});

test("static art beside a sibling that changes now and then still warns", () => {
  const warned = run({
    ticks: 200,
    draw: (d, f) => [d.group({ isolate: true }, [hills(d, 500), d.circle(Math.floor(f / 30), 50, 5, { fill: "#000" })]), d.circle(f, 100, 20, { fill: "#c33" })],
  });
  assert.equal(warned.length, 1);
  assert.match(warned[0]?.text ?? "", /polygon "hills"/u);
});

test("a tick number that goes back (a restart) starts a new run, and the warning can come again", () => {
  const watch = new SameDrawingWatch(RUN_LIMITS);
  const draw = (d: DrawTools): Drawing => d.circle(100, 100, 20, { fill: "#c33" });
  assert.deepEqual(run({ ticks: IDLE, draw, watch }), []);
  const again = run({ ticks: 200, draw, watch });
  assert.equal(again.length, 1);
  assert.equal(again[0]?.tick, IDLE);
});

test("redraws only for new params warn without the advice about tick", () => {
  const rec = new SceneRecorder({ width: 400, height: 300 });
  const watch = new SameDrawingWatch(RUN_LIMITS);
  const model = {};
  const out: string[] = [];
  for (let tick = 0; tick <= IDLE; tick++) {
    const { scene, controls } = rec.record((d) => d.circle(100, 100, 20, { fill: "#c33" }));
    out.push(...watch.drew({ tick, scene, controls, model, params: { unused: tick }, sounded: false }));
  }
  assert.equal(out.length, 1);
  assert.doesNotMatch(out[0] ?? "", /\btick\b|[Cc]hanging/u);
  assert.match(out[0] ?? "", /Keep the drawing in a `d\.symbol`/u);
});

const still = (d: DrawTools): Drawing => d.circle(100, 100, 20, { fill: "#c33" });

test("page limits stay quiet at 59 idle redraws where run limits warn at 10", () => {
  assert.deepEqual(run({ ticks: 60, draw: still, watch: new SameDrawingWatch(PAGE_LIMITS) }), []);
  assert.equal(run({ ticks: 60, draw: still, watch: new SameDrawingWatch(RUN_LIMITS) })[0]?.tick, 10);
});

test("idle redraws whose model started a sound do not count", () => {
  assert.deepEqual(run({ ticks: 200, draw: still, sounded: () => true }), []);
  // A step sequencer sounding every other tick: each sounding redraw ends the run of idle ones.
  assert.deepEqual(run({ ticks: 200, draw: still, sounded: (f) => f % 2 === 0 }), []);
  // Sounding once, then quiet: the quiet redraws after it count from there.
  assert.equal(run({ ticks: 200, draw: still, sounded: (f) => f === 5 })[0]?.tick, 5 + IDLE);
});

/** The one idle warning `model(tick)` gives over a still drawing. */
const warning = (model: (tick: number) => unknown): string => run({ ticks: 40, draw: still, model })[0]?.text ?? "";

test("the idle warning names the model fields that changed", () => {
  assert.match(warning((f) => ({ t: f / 60, on: true })), /Changing: `t` \(10 of 10 idle redraws\)\. To keep when something started, set a flag in the click and stamp `msg\.tick` in the next `tick`\./u);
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
  // Moving for 20 ticks, still with a ticking `t` for 30, moving again, still again for 30.
  const x = (f: number): number => (f < 20 ? f : f < 50 ? 20 : f < 60 ? f - 30 : 30);
  const warned = run({ ticks: 90, draw: (d, f) => d.circle(x(f), 100, 20, { fill: "#c33" }), model: (f) => ({ t: f }), watch });
  assert.equal(warned.length, 1);
  assert.deepEqual(watch.summary(), ["idle: 59 of 89 redraws drew the same drawing (longest run 30, ticks 20–50); changing: `t` (59)."]);
});

test("the summary names static parts that stayed for a while without warning", () => {
  const watch = new SameDrawingWatch(RUN_LIMITS, { summary: true });
  assert.deepEqual(run({ ticks: 12, draw: (d, f) => [hills(d, 150), d.circle(f, 100, 20, { fill: "#c33" })], watch }), []);
  assert.match(watch.summary().join("\n"), /^static: 151 nodes, glyphs and points stayed the same for 11 redraws \(ticks 0–11\), most in polygon "hills"; a `d\.symbol` keeps them\.$/u);
});
