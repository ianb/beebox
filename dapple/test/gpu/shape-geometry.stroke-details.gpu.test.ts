// Stroke details against a live Canvas2D (@napi-rs/canvas, Skia): strokeDashoffset on open and closed paths, strokeMiterlimit on a
// sharp spike, and roundRect with a radius per corner. Each cell is drawn both ways and compared with the parity
// measure the plain-shape sheet uses (compare.ts).
import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { TestContext } from "node:test";
import { createCanvas } from "@napi-rs/canvas";
import type { SKRSContext2D } from "@napi-rs/canvas";
import type { Drawing, Style, DrawTools } from "../../src/core/tea.js";
import type { GpuHandle } from "../../src/device/open.js";
import { GpuRenderer } from "../../src/gpu/renderer.js";
import { sharedGpu } from "../../src/headless/scene/surface.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";
import { parity, premultiplied } from "./compare.js";
import { alphaAt } from "./render.js";

let gpu: GpuHandle | undefined;
before(async () => {
  gpu = await sharedGpu();
});

function needGpu(t: TestContext): GpuHandle | undefined {
  if (gpu === undefined) t.skip("Dawn found no GPU adapter on this machine; parity not checked");
  return gpu;
}

const CELL = 80;
const COLUMNS = 6;
type Pt = readonly [number, number];

/** One cell: a stroked polyline (open or closed) or a filled rounded box, in the cell's own coordinates. */
type Cell =
  | { readonly name: string; readonly kind: "stroke"; readonly points: readonly Pt[]; readonly closed: boolean; readonly strokeDasharray?: readonly number[]; readonly strokeDashoffset?: number; readonly strokeMiterlimit?: number; readonly strokeWidth?: number }
  | { readonly name: string; readonly kind: "round"; readonly radii: readonly number[]; readonly box?: readonly [number, number, number, number]; readonly strokeDasharray?: readonly number[] };

const open: readonly Pt[] = [[5, 40], [75, 40]];
const square: readonly Pt[] = [[15, 15], [65, 15], [65, 65], [15, 65]];
// A 15° spike: its miter is 1 / sin(7.5°) ≈ 7.7 widths, so limit 10 keeps it and limit 2 cuts it to a bevel.
const half = Math.tan((7.5 * Math.PI) / 180) * 45;
const spike: readonly Pt[] = [[5, 40 - half], [50, 40], [5, 40 + half]];

const CELLS: readonly Cell[] = [
  ...[0, 5, -5, 25].map((strokeDashoffset): Cell => ({ name: `open-offset-${strokeDashoffset}`, kind: "stroke", points: open, closed: false, strokeDasharray: [10, 6], strokeDashoffset })),
  ...[0, 5, -5, 25].map((strokeDashoffset): Cell => ({ name: `closed-offset-${strokeDashoffset}`, kind: "stroke", points: square, closed: true, strokeDasharray: [12, 8], strokeDashoffset })),
  // Starts in a gap (14 into [12, 8]) and ends on a dash: no join across the seam.
  { name: "closed-gap-start", kind: "stroke", points: square, closed: true, strokeDasharray: [12, 8], strokeDashoffset: 14 },
  ...[10, 2].map((strokeMiterlimit): Cell => ({ name: `spike-limit-${strokeMiterlimit}`, kind: "stroke", points: spike, closed: false, strokeMiterlimit })),
  ...[[0, 12, 0, 12], [8], [8, 2], [8, 2, 4]].map((radii): Cell => ({ name: `radii-${radii.join("-")}`, kind: "round", radii })),
  // Perimeter 68, [12, 8] from 4 into a dash: the last dash ends exactly at the seam and joins the first.
  { name: "closed-seam-exact", kind: "stroke", points: [[20, 20], [36, 20], [36, 38], [20, 38]], closed: true, strokeDasharray: [12, 8], strokeDashoffset: 4, strokeWidth: 8 },
  // A negative width: the path starts at x = 70 and runs left, so the dashes start there.
  { name: "radii-negative-w", kind: "round", radii: [0], box: [70, 15, -60, 50], strokeDasharray: [7, 13] },
];

const origin = (i: number): Pt => [(i % COLUMNS) * CELL, Math.floor(i / COLUMNS) * CELL];
const size = { width: COLUMNS * CELL, height: Math.ceil(CELLS.length / COLUMNS) * CELL };

function viewCell(d: DrawTools, c: Cell): Drawing {
  if (c.kind === "round") {
    const [x, y, w, h] = c.box ?? [10, 15, 60, 50];
    return d.roundRect(x, y, w, h, c.radii, c.strokeDasharray === undefined ? { fill: "#000" } : { stroke: "#000", strokeWidth: 2, strokeDasharray: c.strokeDasharray });
  }
  const style: Style = { stroke: "#000", strokeWidth: c.strokeWidth ?? 4, strokeLinecap: "butt", strokeLinejoin: "miter", ...(c.strokeDasharray === undefined ? {} : { strokeDasharray: c.strokeDasharray, strokeDashoffset: c.strokeDashoffset ?? 0 }), ...(c.strokeMiterlimit === undefined ? {} : { strokeMiterlimit: c.strokeMiterlimit }) };
  return c.closed ? d.polygon(c.points, style) : d.path(c.points.map(([x, y], i) => [i === 0 ? "M" : "L", x, y] as const), style);
}

function canvasCell(ctx: SKRSContext2D, c: Cell): void {
  ctx.beginPath();
  if (c.kind === "round") {
    const [x, y, w, h] = c.box ?? [10, 15, 60, 50];
    ctx.roundRect(x, y, w, h, [...c.radii]);
    if (c.strokeDasharray === undefined) ctx.fill();
    else {
      ctx.lineWidth = 2;
      ctx.setLineDash([...c.strokeDasharray]);
      ctx.stroke();
    }
    return;
  }
  ctx.lineWidth = c.strokeWidth ?? 4;
  ctx.lineCap = "butt";
  ctx.lineJoin = "miter";
  ctx.miterLimit = c.strokeMiterlimit ?? 4;
  ctx.setLineDash(c.strokeDasharray === undefined ? [] : [...c.strokeDasharray]);
  ctx.lineDashOffset = c.strokeDashoffset ?? 0;
  for (const [i, [x, y]] of c.points.entries()) {
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  if (c.closed) ctx.closePath();
  ctx.stroke();
}

function reference(): Uint8Array {
  const canvas = createCanvas(size.width, size.height);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#000";
  ctx.strokeStyle = "#000";
  for (const [i, c] of CELLS.entries()) {
    ctx.save();
    ctx.translate(...origin(i));
    canvasCell(ctx, c);
    ctx.restore();
  }
  return premultiplied(ctx.getImageData(0, 0, size.width, size.height).data);
}

const sheet = (d: DrawTools): Drawing => CELLS.map((c, i) => d.group({ translate: origin(i) }, viewCell(d, c)));

test("strokeDashoffset, strokeMiterlimit and roundRect radii match Canvas2D cell by cell", async (t) => {
  const handle = needGpu(t);
  if (handle === undefined) return;
  const renderer = new GpuRenderer(handle);
  try {
    const gpuPx = (await renderer.render(new SceneRecorder(size).record(sheet).scene, 1)).data;
    const refPx = reference();
    const rows = CELLS.map((c, i) => ({ name: c.name, ...parity({ ref: refPx, gpu: gpuPx }, { ...size, rect: [...origin(i), CELL, CELL] }) }));
    for (const r of rows) t.diagnostic(`${r.pass ? "pass" : "FAIL"} ${r.name.padEnd(18)} flat ${r.flat}% edge ${r.edgeMean} max ${r.maxFlat}`);
    assert.deepEqual(rows.filter((r) => !r.pass).map((r) => r.name), []);
  } finally {
    renderer.destroy();
  }
});

test("a change of strokeMiterlimit or strokeDashoffset alone draws again: the stroke cache keys on both", async (t) => {
  const handle = needGpu(t);
  if (handle === undefined) return;
  const one = { width: CELL, height: CELL };
  const draw = (style: Style) => (d: DrawTools): Drawing => d.path([["M", 5, 40 - half], ["L", 50, 40], ["L", 5, 40 + half]], { stroke: "#000", strokeWidth: 4, ...style });
  const fresh = async (style: Style): Promise<Uint8Array> => {
    const r = new GpuRenderer(handle);
    try {
      return (await r.render(new SceneRecorder(one).record(draw(style)).scene, 1)).data;
    } finally {
      r.destroy();
    }
  };
  const kept = new GpuRenderer(handle);
  try {
    for (const [a, b] of [[{ strokeMiterlimit: 10 }, { strokeMiterlimit: 2 }], [{ strokeDasharray: [6, 4], strokeDashoffset: 0 }, { strokeDasharray: [6, 4], strokeDashoffset: 3 }]] as const) {
      await kept.render(new SceneRecorder(one).record(draw(a)).scene, 1);
      const second = (await kept.render(new SceneRecorder(one).record(draw(b)).scene, 1)).data;
      assert.ok(Buffer.from(second).equals(Buffer.from(await fresh(b))), `${JSON.stringify(b)} after ${JSON.stringify(a)}`);
      assert.ok(!Buffer.from(second).equals(Buffer.from(await fresh(a))), `${JSON.stringify(b)} differs from ${JSON.stringify(a)}`);
    }
  } finally {
    kept.destroy();
  }
});

test("radii that overlap on a side scale down: [30, 30, 30, 30] on a 40-wide box is a circle", async (t) => {
  const handle = needGpu(t);
  if (handle === undefined) return;
  const r = new GpuRenderer(handle);
  try {
    const px = await r.render(new SceneRecorder({ width: 60, height: 60 }).record((d) => d.roundRect(10, 10, 40, 40, [30, 30, 30, 30], { fill: "#000" })).scene, 1);
    // The quadratic corners of radius 20 cross the diagonal 5 px in from the box corner.
    assert.equal(alphaAt(px, [12, 12]), 0, "the corner is cut");
    assert.equal(alphaAt(px, [30, 11]), 255, "the top edge's middle is filled");
    assert.equal(alphaAt(px, [30, 30]), 255);
  } finally {
    r.destroy();
  }
});
