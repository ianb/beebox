// `cli perf`'s numbers from one run: frame intervals, latency, spans by step,
// picture totals and what ran inside a long frame.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { PerfRun } from "../../../src/core/perf-data.js";
import { dist, summarize } from "../../../src/headless/perf/summary.js";

const run: PerfRun = {
  begin: 0,
  end: 1000,
  rafs: [0, 16, 33, 50, 120, 136],
  longFrames: [{ startTime: 50, duration: 70, blockingDuration: 20, renderStart: 110, styleAndLayoutStart: 115, scripts: [{ invoker: "FrameRequestCallback", invokerType: "user-callback", sourceFunctionName: "loop", sourceURL: "", sourceCharPosition: 0, startTime: 50, duration: 60, forcedStyleAndLayoutDuration: 0 }] }],
  phases: [
    { label: "idle", start: 0 },
    { label: "pan", start: 40 },
  ],
  probe: {
    loops: [
      { at: 16, ms: 2, spans: { "draw.record": 1 }, calls: { "draw.record": 1 }, recorded: [{ key: "tree", ms: 0.5 }], draw: 1 },
      { at: 60, ms: 55, spans: { "draw.record": 3, "update:wheel": 2 }, calls: { "draw.record": 1, "update:wheel": 4 }, recorded: [], draw: 2 },
    ],
    presents: [
      { draw: 1, again: false, start: 18, submitted: 20, gpuDone: 25, spans: { "render.lower": 1 }, lowered: [{ key: "tree", ms: 1, tiles: 1 }], tilesDrawn: 1, tileHits: 0 },
      { draw: 2, again: false, start: 62, submitted: 110, gpuDone: 130, spans: { "render.lower": 45 }, lowered: [{ key: "map", ms: 45, tiles: 2 }], tilesDrawn: 2, tileHits: 1 },
    ],
    inputs: [{ types: ["wheel", "wheel"], first: 45, last: 55, folded: 60, draw: 2, submitted: 110 }],
  },
  errors: [],
  warnings: [],
  held: undefined,
  ratio: 2,
};

test("dist takes the nearest-rank percentiles", () => {
  assert.deepEqual(dist([5, 1, 3, 2, 4]), { n: 5, p50: 3, p95: 5, max: 5 });
  assert.deepEqual(dist([]), { n: 0, p50: 0, p95: 0, max: 0 });
});

test("each step counts the frames, presents and inputs inside it", () => {
  const s = summarize(run);
  assert.deepEqual(s.phases.map((p) => p.label), ["idle", "pan"]);
  const pan = s.phases[1];
  assert.ok(pan !== undefined);
  // rAFs at 50, 120, 136: intervals 70 and 16.
  assert.equal(pan.frames.max, 70);
  assert.equal(pan.frames.over50, 1);
  assert.equal(pan.presents.n, 1);
  // From the first event of the batch (45) and the last (55) to the submit (110).
  assert.equal(pan.latency.first.max, 65);
  assert.equal(pan.latency.last.max, 55);
  assert.equal(pan.gpu.max, 20);
  assert.equal(pan.spans.find((x) => x.name === "update:wheel")?.calls, 4);
  assert.equal(pan.longFrames.n, 1);
});

test("pictures total their versions and lowered tiles; a long frame lists the runtime spans inside it", () => {
  const s = summarize(run);
  assert.deepEqual(s.pictures.map((p) => [p.key, p.versions, p.tiles]), [["map", 0, 2], ["tree", 1, 1]]);
  const long = s.longFrames[0];
  assert.ok(long !== undefined);
  assert.equal(long.phase, "pan");
  assert.equal(long.render, 10);
  assert.equal(long.runtime[0]?.name, "render.lower");
  assert.match(long.scripts[0] ?? "", /^FrameRequestCallback loop 60 ms$/u);
});

test("a gap that spans a step boundary counts in the step it ends in", () => {
  const s = summarize({ ...run, rafs: [16, 32, 120, 136], phases: [{ label: "a", start: 0 }, { label: "b", start: 100 }] });
  assert.equal(s.phases[1]?.frames.max, 88);
  assert.equal(s.phases[0]?.frames.max, 16);
});
