// `cli partmap <image> <map> --labels <file>`: read an image model's color-coded part map of a picture into
// pieces (a cutout PNG per part, from the picture's own pixels), outlines, colors and, when the labels file
// names each part's parent, a rig with the pivot of every joint. Writes piece-<id>.png and partmap-data.ts.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { Canvas, loadImage } from "@napi-rs/canvas";
import { fitCurve } from "../../core/fit-curve.js";
import type { PathCommand, Vec2 } from "../../core/paint.js";
import { PartmapError } from "../errors.js";
import { signedArea, traceCracks, traceLoops } from "./contours.js";
import { dataModule } from "./data-module.js";
import type { PartRecord, RigRecord } from "./data-module.js";
import { checkPalette, parseLabels, rigOrder } from "./labels.js";
import type { Label } from "./labels.js";
import { absorbSpecks, classify, components, rgbAt, settleSeams } from "./pixels.js";
import type { Grid } from "./pixels.js";
import { imageSilhouette, overlap } from "./silhouette.js";

export interface PartmapOptions {
  readonly image: string;
  readonly map: string;
  readonly labels: string;
  /** Output directory; by default `<map name>-parts` next to the map. */
  readonly out?: string | undefined;
  /** How far (8-bit RGB distance) a map pixel may be from a label color (default 60). */
  readonly tolerance?: number | undefined;
  /** Components of a part this size or smaller go to the part they touch most (default 40). */
  readonly minArea?: number | undefined;
}

export interface PartReport {
  readonly id: string;
  readonly pixels: number;
  readonly components: number;
  readonly holes: number;
  readonly pivot: readonly [number, number] | undefined;
}

export interface PartmapResult {
  readonly out: string;
  readonly parts: readonly PartReport[];
  readonly unknown: number;
  /** The rig's root part; undefined when no rig was written. */
  readonly rigRoot: string | undefined;
  /** Intersection over union of the map's silhouette and the image's. */
  readonly overlap: number;
  readonly files: readonly string[];
}

const DEFAULT_TOLERANCE = 60;
const DEFAULT_MIN_AREA = 40;
/** How far an outline may stray from the traced pixel boundary, in pixels. */
const OUTLINE_TOLERANCE = 1.5;
/** A part pixel this close (Manhattan distance) to its parent's pixels is on the joint. */
const JOINT_REACH = 2;

interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

async function readPixels(path: string): Promise<{ grid: Grid; rgba: Uint8ClampedArray }> {
  const img = await loadImage(resolve(path));
  const canvas = new Canvas(img.width, img.height);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0);
  return { grid: { w: img.width, h: img.height }, rgba: ctx.getImageData(0, 0, img.width, img.height).data };
}

function readLabels(path: string): Label[] {
  let text: string;
  try {
    text = readFileSync(resolve(path), "utf8");
  } catch (e) {
    void e;
    throw new PartmapError({ detail: `cannot read labels file: ${path}` });
  }
  try {
    return parseLabels(JSON.parse(text));
  } catch (e) {
    if (e instanceof SyntaxError) throw new PartmapError({ detail: `labels file is not valid JSON: ${path}` });
    throw e;
  }
}

function boxOf(...args: [pixels: readonly number[], w: number]): Box {
  const [pixels, w] = args;
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (const i of pixels) {
    const x = i % w, y = Math.floor(i / w);
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

function median(hist: Uint32Array, total: number): number {
  let seen = 0;
  for (const [v, n] of hist.entries()) {
    seen += n;
    if (seen * 2 >= total) return v;
  }
  return 0;
}

/** The median color of the image over these pixels, "#rrggbb". */
function medianColor(...args: [rgba: Uint8ClampedArray, pixels: readonly number[]]): string {
  const [rgba, pixels] = args;
  const hists = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  for (const i of pixels) {
    const px = rgbAt(rgba, i);
    for (const [c, h] of hists.entries()) h[px[c] ?? 0] = (h[px[c] ?? 0] ?? 0) + 1;
  }
  return `#${hists.map((h) => median(h, pixels.length).toString(16).padStart(2, "0")).join("")}`;
}

const round = (n: number, places: number): number => Math.round(n * 10 ** places) / 10 ** places;

/** A path command moved by (dx, dy) and rounded to hundredths of a pixel. */
function shifted(...args: [cmd: PathCommand, dx: number, dy: number]): PathCommand {
  const [cmd, dx, dy] = args;
  const X = (v: number): number => round(v + dx, 2), Y = (v: number): number => round(v + dy, 2);
  switch (cmd[0]) {
    case "close": return cmd;
    case "move":
    case "line": return [cmd[0], X(cmd[1]), Y(cmd[2])];
    case "quad": return ["quad", X(cmd[1]), Y(cmd[2]), X(cmd[3]), Y(cmd[4])];
    case "bezier": return ["bezier", X(cmd[1]), Y(cmd[2]), X(cmd[3]), Y(cmd[4]), X(cmd[5]), Y(cmd[6])];
  }
}

/** Twice-sampled area of a fitted closed loop: each bezier is flattened to 8 segments. */
function fittedArea(cmds: readonly PathCommand[]): number {
  const pts: Vec2[] = [];
  let cur: Vec2 = [0, 0];
  for (const c of cmds) {
    if (c[0] === "move" || c[0] === "line") {
      cur = [c[1], c[2]];
      pts.push(cur);
    } else if (c[0] === "bezier") {
      const [x0, y0] = cur;
      for (let k = 1; k <= 8; k++) {
        const t = k / 8, u = 1 - t;
        pts.push([u ** 3 * x0 + 3 * u * u * t * c[1] + 3 * u * t * t * c[3] + t ** 3 * c[5], u ** 3 * y0 + 3 * u * u * t * c[2] + 3 * u * t * t * c[4] + t ** 3 * c[6]]);
      }
      cur = [c[5], c[6]];
    }
  }
  return signedArea(pts);
}

const centroid = (loop: readonly Vec2[]): Vec2 => [loop.reduce((n, p) => n + p[0], 0) / loop.length, loop.reduce((n, p) => n + p[1], 0) / loop.length];

/** The pixel-edge loop that stands for a traced loop: same winding, centroid within 2 px, nearest area. */
function crackLoopFor(...args: [loop: readonly Vec2[], cracks: readonly (readonly Vec2[])[]]): readonly Vec2[] {
  const [loop, cracks] = args;
  const [cx, cy] = centroid(loop), want = signedArea(loop);
  const near = cracks.filter((c) => Math.sign(signedArea(c)) === Math.sign(want) && Math.hypot(centroid(c)[0] - cx, centroid(c)[1] - cy) <= 2);
  return near.toSorted((a, b) => Math.abs(signedArea(a) - want) - Math.abs(signedArea(b) - want))[0] ?? loop;
}

/**
 * One traced loop as path commands: the fitted curve, unless fitting changed the loop's winding or shrank its
 * area below half (a one-pixel hole fits to a zero-area cubic and would vanish from the fill); then the same
 * loop along the pixel edges, as lines, so the fill still covers exactly the mask's pixels there.
 */
function loopCommands(...args: [loop: readonly Vec2[], cracks: () => readonly (readonly Vec2[])[]]): PathCommand[] {
  const [loop, cracks] = args;
  const traced = signedArea(loop), fitted = fitCurve(loop, { closed: true, tolerance: OUTLINE_TOLERANCE });
  const area = fittedArea(fitted);
  if (fitted.length > 0 && Math.sign(area) === Math.sign(traced) && Math.abs(area) >= Math.abs(traced) / 2) return fitted;
  const exact = crackLoopFor(loop, cracks());
  return [...exact.map((p, k): PathCommand => [k === 0 ? "move" : "line", p[0], p[1]]), ["close"]];
}

/** The part's outline in source pixels (every loop, holes included) and how many of the loops are holes. */
function outline(...args: [pixels: readonly number[], input: { w: number; box: Box }]): { path: PathCommand[]; holes: number } {
  const [pixels, { w, box }] = args;
  const data = new Uint8Array(box.w * box.h);
  for (const i of pixels) data[(Math.floor(i / w) - box.y) * box.w + (i % w) - box.x] = 1;
  const path: PathCommand[] = [], mask = { w: box.w, h: box.h, data };
  let holes = 0, cracks: (readonly Vec2[])[] | undefined;
  const lazyCracks = (): readonly (readonly Vec2[])[] => (cracks ??= traceCracks(mask));
  for (const loop of traceLoops(mask)) {
    if (signedArea(loop) < 0) holes++;
    for (const cmd of loopCommands(loop, lazyCracks)) path.push(shifted(cmd, box.x, box.y));
  }
  return { path, holes };
}

function pieceImage(...args: [rgba: Uint8ClampedArray, input: { pixels: readonly number[]; w: number; box: Box }]): Buffer {
  const [rgba, { pixels, w, box }] = args;
  const canvas = new Canvas(box.w, box.h);
  const ctx = canvas.getContext("2d");
  const out = ctx.createImageData(box.w, box.h);
  for (const i of pixels) {
    const o = ((Math.floor(i / w) - box.y) * box.w + (i % w) - box.x) * 4;
    out.data.set([rgba[i * 4] ?? 0, rgba[i * 4 + 1] ?? 0, rgba[i * 4 + 2] ?? 0, rgba[i * 4 + 3] ?? 255], o);
  }
  ctx.putImageData(out, 0, 0);
  return canvas.encodeSync("png");
}

/** Middle of the part's pixels that lie within JOINT_REACH of the parent's pixels, or undefined when none do. */
function jointPivot(...args: [cls: Int16Array, input: { grid: Grid; parent: number; pixels: readonly number[] }]): Vec2 | undefined {
  const [cls, { grid, parent, pixels }] = args;
  let sx = 0, sy = 0, n = 0;
  for (const i of pixels) {
    const x = i % grid.w, y = Math.floor(i / grid.w);
    if (touches(cls, { grid, x, y, parent })) {
      sx += x + 0.5;
      sy += y + 0.5;
      n++;
    }
  }
  return n === 0 ? undefined : [round(sx / n, 1), round(sy / n, 1)];
}

function touches(...args: [cls: Int16Array, input: { grid: Grid; x: number; y: number; parent: number }]): boolean {
  const [cls, { grid, x, y, parent }] = args;
  for (let dy = -JOINT_REACH; dy <= JOINT_REACH; dy++) {
    for (let dx = Math.abs(dy) - JOINT_REACH; dx <= JOINT_REACH - Math.abs(dy); dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < grid.w && ny < grid.h && cls[ny * grid.w + nx] === parent) return true;
    }
  }
  return false;
}

/** Parts' pivots in rig order; the root turns about the middle of its own pixels. */
function buildRig(...args: [order: readonly Label[], input: { labels: readonly Label[]; cls: Int16Array; grid: Grid; pixelsOf: readonly (readonly number[])[] }]): RigRecord[] {
  const [order, { labels, cls, grid, pixelsOf }] = args;
  return order.map((l) => {
    const part = labels.indexOf(l), pixels = pixelsOf[part] ?? [];
    if (l.parent === undefined) {
      const [mx, my] = jointMean(pixels, grid.w);
      return { id: l.id, parent: null, pivot: [round(mx, 1), round(my, 1)] };
    }
    const parent = labels.findIndex((p) => p.id === l.parent);
    const pivot = jointPivot(cls, { grid, parent, pixels });
    if (pivot === undefined) throw new PartmapError({ detail: `"${l.id}" names "${l.parent}" as its parent but no pixel of "${l.id}" is within ${JOINT_REACH} px of "${l.parent}"; fix the parent or the map` });
    return { id: l.id, parent: l.parent, pivot };
  });
}

function jointMean(...args: [pixels: readonly number[], w: number]): Vec2 {
  const [pixels, w] = args;
  let sx = 0, sy = 0;
  for (const i of pixels) {
    sx += (i % w) + 0.5;
    sy += Math.floor(i / w) + 0.5;
  }
  return [sx / pixels.length, sy / pixels.length];
}

function pixelLists(...args: [cls: Int16Array, count: number]): number[][] {
  const [cls, count] = args;
  const lists: number[][] = Array.from({ length: count }, () => []);
  for (const [i, c] of cls.entries()) if (c >= 0) lists[c]?.push(i);
  return lists;
}

function requirePixels(...args: [labels: readonly Label[], pixelsOf: readonly (readonly number[])[]]): void {
  const [labels, pixelsOf] = args;
  for (const [k, l] of labels.entries()) {
    if ((pixelsOf[k]?.length ?? 0) === 0) throw new PartmapError({ detail: `label "${l.id}" (${l.hex}) has no pixels in the map; check its color against the map` });
  }
}

/** Read the map into pieces and write them to the output directory. */
export async function partmap(options: PartmapOptions): Promise<PartmapResult> {
  const tolerance = options.tolerance ?? DEFAULT_TOLERANCE, minArea = options.minArea ?? DEFAULT_MIN_AREA;
  if (!(tolerance > 0)) throw new PartmapError({ detail: `--tolerance must be a positive number, got ${tolerance}` });
  if (!(minArea >= 0)) throw new PartmapError({ detail: `--min-area must be zero or more, got ${minArea}` });
  const labels = readLabels(options.labels);
  checkPalette(labels, tolerance);
  const order = rigOrder(labels);
  const [img, map] = [await readPixels(options.image), await readPixels(options.map)];
  const grid = map.grid;
  if (img.grid.w !== grid.w || img.grid.h !== grid.h) {
    throw new PartmapError({ detail: `the image is ${img.grid.w}x${img.grid.h} but the map is ${grid.w}x${grid.h}; they must be the same size` });
  }
  const cls = classify(map.rgba, { labels, tolerance });
  const unknown = settleSeams(cls, { grid, rgba: map.rgba, labels });
  absorbSpecks(cls, { grid, minArea });
  const pixelsOf = pixelLists(cls, labels.length);
  requirePixels(labels, pixelsOf);

  const out = resolve(options.out ?? join(dirname(options.map), `${basename(options.map, extname(options.map))}-parts`));
  const records: PartRecord[] = [], reports: PartReport[] = [], pieces: [string, Buffer][] = [];
  const counts = new Map<number, number>();
  for (const c of components(cls, grid)) counts.set(c.part, (counts.get(c.part) ?? 0) + 1);
  for (const [k, l] of labels.entries()) {
    const pixels = pixelsOf[k] ?? [], box = boxOf(pixels, grid.w), { path, holes } = outline(pixels, { w: grid.w, box });
    records.push({ id: l.id, path, color: medianColor(img.rgba, pixels), box, area: pixels.length });
    reports.push({ id: l.id, pixels: pixels.length, components: counts.get(k) ?? 0, holes, pivot: undefined });
    pieces.push([join(out, `piece-${l.id}.png`), pieceImage(img.rgba, { pixels, w: grid.w, box })]);
  }
  const rig = order === undefined ? undefined : buildRig(order, { labels, cls, grid, pixelsOf });
  const dataFile = join(out, "partmap-data.ts"), moduleText = dataModule(records, rig);
  // Everything is built and checked; only now touch the output directory, so a failed run leaves it as it was.
  mkdirSync(out, { recursive: true });
  const files = [...pieces.map(([file]) => file), dataFile];
  for (const [file, bytes] of pieces) writeFileSync(file, bytes);
  writeFileSync(dataFile, moduleText);
  const mapSilhouette = Uint8Array.from(cls, (c) => (c >= 0 ? 1 : 0));
  return {
    out,
    parts: reports.map((r) => ({ ...r, pivot: rig?.find((p) => p.id === r.id)?.pivot })),
    unknown,
    rigRoot: order?.[0]?.id,
    overlap: overlap(mapSilhouette, imageSilhouette(img.rgba, grid)),
    files,
  };
}

/** The lines `cli partmap` prints. */
export function summary(result: PartmapResult): string[] {
  const lines = [`${result.out} — ${result.parts.length} parts`];
  lines.push(result.rigRoot === undefined ? "rig: none (written only when there are two or more parts and every part but one names a parent)" : `rig: written, root "${result.rigRoot}"`);
  for (const p of result.parts) {
    const pivot = p.pivot === undefined ? "" : `, pivot (${p.pivot[0]}, ${p.pivot[1]})`;
    lines.push(`  ${p.id}: ${p.pixels} px, ${p.components} component${p.components === 1 ? "" : "s"}, ${p.holes} hole${p.holes === 1 ? "" : "s"}${pivot}`);
  }
  lines.push(`unknown pixels left: ${result.unknown}`, `silhouette overlap, map vs image: ${result.overlap.toFixed(3)}`);
  if (result.overlap < 0.9) {
    lines.push("warning: the map's silhouette and the image's differ (overlap under 0.9); the map may be shifted, scaled or drawn from a different picture. Check them blended before trusting the pieces.");
  }
  return lines;
}
