// `run --hits` on the scene surface: what a click at each integer point of a
// captured frame hits (`hitGrid`, the walk a click takes), as an image to
// draw over the frame. Each named path gets a colour: a tint where the first
// pass hits, a hatch where only `hitPad` catches the point, and a darker edge
// where the path's area meets another path or none. One label per path, at
// the top-left point of its largest connected region, or the nearest free
// place; a label with no free place is left out and marked in the line.
import type { Hit } from "../../scene/hit/walk.js";

/** The hit grid of one frame: `hitGrid`'s answer and its size in points. */
export interface HitMap {
  readonly width: number;
  readonly height: number;
  readonly hits: readonly (Hit | undefined)[];
  readonly padded: Uint8Array;
}

/** Unpremultiplied RGBA pixels of one overlay piece, one per grid point, its corner at canvas (x, y). */
export interface OverlayChunk {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

/** A label box (`LABEL_HEIGHT` tall) at canvas (x, y), and its colour. */
export interface OverlayLabel {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly color: string;
}

export interface HitOverlay {
  readonly chunks: readonly OverlayChunk[];
  readonly labels: readonly OverlayLabel[];
  /** The transcript line: each path's area, the pad's extra area, hidden labels, and the map's time. */
  readonly line: string;
}

export const LABEL_HEIGHT = 12;
/** A label box's width without a text measurer, as `--outline`'s labels: about 5.6 px a character at size 10, and 3 px each side. */
export const labelWidth = (text: string): number => text.length * 5.6 + 6;
/** The largest side of one `pixels` image the overlay draws (`v.pixels` takes 1..4096). */
const CHUNK = 2048;
/** Alphas: a point the first pass hits (0.30), and an edge point (0.85). */
export const TINT = 77;
export const EDGE = 217;
/** Every fourth diagonal of a pad-only point carries the tint: a hatch. */
export const HATCH = 4;
const PALETTE = ["#e6194b", "#3cb44b", "#4363d8", "#f58231", "#911eb4", "#42d4f4", "#f032e6", "#bfef45", "#469990", "#9a6324", "#800000", "#000075"] as const;

/** A path as the transcript and scripted aims write it: innermost first, `"button" in "panel"`. */
export const pathText = (targets: readonly string[]): string => targets.map((t) => JSON.stringify(t)).join(" in ");

/** A fixed colour per path (FNV-1a of its text). */
export function colorOf(path: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < path.length; i++) h = Math.imul(h ^ (path.codePointAt(i) ?? 0), 0x01000193) >>> 0;
  return PALETTE[h % PALETTE.length] ?? PALETTE[0];
}

const rgb = (hex: string): [number, number, number] => [Number.parseInt(hex.slice(1, 3), 16), Number.parseInt(hex.slice(3, 5), 16), Number.parseInt(hex.slice(5, 7), 16)];

interface PathStats {
  readonly text: string;
  readonly color: string;
  area: number;
  pad: number;
  /** The largest 4-connected region: its size and top-left point (least y, then least x). */
  region: { size: number; x: number; y: number };
}

/** Each point's path index (-1 for none) and each path's counts. */
function indexPaths(map: HitMap): { ids: Int32Array; paths: PathStats[] } {
  const ids = new Int32Array(map.width * map.height).fill(-1);
  const byText = new Map<string, number>();
  const paths: PathStats[] = [];
  for (const [i, hit] of map.hits.entries()) {
    if (hit === undefined || hit.targets.length === 0) continue;
    const text = pathText(hit.targets);
    let id = byText.get(text);
    if (id === undefined) {
      id = paths.length;
      byText.set(text, id);
      paths.push({ text, color: colorOf(text), area: 0, pad: 0, region: { size: 0, x: 0, y: 0 } });
    }
    ids[i] = id;
    const p = paths[id];
    if (p !== undefined && map.padded[i] === 1) p.pad++;
    else if (p !== undefined) p.area++;
  }
  return { ids, paths };
}

/** Each path's largest 4-connected region, by a flood fill per region. */
function findRegions(map: HitMap, a: { ids: Int32Array; paths: PathStats[] }): void {
  const { width: w, height: h } = map;
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  for (let start = 0; start < w * h; start++) {
    const id = a.ids[start] ?? -1;
    if (id < 0 || seen[start] === 1) continue;
    // Row-major order: the first point of a region is its top-left.
    let size = 0;
    seen[start] = 1;
    stack.push(start);
    while (stack.length > 0) {
      const i = stack.pop() ?? 0;
      size++;
      const [x, y] = [i % w, Math.floor(i / w)];
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const) {
        const j = ny * w + nx;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || seen[j] === 1 || a.ids[j] !== id) continue;
        seen[j] = 1;
        stack.push(j);
      }
    }
    const p = a.paths[id];
    if (p !== undefined && size > p.region.size) p.region = { size, x: start % w, y: Math.floor(start / w) };
  }
}

/** The overlay's pixels in chunks of at most `CHUNK` a side. */
function paint(map: HitMap, a: { ids: Int32Array; paths: readonly PathStats[] }): OverlayChunk[] {
  const { width: w, height: h } = map;
  const colors = a.paths.map((p) => rgb(p.color));
  const idAt = (x: number, y: number): number => (x < 0 || y < 0 || x >= w || y >= h ? -1 : (a.ids[y * w + x] ?? -1));
  const chunks: OverlayChunk[] = [];
  for (let cy = 0; cy < h; cy += CHUNK) {
    for (let cx = 0; cx < w; cx += CHUNK) {
      const [cw, ch] = [Math.min(CHUNK, w - cx), Math.min(CHUNK, h - cy)];
      const data = new Uint8ClampedArray(cw * ch * 4);
      for (let y = cy; y < cy + ch; y++) {
        for (let x = cx; x < cx + cw; x++) {
          const id = idAt(x, y);
          const c = colors[id];
          if (c === undefined) continue;
          const edge = idAt(x - 1, y) !== id || idAt(x + 1, y) !== id || idAt(x, y - 1) !== id || idAt(x, y + 1) !== id;
          const alpha = edge ? EDGE : map.padded[y * w + x] !== 1 || (x + y) % HATCH === 0 ? TINT : 0;
          data.set([...c, alpha], ((y - cy) * cw + x - cx) * 4);
        }
      }
      chunks.push({ x: cx, y: cy, width: cw, height: ch, data });
    }
  }
  return chunks;
}

const overlaps = (a: { x: number; y: number; width: number }, b: { x: number; y: number; width: number }): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + LABEL_HEIGHT && b.y < a.y + LABEL_HEIGHT;

/** `from`, then every `LABEL_HEIGHT` step either way within [0, max]. */
function steps(from: number, max: number): number[] {
  const out = [from];
  for (let d = LABEL_HEIGHT; from + d <= max || from - d >= 0; d += LABEL_HEIGHT) {
    if (from + d <= max) out.push(from + d);
    if (from - d >= 0) out.push(from - d);
  }
  return out;
}

/** Where a label `width` wide may go, nearest its preferred corner first (down before up, right before left at one distance). */
function spots(...[at, frame, width]: [{ x: number; y: number }, { width: number; height: number }, number]): { x: number; y: number }[] {
  const xs = steps(at.x, frame.width - width);
  const ys = steps(at.y, frame.height - LABEL_HEIGHT);
  return xs.flatMap((x, i) => ys.map((y, k) => ({ x, y, rank: i + k }))).toSorted((a, b) => a.rank - b.rank);
}

/** Labels, largest region first, each above its region's top-left point and inside the frame; one that would cover an earlier label takes the nearest free place; one that finds none is hidden. */
function placeLabels(paths: readonly PathStats[], a: { frame: { width: number; height: number }; measure: (text: string) => number }): { labels: OverlayLabel[]; hidden: Set<string> } {
  const { frame } = a;
  const labels: OverlayLabel[] = [];
  const hidden = new Set<string>();
  for (const p of paths.toSorted((x, y) => y.region.size - x.region.size)) {
    const width = a.measure(p.text);
    const at = { x: Math.max(0, Math.min(p.region.x, frame.width - width)), y: Math.max(0, Math.min(p.region.y - LABEL_HEIGHT, frame.height - LABEL_HEIGHT)) };
    const free = (spot: { x: number; y: number }): boolean => !labels.some((l) => overlaps(l, { ...spot, width }));
    const spot = width > frame.width || LABEL_HEIGHT > frame.height ? undefined : free(at) ? at : spots(at, frame, width).find(free);
    if (spot === undefined) hidden.add(p.text);
    else labels.push({ text: p.text, x: spot.x, y: spot.y, width, color: p.color });
  }
  return { labels, hidden };
}

const count = (n: number): string => n.toLocaleString("en-US");

/** The overlay for one frame's hit map, and its transcript line (`ms`: the map's time; `measure`: a label box's width, by default `labelWidth`). */
export function hitOverlay(map: HitMap, a: { ms: number; measure?: (text: string) => number }): HitOverlay {
  const { ids, paths } = indexPaths(map);
  const time = `map ${Math.round(a.ms)} ms`;
  if (paths.length === 0) return { chunks: [], labels: [], line: `hits: none; ${time}` };
  findRegions(map, { ids, paths });
  const { labels, hidden } = placeLabels(paths, { frame: map, measure: a.measure ?? labelWidth });
  const parts = paths
    .toSorted((x, y) => y.area + y.pad - (x.area + x.pad))
    .map((p) => `${p.text} ${count(p.area)} px${p.pad > 0 ? ` (+${count(p.pad)} by hitPad)` : ""}${hidden.has(p.text) ? " (label hidden)" : ""}`);
  return { chunks: paint(map, { ids, paths }), labels, line: `hits: ${parts.join("; ")}; ${time}` };
}
