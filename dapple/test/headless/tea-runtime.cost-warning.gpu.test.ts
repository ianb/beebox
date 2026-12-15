// The cost warning (gpu/budget.ts): a tick whose work counters pass a budget
// warns once, naming the drawings, in the transcript and in the run result;
// cheaper ways to draw the same thing stay quiet.
import assert from "node:assert/strict";
import { test } from "node:test";
import { teaRun } from "../../src/headless/tea-runtime/runner.js";
import { toTeaModule } from "../../src/headless/tea-load.js";
import type { Drawing, Msg, DrawTools } from "../../src/core/tea.js";
import { readTranscript, teaRunOptions, tmpDir } from "../helpers.js";
import { sharedGpu } from "../../src/headless/scene/surface.js";
import { GpuRenderer } from "../../src/gpu/renderer.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";

interface Model {
  tick: number;
}
const ticks = { init: (): Model => ({ tick: 0 }), update: (model: Model, msg: Msg): Model => (msg.type === "tick" ? { tick: msg.tick } : model) };

/** 24 sparks in a grid, each drawn by `spark`, from tick `from` on. */
function sparks(spark: (d: DrawTools, at: { x: number; y: number; i: number }) => Drawing, from?: number): ReturnType<typeof toTeaModule> {
  return toTeaModule({
    accepts: { time: "always" },
    size: { width: 480, height: 320 },
    ...ticks,
    draw: (d: DrawTools, model: Model) => [d.background("#101018"), model.tick < (from ?? 0) ? null : Array.from({ length: 24 }, (_, i) => spark(d, { x: 40 + (i % 6) * 80, y: 50 + Math.floor(i / 6) * 70, i }))],
  });
}

const glowing = sparks((d, at) => d.circle(at.x, at.y, 8, { fill: "#ffd84a", name: `spark-${at.i}`, effects: { glow: { blur: 12, color: "#ff9a2e", strength: 3 } } }));

test("24 shapes with large glows warn, naming them and the fix", async () => {
  const dir = tmpDir();
  const result = await teaRun(teaRunOptions(glowing, { outDir: dir, ticks: 3, ratio: 2 }));
  assert.equal(result.warnings.length, 1, result.warnings.join("\n"));
  const w = result.warnings[0] ?? "";
  assert.match(w, /^slow tick 0: 120 effect passes, over the budget of 100 effect passes for ratio 2\. Most from circle "spark-\d+"/u);
  assert.match(w, /and 21 more\. Each shape or group with `effects` is a layer of its own/u);
  assert.match(w, /Inspected: snapshots only; run with --timing to inspect every tick\.$/u);
  assert.ok(readTranscript(dir).includes(`**[tick 0]** warn: ${w}`), "the warning is in the transcript");
});

test("the same sparks with radial-gradient glows stay quiet", async () => {
  const soft = sparks((d, at) => d.circle(at.x, at.y, 30, { name: `spark-${at.i}`, fill: d.radialGradient(at.x, at.y, 30, [[0, "#ffd84a"], [0.27, "#ffd84a"], [0.3, "rgba(255,154,46,0.6)"], [1, "rgba(255,154,46,0)"]]) }));
  const result = await teaRun(teaRunOptions(soft, { outDir: tmpDir(), ticks: 3, ratio: 2 }));
  assert.deepEqual(result.warnings, []);
});

test("brushed strokes prepared afresh every tick warn from the second tick", async () => {
  const boiling = toTeaModule({
    accepts: { time: "always" },
    size: { width: 400, height: 300 },
    ...ticks,
    // Each stroke's points move every tick, so each tick prepares every stroke again.
    draw: (d: DrawTools, model: Model) => Array.from({ length: 130 }, (_, i) => d.curve([[20, 10 + i * 2], [200, 14 + i * 2 + model.tick], [380, 10 + i * 2]], false, { brush: "pencil", stroke: "#333", strokeWidth: 2, name: `line-${i}` })),
  });
  const result = await teaRun(teaRunOptions(boiling, { outDir: tmpDir(), ticks: 3, every: 1 }));
  assert.equal(result.warnings.length, 1, result.warnings.join("\n"));
  assert.match(result.warnings[0] ?? "", /^slow tick 1: 130 brushed strokes prepared afresh, over the budget of 120 .* for ratio 1\. Most from curve "line-\d+"/u);
});

test("one large symbol turned every tick warns by the tile pixels it redraws", async () => {
  const turning = toTeaModule({
    accepts: { time: "always" },
    size: { width: 900, height: 700 },
    ...ticks,
    draw: (d: DrawTools, model: Model) => {
      const big = d.symbol({ key: "big", width: 800, height: 600 }, () => [d.rect(0, 0, 800, 600, { fill: "#e8dcc0" }), d.circle(400, 300, 200, { fill: "#a03020" })]);
      return d.group({ translate: [450, 350], rotate: (model.tick * 0.05) * (180 / Math.PI) }, d.use(big, -400, -300));
    },
  });
  const result = await teaRun(teaRunOptions(turning, { outDir: tmpDir(), ticks: 3, every: 1, ratio: 2, tiles: true }));
  assert.equal(result.warnings.length, 1, result.warnings.join("\n"));
  assert.match(result.warnings[0] ?? "", /^slow tick 1: [\d.]+ M device pixels of symbol tiles redrawn, over the budget of 1\.5 M .* Most from symbol "big"/u);
});

test("a clip by a long self-crossing outline over the canvas warns by its edge tests", async () => {
  // 1,200 points winding three times round: not one simple shape, so each pixel tests every edge.
  const outline = Array.from({ length: 1200 }, (_, i): [number, number] => {
    const a = (i / 1200) * Math.PI * 6;
    const r = 300 + 40 * Math.sin(i * 0.7);
    return [450 + r * Math.cos(a), 350 + r * 0.8 * Math.sin(a)];
  });
  const wiped = toTeaModule({
    accepts: { time: "always" },
    size: { width: 900, height: 700 },
    ...ticks,
    draw: (d: DrawTools, model: Model) => d.clip(outline, d.rect(0, 0, 900, 700, { fill: model.tick % 2 === 0 ? "#335" : "#353" })),
  });
  const result = await teaRun(teaRunOptions(wiped, { outDir: tmpDir(), ticks: 2, ratio: 2 }));
  assert.equal(result.warnings.length, 1, result.warnings.join("\n"));
  assert.match(result.warnings[0] ?? "", /^slow tick 0: [\d,]+ M clip edge tests, over the budget of [\d,]+ M .* Most from unnamed clip at \(\d+, \d+\)/u);
});

test("a lit group of thirty large bevels under four lights warns by its lighting reads", async () => {
  const bevels = toTeaModule({
    accepts: { time: "always" },
    size: { width: 900, height: 700 },
    ...ticks,
    draw: (d: DrawTools) => d.group({ lighting: { ambient: "#202020", shadows: "soft" } }, [
      d.rect(0, 0, 900, 700, { fill: "#556" }),
      Array.from({ length: 30 }, (_, i) => d.rect(20 + (i % 6) * 145, 20 + Math.floor(i / 6) * 135, 130, 120, { fill: "#a86", material: { bevel: 24 } })),
      [0, 1, 2, 3].map((k) => d.light({ kind: "point", at: [150 + k * 200, 350], height: 120, color: "#fff", energy: 1, reach: 600 })),
    ]),
  });
  const result = await teaRun(teaRunOptions(bevels, { outDir: tmpDir(), ticks: 1, ratio: 2 }));
  assert.equal(result.warnings.length, 1, result.warnings.join("\n"));
  assert.match(result.warnings[0] ?? "", /^slow tick 0: \d+ M texel reads by lighting, over the budget of 300 M/u);
});

test("a blur widened past the device-space ceiling by a scale-up is drawn cut to it, once", async () => {
  const wide = toTeaModule({
    accepts: { time: "always" },
    size: { width: 300, height: 200 },
    ...ticks,
    draw: (d: DrawTools) => d.group({ scale: 4 }, d.group({ effects: { blur: 100 }, name: "fog" }, d.rect(10, 10, 20, 20, { fill: "#888" }))),
  });
  const result = await teaRun(teaRunOptions(wide, { outDir: tmpDir(), ticks: 3, every: 1, ratio: 2 }));
  assert.deepEqual(result.errors, []);
  // Still a wide blur over the canvas: it also warns as the effect reads it costs.
  const cut = result.warnings.filter((w) => w.includes("reach past what the renderer draws"));
  assert.equal(cut.length, 1, result.warnings.join("\n"));
  assert.match(cut[0] ?? "", /^tick 0: the effects of group "fog" reach past what the renderer draws \(a blur's σ up to 256 device pixels/u);
});

test("drawings named alike in different symbols stay apart in the warning", async () => {
  const rims = toTeaModule({
    accepts: { time: "always" },
    size: { width: 600, height: 400 },
    ...ticks,
    // Symbols unturned in tick 0 and turned in tick 1 are drawn again in tick 1, through their canonical layers, so
    // their rims' effects are that tick's work.
    draw: (d: DrawTools, model: Model) => {
      const rim = (x: number, y: number): Drawing => d.circle(x, y, 6, { fill: "#fd5", name: "rim", effects: { glow: { blur: 10, color: "#f80" } } });
      const a = d.symbol({ key: "A" }, () => rim(10, 10));
      const b = d.symbol({ key: "B" }, () => Array.from({ length: 20 }, (_, i) => rim(20 + (i % 5) * 60, 20 + Math.floor(i / 5) * 60)));
      return [d.group({ rotate: (model.tick * 0.01) * (180 / Math.PI) }, d.use(a, 40, 40)), d.group({ rotate: (model.tick * 0.01) * (180 / Math.PI) }, d.use(b, 200, 60))];
    },
  });
  const result = await teaRun(teaRunOptions(rims, { outDir: tmpDir(), ticks: 2, every: 1, ratio: 2 }));
  const passes = result.warnings.find((w) => w.includes("effect passes, over"));
  assert.ok(passes !== undefined, result.warnings.join("\n"));
  // Each rim is its own drawing (its symbol and path), not one "rim" summing all 21: in tick 1 each symbol is one layer.
  assert.match(passes, /Most from circle "rim" in symbol "A" \(5 effect passes\), circle "rim" in symbol "B" \(5 effect passes\), circle "rim" in symbol "B" \(5 effect passes\) and 18 more\./u);
});

test("a widened blur clipped out of sight draws nothing and says nothing", async () => {
  const hidden = toTeaModule({
    accepts: { time: "always" },
    size: { width: 300, height: 200 },
    ...ticks,
    draw: (d: DrawTools) => d.clip([[250, 150], [260, 150], [260, 160], [250, 160]], d.group({ scale: 4 }, d.group({ effects: { blur: 100 }, name: "fog" }, d.rect(-200, -200, 5, 5, { fill: "#888" })))),
  });
  const result = await teaRun(teaRunOptions(hidden, { outDir: tmpDir(), ticks: 2, every: 1, ratio: 2 }));
  assert.deepEqual(result.warnings.filter((w) => w.includes("reach past")), []);
});

test("brush dabs are counted as the atlas lays them: erasers past a group's ink are neither laid nor counted", async () => {
  const gpu = await sharedGpu();
  if (gpu === undefined) return;
  const renderer = new GpuRenderer(gpu);
  try {
    const scene = new SceneRecorder({ width: 400, height: 300 }).record((d) => d.group({ isolate: true }, [
      d.rect(10, 10, 10, 10, { fill: "#000" }),
      Array.from({ length: 8 }, (_, i) => d.line(100, 40 + i * 30, 380, 40 + i * 30, { stroke: "#000", strokeWidth: 24, brush: "ink", erase: true })),
    ])).scene;
    await renderer.render(scene, 1);
    assert.equal(renderer.stats.markPages, 0, "no mark is laid");
    assert.equal(renderer.stats.work.totals.brushArea, 0, "no dab is counted");
  } finally {
    renderer.destroy();
  }
});

test("one large symbol placed fifty times over itself warns by the pixels composited", async () => {
  const stacked = toTeaModule({
    accepts: { time: "always" },
    size: { width: 800, height: 600 },
    ...ticks,
    draw: (d: DrawTools) => {
      const card = d.symbol({ key: "card", width: 760, height: 560 }, () => d.rect(0, 0, 760, 560, { fill: "rgba(200,180,120,0.05)" }));
      return Array.from({ length: 50 }, (_, i) => d.use(card, 10 + (i % 5), 10 + (i % 7)));
    },
  });
  const result = await teaRun(teaRunOptions(stacked, { outDir: tmpDir(), ticks: 2, every: 1, ratio: 2, tiles: true }));
  const over = result.warnings.find((w) => w.includes("pixels composited"));
  assert.ok(over !== undefined, result.warnings.join("\n"));
  // Judged on the tick the symbol is first drawn too: laying it down fifty times is not part of drawing it.
  assert.match(over, /^slow tick 0: .* Most from symbol "card" placed \(\d+ M pixels composited from layers\)/u);
});

test("twelve large washed symbols share one tick's budget for fixed layers; the rest draw what can be seen", async () => {
  const gpu = await sharedGpu();
  if (gpu === undefined) return;
  const renderer = new GpuRenderer(gpu);
  try {
    const scene = new SceneRecorder({ width: 1280, height: 800 }).record((d) => Array.from({ length: 12 }, (_, i) => {
      const pic = d.symbol({ key: `wash-${i}` }, () => d.group({ effects: { wash: { bleed: 1 } } }, d.rect(0, 0, 1500, 1000, { fill: "#48c" })));
      return d.use(pic, -i * 10, -i * 10);
    })).scene;
    await renderer.render(scene, 1);
    // A 1280×800 canvas gets 16 backing stores (62.5 MB); each fixed layer is about 6 MB kept and 31 MB of working
    // storage: only the first few fit; the rest fall back.
    const { fixed: drawn } = renderer.stats.turns;
    assert.ok(drawn > 0 && drawn < 12, `${drawn} fixed layers drawn`);
    assert.ok(drawn * 1532 * 1032 * 4 <= 1280 * 800 * 4 * 16, `${drawn} fixed layers fit the tick's budget`);
  } finally {
    renderer.destroy();
  }
});

test("a washed symbol wholly off the canvas draws nothing", async () => {
  const gpu = await sharedGpu();
  if (gpu === undefined) return;
  const renderer = new GpuRenderer(gpu);
  try {
    const scene = new SceneRecorder({ width: 400, height: 300 }).record((d) => d.use(d.symbol({ key: "far" }, () => d.group({ effects: { wash: {} } }, d.rect(0, 0, 3000, 1800, { fill: "#48c" }))), 5000, 0)).scene;
    await renderer.render(scene, 1);
    assert.equal(renderer.stats.tilesDrawn, 0);
    assert.equal(renderer.held.tiles, 0);
  } finally {
    renderer.destroy();
  }
});

test("with --timing a warning between captures is written without capturing that tick", async () => {
  const dir = tmpDir();
  const late = sparks((d, at) => d.circle(at.x, at.y, 8, { fill: "#ffd84a", effects: { glow: { blur: 12, color: "#ff9a2e" } } }), 3);
  const result = await teaRun(teaRunOptions(late, { outDir: dir, ticks: 6, every: 0, timing: true }));
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0] ?? "", /^slow tick 3: .*Inspected: every tick \(--timing\)\.$/u);
  const transcript = readTranscript(dir);
  assert.ok(transcript.includes("**[tick 3]** warn: slow tick 3"), "the warning is under tick 3");
  assert.equal(result.imageCount, 2, "only ticks 0 and 5 are captured");
  assert.match(transcript, /gpu summary over 6 rendered ticks/u);
  assert.match(transcript, /most work over the run, by drawing: effect texel reads: unnamed circle at \(\d+, \d+\)/u);
});
