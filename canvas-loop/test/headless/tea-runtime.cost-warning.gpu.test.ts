// The cost warning (gpu/budget.ts): a frame whose work counters pass a budget
// warns once, naming the drawings, in the transcript and in the run result;
// cheaper ways to draw the same thing stay quiet.
import assert from "node:assert/strict";
import { test } from "node:test";
import { teaRun } from "../../src/headless/tea-runtime/runner.js";
import { toTeaModule } from "../../src/headless/tea-load.js";
import type { Drawing, Msg, View } from "../../src/core/tea.js";
import { readTranscript, teaRunOptions, tmpDir } from "../helpers.js";
import { sharedGpu } from "../../src/headless/scene/surface.js";
import { GpuRenderer } from "../../src/gpu/renderer.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";

interface Model {
  frame: number;
}
const ticks = { init: (): Model => ({ frame: 0 }), update: (model: Model, msg: Msg): Model => (msg.type === "tick" ? { frame: msg.frame } : model) };

/** 24 sparks in a grid, each drawn by `spark`, from frame `from` on. */
function sparks(spark: (v: View, at: { x: number; y: number; i: number }) => Drawing, from?: number): ReturnType<typeof toTeaModule> {
  return toTeaModule({
    canvas: { width: 480, height: 320 },
    ...ticks,
    draw: (v: View, model: Model) => [v.background("#101018"), model.frame < (from ?? 0) ? null : Array.from({ length: 24 }, (_, i) => spark(v, { x: 40 + (i % 6) * 80, y: 50 + Math.floor(i / 6) * 70, i }))],
  });
}

const glowing = sparks((v, at) => v.circle(at.x, at.y, 8, { fill: "#ffd84a", name: `spark-${at.i}`, effects: { glow: { blur: 12, color: "#ff9a2e", strength: 3 } } }));

test("24 shapes with large glows warn, naming them and the fix", async () => {
  const dir = tmpDir();
  const result = await teaRun(teaRunOptions(glowing, { outDir: dir, frames: 3, ratio: 2 }));
  assert.equal(result.warnings.length, 1, result.warnings.join("\n"));
  const w = result.warnings[0] ?? "";
  assert.match(w, /^slow frame 0: 120 effect passes, over the budget of 100 effect passes for ratio 2\. Most from circle "spark-\d+"/u);
  assert.match(w, /and 21 more\. Each shape or group with `effects` is a layer of its own/u);
  assert.match(w, /Inspected: captured frames only; run with --timing to inspect every frame\.$/u);
  assert.ok(readTranscript(dir).includes(`**[frame 0]** warn: ${w}`), "the warning is in the transcript");
});

test("the same sparks with radial-gradient glows stay quiet", async () => {
  const soft = sparks((v, at) => v.circle(at.x, at.y, 30, { name: `spark-${at.i}`, fill: v.radialGradient(at.x, at.y, 30, [[0, "#ffd84a"], [0.27, "#ffd84a"], [0.3, "rgba(255,154,46,0.6)"], [1, "rgba(255,154,46,0)"]]) }));
  const result = await teaRun(teaRunOptions(soft, { outDir: tmpDir(), frames: 3, ratio: 2 }));
  assert.deepEqual(result.warnings, []);
});

test("brushed strokes prepared afresh every frame warn from the second frame", async () => {
  const boiling = toTeaModule({
    canvas: { width: 400, height: 300 },
    ...ticks,
    // Each stroke's points move every frame, so each frame prepares every stroke again.
    draw: (v: View, model: Model) => Array.from({ length: 130 }, (_, i) => v.curve([[20, 10 + i * 2], [200, 14 + i * 2 + model.frame], [380, 10 + i * 2]], false, { brush: "pencil", stroke: "#333", weight: 2, name: `line-${i}` })),
  });
  const result = await teaRun(teaRunOptions(boiling, { outDir: tmpDir(), frames: 3, every: 1 }));
  assert.equal(result.warnings.length, 1, result.warnings.join("\n"));
  assert.match(result.warnings[0] ?? "", /^slow frame 1: 130 brushed strokes prepared afresh, over the budget of 120 .* for ratio 1\. Most from curve "line-\d+"/u);
});

test("one large picture turned every frame warns by the tile pixels it redraws", async () => {
  const turning = toTeaModule({
    canvas: { width: 900, height: 700 },
    ...ticks,
    draw: (v: View, model: Model) => {
      const big = v.picture({ key: "big", width: 800, height: 600 }, () => [v.rect(0, 0, 800, 600, { fill: "#e8dcc0" }), v.circle(400, 300, 200, { fill: "#a03020" })]);
      return v.at({ translate: [450, 350], rotate: model.frame * 0.05 }, v.place(big, -400, -300));
    },
  });
  const result = await teaRun(teaRunOptions(turning, { outDir: tmpDir(), frames: 3, every: 1, ratio: 2, tiles: true }));
  assert.equal(result.warnings.length, 1, result.warnings.join("\n"));
  assert.match(result.warnings[0] ?? "", /^slow frame 1: [\d.]+ M device pixels of picture tiles redrawn, over the budget of 1\.5 M .* Most from picture "big"/u);
});

test("a clip by a long self-crossing outline over the canvas warns by its edge tests", async () => {
  // 1,200 points winding three times round: not one simple shape, so each pixel tests every edge.
  const outline = Array.from({ length: 1200 }, (_, i): [number, number] => {
    const a = (i / 1200) * Math.PI * 6;
    const r = 300 + 40 * Math.sin(i * 0.7);
    return [450 + r * Math.cos(a), 350 + r * 0.8 * Math.sin(a)];
  });
  const wiped = toTeaModule({
    canvas: { width: 900, height: 700 },
    ...ticks,
    draw: (v: View, model: Model) => v.clip(outline, v.rect(0, 0, 900, 700, { fill: model.frame % 2 === 0 ? "#335" : "#353" })),
  });
  const result = await teaRun(teaRunOptions(wiped, { outDir: tmpDir(), frames: 2, ratio: 2 }));
  assert.equal(result.warnings.length, 1, result.warnings.join("\n"));
  assert.match(result.warnings[0] ?? "", /^slow frame 0: [\d,]+ M clip edge tests, over the budget of [\d,]+ M .* Most from unnamed clip at \(\d+, \d+\)/u);
});

test("a lit group of thirty large bevels under four lights warns by its lighting reads", async () => {
  const bevels = toTeaModule({
    canvas: { width: 900, height: 700 },
    ...ticks,
    draw: (v: View) => v.group({ lighting: { ambient: "#202020", shadows: "soft" } }, [
      v.rect(0, 0, 900, 700, { fill: "#556" }),
      Array.from({ length: 30 }, (_, i) => v.rect(20 + (i % 6) * 145, 20 + Math.floor(i / 6) * 135, 130, 120, { fill: "#a86", material: { bevel: 24 } })),
      [0, 1, 2, 3].map((k) => v.light({ kind: "point", at: [150 + k * 200, 350], height: 120, color: "#fff", energy: 1, reach: 600 })),
    ]),
  });
  const result = await teaRun(teaRunOptions(bevels, { outDir: tmpDir(), frames: 1, ratio: 2 }));
  assert.equal(result.warnings.length, 1, result.warnings.join("\n"));
  assert.match(result.warnings[0] ?? "", /^slow frame 0: \d+ M texel reads by lighting, over the budget of 300 M/u);
});

test("a blur widened past the device-space ceiling by a scale-up is drawn cut to it, once", async () => {
  const wide = toTeaModule({
    canvas: { width: 300, height: 200 },
    ...ticks,
    draw: (v: View) => v.at({ scale: 4 }, v.group({ effects: { blur: 100 }, name: "fog" }, v.rect(10, 10, 20, 20, { fill: "#888" }))),
  });
  const result = await teaRun(teaRunOptions(wide, { outDir: tmpDir(), frames: 3, every: 1, ratio: 2 }));
  assert.deepEqual(result.errors, []);
  // Still a wide blur over the canvas: it also warns as the effect reads it costs.
  const cut = result.warnings.filter((w) => w.includes("reach past what the renderer draws"));
  assert.equal(cut.length, 1, result.warnings.join("\n"));
  assert.match(cut[0] ?? "", /^frame 0: the effects of group "fog" reach past what the renderer draws \(a blur's σ up to 256 device pixels/u);
});

test("drawings named alike in different pictures stay apart in the warning", async () => {
  const rims = toTeaModule({
    canvas: { width: 600, height: 400 },
    ...ticks,
    // Pictures unturned in frame 0 and turned in frame 1 are drawn again in frame 1, through their canonical layers, so
    // their rims' effects are that frame's work.
    draw: (v: View, model: Model) => {
      const rim = (x: number, y: number): Drawing => v.circle(x, y, 6, { fill: "#fd5", name: "rim", effects: { glow: { blur: 10, color: "#f80" } } });
      const a = v.picture({ key: "A" }, () => rim(10, 10));
      const b = v.picture({ key: "B" }, () => Array.from({ length: 20 }, (_, i) => rim(20 + (i % 5) * 60, 20 + Math.floor(i / 5) * 60)));
      return [v.at({ rotate: model.frame * 0.01 }, v.place(a, 40, 40)), v.at({ rotate: model.frame * 0.01 }, v.place(b, 200, 60))];
    },
  });
  const result = await teaRun(teaRunOptions(rims, { outDir: tmpDir(), frames: 2, every: 1, ratio: 2 }));
  const passes = result.warnings.find((w) => w.includes("effect passes, over"));
  assert.ok(passes !== undefined, result.warnings.join("\n"));
  // Each rim is its own drawing (its picture and path), not one "rim" summing all 21: in frame 1 each picture is one layer.
  assert.match(passes, /Most from circle "rim" in picture "A" \(5 effect passes\), circle "rim" in picture "B" \(5 effect passes\), circle "rim" in picture "B" \(5 effect passes\) and 18 more\./u);
});

test("a widened blur clipped out of sight draws nothing and says nothing", async () => {
  const hidden = toTeaModule({
    canvas: { width: 300, height: 200 },
    ...ticks,
    draw: (v: View) => v.clip([[250, 150], [260, 150], [260, 160], [250, 160]], v.at({ scale: 4 }, v.group({ effects: { blur: 100 }, name: "fog" }, v.rect(-200, -200, 5, 5, { fill: "#888" })))),
  });
  const result = await teaRun(teaRunOptions(hidden, { outDir: tmpDir(), frames: 2, every: 1, ratio: 2 }));
  assert.deepEqual(result.warnings.filter((w) => w.includes("reach past")), []);
});

test("brush dabs are counted as the atlas lays them: erasers past a group's ink are neither laid nor counted", async () => {
  const gpu = await sharedGpu();
  if (gpu === undefined) return;
  const renderer = new GpuRenderer(gpu);
  try {
    const scene = new SceneRecorder({ width: 400, height: 300 }).record((v) => v.group({}, [
      v.rect(10, 10, 10, 10, { fill: "#000" }),
      Array.from({ length: 8 }, (_, i) => v.line(100, 40 + i * 30, 380, 40 + i * 30, { stroke: "#000", weight: 24, brush: "ink", erase: true })),
    ])).scene;
    await renderer.render(scene, 1);
    assert.equal(renderer.stats.markPages, 0, "no mark is laid");
    assert.equal(renderer.stats.work.totals.brushArea, 0, "no dab is counted");
  } finally {
    renderer.destroy();
  }
});

test("one large picture placed fifty times over itself warns by the pixels composited", async () => {
  const stacked = toTeaModule({
    canvas: { width: 800, height: 600 },
    ...ticks,
    draw: (v: View) => {
      const card = v.picture({ key: "card", width: 760, height: 560 }, () => v.rect(0, 0, 760, 560, { fill: "rgba(200,180,120,0.05)" }));
      return Array.from({ length: 50 }, (_, i) => v.place(card, 10 + (i % 5), 10 + (i % 7)));
    },
  });
  const result = await teaRun(teaRunOptions(stacked, { outDir: tmpDir(), frames: 2, every: 1, ratio: 2, tiles: true }));
  const over = result.warnings.find((w) => w.includes("pixels composited"));
  assert.ok(over !== undefined, result.warnings.join("\n"));
  // Judged on the frame the picture is first drawn too: laying it down fifty times is not part of drawing it.
  assert.match(over, /^slow frame 0: .* Most from picture "card" placed \(\d+ M pixels composited from layers\)/u);
});

test("twelve large washed pictures share one frame's budget for fixed layers; the rest draw what can be seen", async () => {
  const gpu = await sharedGpu();
  if (gpu === undefined) return;
  const renderer = new GpuRenderer(gpu);
  try {
    const scene = new SceneRecorder({ width: 1280, height: 800 }).record((v) => Array.from({ length: 12 }, (_, i) => {
      const pic = v.picture({ key: `wash-${i}` }, () => v.group({ effects: { wash: { bleed: 1 } } }, v.rect(0, 0, 1500, 1000, { fill: "#48c" })));
      return v.place(pic, -i * 10, -i * 10);
    })).scene;
    await renderer.render(scene, 1);
    // A 1280×800 canvas gets 16 backing stores (62.5 MB); each fixed layer is about 6 MB kept and 31 MB of working
    // storage: only the first few fit; the rest fall back.
    const { fixed: drawn } = renderer.stats.turns;
    assert.ok(drawn > 0 && drawn < 12, `${drawn} fixed layers drawn`);
    assert.ok(drawn * 1532 * 1032 * 4 <= 1280 * 800 * 4 * 16, `${drawn} fixed layers fit the frame's budget`);
  } finally {
    renderer.destroy();
  }
});

test("new picture rasters past the frame's grid budget are named once; a headless run draws them all", async () => {
  // 150 distinct canvas-sized pictures on a 400×300 canvas: past 64 MB of new rasters (the floor) a browser frame would wait for them.
  const many = toTeaModule({
    canvas: { width: 400, height: 300 },
    ...ticks,
    draw: (v: View) => Array.from({ length: 150 }, (_, i) => v.place(v.picture({ key: `sheet-${i}`, width: 400, height: 300 }, () => v.rect(0, 0, 400, 300, { fill: `rgba(${i * 3},90,140,0.02)` })), 0, 0)),
  });
  const result = await teaRun(teaRunOptions(many, { outDir: tmpDir(), frames: 1, tiles: true }));
  const named = result.warnings.filter((w) => w.includes("would wait for a later frame"));
  assert.ok(named.length > 0, result.warnings.join("\n"));
  assert.match(named[0] ?? "", /^frame 0: picture "sheet-\d+" would wait for a later frame in a browser: its new raster \(\d+×\d+ device px\) would take this frame's new picture rasters past 64 MB/u);
});

test("a washed picture wholly off the canvas draws nothing", async () => {
  const gpu = await sharedGpu();
  if (gpu === undefined) return;
  const renderer = new GpuRenderer(gpu);
  try {
    const scene = new SceneRecorder({ width: 400, height: 300 }).record((v) => v.place(v.picture({ key: "far" }, () => v.group({ effects: { wash: {} } }, v.rect(0, 0, 3000, 1800, { fill: "#48c" }))), 5000, 0)).scene;
    await renderer.render(scene, 1);
    assert.equal(renderer.stats.tilesDrawn, 0);
    assert.equal(renderer.held.tiles, 0);
  } finally {
    renderer.destroy();
  }
});

test("with --timing a warning between captures is written without capturing that frame", async () => {
  const dir = tmpDir();
  const late = sparks((v, at) => v.circle(at.x, at.y, 8, { fill: "#ffd84a", effects: { glow: { blur: 12, color: "#ff9a2e" } } }), 3);
  const result = await teaRun(teaRunOptions(late, { outDir: dir, frames: 6, every: 0, timing: true }));
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0] ?? "", /^slow frame 3: .*Inspected: every frame \(--timing\)\.$/u);
  const transcript = readTranscript(dir);
  assert.ok(transcript.includes("**[frame 3]** warn: slow frame 3"), "the warning is under frame 3");
  assert.equal(result.imageCount, 2, "only frames 0 and 5 are captured");
  assert.match(transcript, /gpu summary over 6 rendered frames/u);
  assert.match(transcript, /most work over the run, by drawing: effect texel reads: unnamed circle at \(\d+, \d+\)/u);
});
