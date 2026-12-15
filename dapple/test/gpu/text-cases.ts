// Text on the GPU, run by renderer.gpu.test.ts: labels against the Skia painter's
// render of the same calls (frozen in test/fixtures/scene-parity/). Glyph rasterization may differ by eye; where each label's ink
// sits and how big it is must match (within a pixel), and `d.text` must return
// today's bounds.
import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import type { Drawing, TextBounds, TextBox, TextOptions } from "../../src/core/paint.js";
import type { TextMeasurer } from "../../src/core/text/measure.js";
import type { GpuHandle } from "../../src/device/open.js";
import { readFileSync } from "node:fs";
import { frozen } from "./brush-cases.js";
import { parity } from "./compare.js";
import { renderOnce } from "./render.js";

export const LABELS: readonly (readonly [string, TextBox, TextOptions])[] = [
  ["Hello world", { x: 20, y: 20 }, { fontSize: 12 }],
  ["Centred label", { x: 320, y: 50 }, { fontSize: 18, align: "center" }],
  ["Right, middle", { x: 620, y: 100 }, { fontSize: 14, align: "right", valign: "middle" }],
  ["Baseline Ag", { x: 20, y: 150 }, { fontSize: 24, valign: "baseline" }],
  ["Bottom edge", { x: 220, y: 150 }, { fontSize: 16, valign: "bottom" }],
  ["Wrapped text in a box that wraps over several lines", { x: 20, y: 180, w: 200, h: 90 }, { fontSize: 14 }],
  ["Bold teal", { x: 330, y: 190 }, { fontSize: 20, fontWeight: "bold", fill: "#2a9d8f" }],
  ["Halo", { x: 330, y: 250 }, { fontSize: 28, fill: "#ffffff", halo: "#1d3557" }],
  ["Italic serif", { x: 20, y: 300 }, { fontSize: 18, fontFamily: "serif", fontStyle: "italic" }],
  ["0123456789 small", { x: 330, y: 320 }, { fontSize: 10 }],
  ["Centred in a box", { x: 400, y: 360, w: 200, h: 60 }, { fontSize: 16, align: "center", valign: "middle" }],
];

export const BG = "#fdfcf8";

/** The box of pixels inside `rect` that differ from the ground by more than 40 luminance levels. */
function inkBox(d: Uint8Array, at: { width: number; rect: readonly [number, number, number, number] }): readonly [number, number, number, number] | undefined {
  const [rx, ry, rw, rh] = at.rect;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let y = Math.max(0, ry); y < ry + rh; y++) {
    for (let x = Math.max(0, rx); x < Math.min(at.width, rx + rw); x++) {
      const i = (y * at.width + x) * 4;
      const l = 0.2126 * (d[i] ?? 0) + 0.7152 * (d[i + 1] ?? 0) + 0.0722 * (d[i + 2] ?? 0);
      if (Math.abs(l - 252) <= 40) continue;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  }
  return Number.isFinite(x0) ? [x0, y0, x1, y1] : undefined;
}

export async function textParity(handle: GpuHandle, a: { t: TestContext; text: TextMeasurer }): Promise<void> {
  const size = { width: 640, height: 440 };
  // The painter's bounds for LABELS and its render of them, frozen before it was deleted.
  const refBounds: readonly TextBounds[] = JSON.parse(readFileSync(new URL("../fixtures/scene-parity/text-bounds.json", import.meta.url), "utf8"));
  const sceneBounds: unknown[] = [];
  const gpu = await renderOnce(handle, { size, text: a.text, draw: (d) => {
    const out: Drawing[] = [];
    out.push(d.background(BG));
    for (const [s, box, o] of LABELS) {
      sceneBounds.push(d.textBounds(s, box, o));
      out.push(d.text(s, box, o));
    }
    return out;
  } });
  assert.deepEqual(sceneBounds, refBounds, "d.textBounds gives today's bounds");
  const refPx = await frozen("text", size);
  const worst = { shift: 0, size: 0 };
  for (const [i, b] of refBounds.entries()) {
    const rect = [Math.floor(b.x) - 6, Math.floor(b.y) - 6, Math.ceil(b.w) + 12, Math.ceil(b.h) + 12] as const;
    const r = inkBox(refPx, { width: size.width, rect });
    const g = inkBox(gpu.data, { width: size.width, rect });
    assert.ok(r !== undefined && g !== undefined, `label ${i} has ink in both`);
    const shift = Math.max(Math.abs(r[0] - g[0]), Math.abs(r[1] - g[1]));
    const grow = Math.max(Math.abs(r[2] - r[0] - (g[2] - g[0])), Math.abs(r[3] - r[1] - (g[3] - g[1])));
    worst.shift = Math.max(worst.shift, shift);
    worst.size = Math.max(worst.size, grow);
    const p = parity({ ref: refPx, gpu: gpu.data }, { ...size, rect });
    a.t.diagnostic(`${JSON.stringify(LABELS[i]?.[0]).padEnd(56)} ink box ref ${r.join(",")} gpu ${g.join(",")}; flat ${p.flat}% edge ${p.edgeMean} max ${p.maxFlat}`);
  }
  const whole = parity({ ref: refPx, gpu: gpu.data }, { ...size, rect: [0, 0, size.width, size.height] });
  a.t.diagnostic(`whole sheet: flat ${whole.flat}% edge ${whole.edgeMean}; worst ink-box shift ${worst.shift} px, worst size difference ${worst.size} px`);
  assert.ok(worst.shift <= 1 && worst.size <= 1, `labels sit where today's do, at today's size (shift ${worst.shift}, size ${worst.size})`);
}

export async function rotatedText(handle: GpuHandle, text: TextMeasurer): Promise<void> {
  const size = { width: 120, height: 80 };
  const px = await renderOnce(handle, { size, text, ratio: 2, draw: (d) => {
    return [
      d.background(BG),
      d.group({ translate: [20, 20], rotate: 0.5 * (180 / Math.PI) }, d.text("turned", { x: 0, y: 0 }, { fontSize: 16 })),
    ];
  } });
  const box = inkBox(px.data, { width: px.width, rect: [0, 0, px.width, px.height] });
  assert.ok(box !== undefined && box[3] - box[1] > 40, "rotated text draws, its ink running downhill");
}

/** A sub run (plan:dapple-layout-text-hits.subplan, C2) draws smaller and lower than the same glyph in plain text; its base run lands where plain text does. */
export async function subRun(handle: GpuHandle, text: TextMeasurer): Promise<void> {
  const size = { width: 120, height: 200 };
  const o = { fontSize: 40, valign: "baseline" } as const;
  const px = await renderOnce(handle, { size, text, draw: (d) => [d.background(BG), d.text(["H", { text: "2", sub: true }], { x: 20, y: 60 }, o), d.text("H2", { x: 20, y: 150 }, o)] });
  const split = Math.round(20 + text.width("H", o));
  const ink = (rect: readonly [number, number, number, number]): readonly [number, number, number, number] => {
    const box = inkBox(px.data, { width: size.width, rect });
    assert.ok(box !== undefined, `ink in ${rect.join(",")}`);
    return box;
  };
  const [runH, plainH] = [ink([0, 0, split - 1, 100]), ink([0, 100, split - 1, 100])];
  assert.deepEqual(runH.map((v, i) => (i % 2 === 1 ? v + 90 : v)), plainH, "the base run sits where plain text does");
  const [sub, two] = [ink([split, 0, size.width - split, 100]), ink([split, 100, size.width - split, 100])];
  assert.ok(sub[3] - sub[1] < 0.8 * (two[3] - two[1]), `smaller: ${sub.join(",")} against ${two.join(",")}`);
  assert.ok(sub[3] - 60 > two[3] - 150 + 5, `lower: ${sub.join(",")} against ${two.join(",")}`);
}

/**
 * Small text turned a little keeps the strength of level text: its glyphs are rasterized turned and copied, not
 * resampled (a resampled 1 px stem spreads over two pixels at half strength, and small turned labels went gray).
 */
export async function turnedTextStrength(handle: GpuHandle, text: TextMeasurer): Promise<void> {
  const size = { width: 160, height: 120 };
  const label = "Illinois Ave 1234";
  const px = await renderOnce(handle, { size, text, draw: (d) => [
    d.background(BG),
    d.text(label, { x: 10, y: 10 }, { fontSize: 9 }),
    d.group({ translate: [10, 50], rotate: 0.005 * (180 / Math.PI) }, d.text(label, { x: 0, y: 0 }, { fontSize: 9 })),
    d.group({ translate: [10, 72], rotate: 0.3 * (180 / Math.PI) }, d.text(label, { x: 0, y: 0 }, { fontSize: 9 })),
  ] });
  // Pixels at least half inked (luminance under 128 on a near-white ground), in each label's band.
  const inked = (y0: number, y1: number): number => {
    let n = 0;
    for (let y = y0; y < y1; y++) for (let x = 0; x < size.width; x++) {
      const i = (y * size.width + x) * 4;
      if (0.3 * (px.data[i] ?? 0) + 0.59 * (px.data[i + 1] ?? 0) + 0.11 * (px.data[i + 2] ?? 0) < 128) n++;
    }
    return n;
  };
  const level = inked(5, 30);
  assert.ok(level > 40, `level text inks: ${level}`);
  for (const [name, y0, y1] of [["0.3°", 45, 66], ["17°", 68, 120]] as const) {
    const turned = inked(y0, y1);
    // Measured: 62-73% turned (a canvas draws turned text a little lighter), 15% when the cells were resampled.
    assert.ok(turned > 0.5 * level, `text turned ${name} keeps its strength: ${turned} half-inked pixels against ${level} level`);
  }
}
