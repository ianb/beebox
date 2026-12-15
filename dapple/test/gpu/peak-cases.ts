// Testing mode's faint-mark readback (gpu/peaks.ts): the peak-writing draw
// leaves color output byte-identical, and the peaks it reads are the marks'
// resolved alpha, before the opacity of the groups around them.
import assert from "node:assert/strict";
import type { GpuHandle } from "../../src/device/open.js";
import { GpuRenderer } from "../../src/gpu/renderer.js";
import type { MarkPeak, Pixels } from "../../src/gpu/renderer.js";
import type { Drawing, DrawTools } from "../../src/core/tea.js";
import type { Scene } from "../../src/scene/nodes.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";

// Marks of every source the composite draw reads (ink coverage pieces, painted
// and tinted dabs, bristle runs), under blends that take the fixed and the
// backdrop pipelines, clipped, in groups and in a placed symbol.
function marks(d: DrawTools): Drawing {
  const out: Drawing[] = [];
  out.push(d.background("#f4efe6"));
  out.push(d.line(10, 10, 150, 20, { stroke: "rgba(20,40,90,0.6)", strokeWidth: 6, brush: "ink" }));
  out.push(d.line(10, 30, 150, 40, { stroke: "#b03a2e", strokeWidth: 8, brush: "pencil" }));
  out.push(d.line(10, 50, 150, 60, { stroke: "#2a9d8f", strokeWidth: 10, brush: "chalk", blend: "multiply" }));
  out.push(d.line(10, 70, 150, 80, { stroke: "#264653", strokeWidth: 12, brush: "bristle" }));
  out.push(d.line(10, 90, 150, 100, { stroke: "#e9c46a", strokeWidth: 14, brush: "airbrush", blend: "screen" }));
  out.push(d.group({ opacity: 0.5 }, d.clip([[50, 30], [110, 30], [110, 90], [50, 90]], d.line(40, 40, 120, 90, { stroke: "#000", strokeWidth: 9, brush: "marker" }))));
  const tile = d.symbol({ key: "tile", width: 40, height: 40 }, () => d.line(4, 4, 36, 36, { stroke: "#7a4", strokeWidth: 5, brush: "pencil" }));
  out.push(d.use(tile, 110, 70));
  return out;
}

/** Render `scene`; each measured mark's peak by its line's first y, in increasing y. */
async function renderWith(handle: GpuHandle, a: { scene: Scene; peaks: boolean }): Promise<{ px: Pixels; peaks: readonly number[] }> {
  const renderer = new GpuRenderer(handle, { peaks: a.peaks });
  const yOf = (p: MarkPeak): number => (p.node.geom.kind === "poly" ? (p.node.geom.points[0]?.[1] ?? 0) : 0);
  try {
    const px = await renderer.render(a.scene, 2);
    return { px, peaks: renderer.peaks.toSorted((p, q) => yOf(p) - yOf(q)).map((p) => p.alpha) };
  } finally {
    renderer.destroy();
  }
}

export async function peakVariantSameBytes(handle: GpuHandle): Promise<void> {
  const scene = new SceneRecorder({ width: 160, height: 110 }).record(marks).scene;
  const plain = await renderWith(handle, { scene, peaks: false });
  const measured = await renderWith(handle, { scene, peaks: true });
  assert.deepEqual(plain.peaks, [], "a renderer made without peaks measures none");
  assert.equal(measured.peaks.length, 7, "every brushed mark drawn in color has a peak");
  assert.ok(Buffer.from(measured.px.data).equals(Buffer.from(plain.px.data)), "the peak-writing draw leaves the color output byte-identical");
}

export async function peaksMeasured(handle: GpuHandle): Promise<void> {
  const scene = new SceneRecorder({ width: 80, height: 60 }).record((d) => {
    return [
      d.line(5, 10, 70, 10, { stroke: "#000", strokeWidth: 6, brush: "marker" }),
      d.line(5, 25, 70, 25, { stroke: "rgba(0,0,0,0.5)", strokeWidth: 6, brush: "ink" }),
      d.group({ opacity: 0.25 }, d.group({ opacity: 0.5 }, d.line(5, 40, 70, 40, { stroke: "#000", strokeWidth: 6, brush: "ink" }))),
      d.line(5, 50, 70, 50, { stroke: "#000", strokeWidth: 6, brush: "ink", erase: true }),
    ];
  }).scene;
  const { peaks } = await renderWith(handle, { scene, peaks: true });
  const [marker, half, nested, ...rest] = peaks;
  assert.deepEqual(rest, [], "an erasing mark is not measured");
  assert.ok(marker !== undefined && marker >= 0.61 && marker <= 0.68, `a single pass peaks between the body and rim dye levels (${String(marker)})`);
  assert.ok(half !== undefined && Math.abs(half - 0.5) < 0.02, `paint alpha 0.5 peaks at 0.5 (${String(half)})`);
  assert.ok(nested !== undefined && nested > 0.9, `group opacities are left out: a fade does not make a mark faint (${String(nested)})`);
}

// A symbol kept from an earlier frame and placed fainter (a fade) keeps its marks' strengths, and is still reused.
export async function keptSymbolFaint(handle: GpuHandle): Promise<void> {
  const recorder = new SceneRecorder({ width: 80, height: 60 });
  const frame = (opacity: number): Scene =>
    recorder.record((d) => {
      const sign = d.symbol({ key: "sign", width: 60, height: 20 }, () => d.line(4, 10, 56, 10, { stroke: "#000", strokeWidth: 4, brush: "ink" }));
      return d.use(sign, 10, 20, { opacity });
    }).scene;
  const renderer = new GpuRenderer(handle, { peaks: true });
  try {
    await renderer.render(frame(1), 1);
    const [first] = renderer.peaks;
    assert.ok(first !== undefined && first.alpha > 0.9, `drawn at full opacity, the ink peaks near 1 (${String(first?.alpha)})`);
    await renderer.render(frame(0.01), 1);
    assert.ok(renderer.stats.tileHits > 0, "the symbol's tile is reused");
    assert.equal(renderer.stats.tilesDrawn, 0);
    const [again] = renderer.peaks;
    assert.ok(again !== undefined && again.node === first.node && again.alpha === first.alpha, `reused at 1%, the kept peak as measured (${String(again?.alpha)})`);
  } finally {
    renderer.destroy();
  }
}

// `--timing` renders frames between captures without reading them back: a tile first drawn on such a frame still keeps
// its marks' strengths for the capture that reuses it, and a direct mark on it is not instrumented.
export async function measuredTileFaint(handle: GpuHandle): Promise<void> {
  const recorder = new SceneRecorder({ width: 80, height: 60 });
  const frame = (opacity: number): Scene =>
    recorder.record((d) => [
      d.line(4, 50, 70, 50, { stroke: "#000", strokeWidth: 4, brush: "ink" }),
      d.use(d.symbol({ key: "sign", width: 60, height: 20 }, () => d.line(4, 10, 56, 10, { stroke: "#000", strokeWidth: 4, brush: "ink", name: "sign-ink" })), 10, 20, { opacity }),
    ]).scene;
  const renderer = new GpuRenderer(handle, { peaks: true });
  const drawn = (): number => renderer.stats.tilesDrawn;
  try {
    await renderer.measure(frame(1), 1);
    assert.ok(drawn() === 1, "the measured frame draws the tile");
    assert.ok(renderer.peaks.length === 0, "a measured frame leaves the canvas's own marks unmeasured");
    await renderer.render(frame(0.01), 1);
    assert.ok(renderer.stats.tileHits > 0 && drawn() === 0, "the capture reuses the tile");
    const kept = renderer.peaks.find((p) => p.node.name === "sign-ink");
    assert.ok(kept !== undefined && kept.alpha > 0.9, `the tile's ink keeps the peak measured when it was drawn (${String(kept?.alpha)})`);
  } finally {
    renderer.destroy();
  }
}
