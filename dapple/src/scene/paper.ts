// The paper's texture, as numbers: the same function the GPU computes per
// pixel (gpu/shader-paper.ts), for renderers that need it as an image (the
// SVG's paper effect, svg/effects.ts). It repeats every `PAPER_PERIOD` paper
// pixels, so one tile of it covers any drawing; a paper pixel is a logical
// pixel of the call's coordinates times the pixel ratio.
import { mix } from "../core/brush/random.js";
import type { PaperSettings } from "./nodes.js";

/** Paper pixels after which the texture repeats. */
export const PAPER_PERIOD = 256;

/** A paper in paper pixels, as the shaders read it. */
export interface PaperParams {
  readonly scale: number;
  readonly lo: number;
  readonly hi: number;
  readonly seed: number;
}

export function paperParams(...[paper, ratio]: [PaperSettings, number]): PaperParams {
  const c = paper.contrast;
  return { scale: paper.scale * ratio, lo: 0.5 - 0.35 * c, hi: 0.5 + 0.15 * (1 - c), seed: paper.seed >>> 0 };
}

function rnd(...[seed, ch, idx]: [number, number, number]): number {
  return mix((seed ^ mix((Math.imul(ch, 0x9e3779b1) + mix(idx)) >>> 0)) >>> 0) / 4294967296;
}

function lattice(...[seed, ch, x, y]: [number, number, number, number]): number {
  return rnd(seed, ch, (Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 0);
}

const wrap = (v: number, n: number): number => ((v % n) + n) % n;

/** Value noise on a lattice of `n` cells a period, at `x, y` in cells (0..n). */
function noiseP(...[seed, ch, x, y, n]: [number, number, number, number, number]): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const x0 = wrap(ix, n);
  const x1 = wrap(ix + 1, n);
  const y0 = wrap(iy, n);
  const y1 = wrap(iy + 1, n);
  const a = lattice(seed, ch, x0, y0);
  const b = lattice(seed, ch, x1, y0);
  const d = lattice(seed, ch, x0, y1);
  const e = lattice(seed, ch, x1, y1);
  return a + (b - a) * sx + (d - a) * sy + (a - b - d + e) * sx * sy;
}

/** Lattice cells a period for the paper's two octaves: whole, so the texture repeats. */
export function paperCells(scale: number): readonly [number, number] {
  return [Math.max(1, Math.round(PAPER_PERIOD / scale)), Math.max(1, Math.round(PAPER_PERIOD / (scale * 0.45)))];
}

/** The paper's height at paper pixel (qx, qy), about 0..1 (mean 0.5); high is a valley. */
export function paperTooth(...[p, qx, qy]: [PaperParams, number, number]): number {
  const [n1, n2] = paperCells(p.scale);
  const wx = wrap(qx, PAPER_PERIOD);
  const wy = wrap(qy, PAPER_PERIOD);
  return 0.55 * noiseP(p.seed, 1, (wx * n1) / PAPER_PERIOD, (wy * n1) / PAPER_PERIOD, n1) + 0.3 * noiseP(p.seed, 2, (wx * n2) / PAPER_PERIOD, (wy * n2) / PAPER_PERIOD, n2) + 0.15 * rnd(p.seed, 3, (wy * PAPER_PERIOD + wx) >>> 0);
}

/** The valley alpha at paper pixel (qx, qy), 0..1 in 255ths: what a grainy brush loses and the paper effect darkens by. */
export function paperAt(...[p, qx, qy]: [PaperParams, number, number]): number {
  const f = Math.min(1, Math.max(0, (paperTooth(p, qx, qy) - p.lo) / (p.hi - p.lo)));
  return Math.round(255 * f * f * (3 - 2 * f)) / 255;
}

/** The paper effect's multiplier over one period, gray RGBA: a color is multiplied by it (`1 − 0.18 · amount · valley`). */
export function paperTile(...[p, amount]: [PaperParams, number]): Uint8Array {
  const data = new Uint8Array(PAPER_PERIOD * PAPER_PERIOD * 4);
  for (let y = 0; y < PAPER_PERIOD; y++) {
    for (let x = 0; x < PAPER_PERIOD; x++) {
      const g = Math.round(255 * (1 - amount * 0.18 * paperAt(p, x, y)));
      const i = (y * PAPER_PERIOD + x) * 4;
      data[i] = g;
      data[i + 1] = g;
      data[i + 2] = g;
      data[i + 3] = 255;
    }
  }
  return data;
}
