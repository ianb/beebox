// The labels file of `cli partmap`: part id → map color and optional parent. Everything that can be wrong
// with it (ids, colors, a palette whose colors are too close to tell apart, the parent tree) is refused here,
// before any pixel is read.
import { PartmapError } from "../errors.js";

export type Rgb = readonly [number, number, number];

export interface Label {
  readonly id: string;
  readonly hex: string;
  readonly rgb: Rgb;
  readonly parent: string | undefined;
}

const ID = /^[A-Za-z][A-Za-z0-9_-]*$/u;
const HEX = /^#[0-9a-fA-F]{6}$/u;
const WHITE: Rgb = [255, 255, 255];

export function distance(...args: [a: Rgb, b: Rgb]): number {
  const [a, b] = args;
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseLabel(...args: [id: string, entry: unknown]): Label {
  const [id, entry] = args;
  if (!ID.test(id)) throw new PartmapError({ detail: `part id "${id}" must start with a letter and use only letters, digits, "_" and "-" (it names piece-${id}.png)` });
  if (!isRecord(entry)) throw new PartmapError({ detail: `label "${id}" must be an object like { "color": "#rrggbb", "parent": "<part id>" }` });
  const color = entry["color"];
  if (typeof color !== "string" || !HEX.test(color)) throw new PartmapError({ detail: `label "${id}": color must be "#rrggbb", got ${JSON.stringify(color)}` });
  const parent = entry["parent"];
  if (parent !== undefined && typeof parent !== "string") throw new PartmapError({ detail: `label "${id}": parent must be a part id` });
  const n = Number.parseInt(color.slice(1), 16);
  return { id, hex: color.toLowerCase(), rgb: [(n >> 16) & 255, (n >> 8) & 255, n & 255], parent };
}

/** The labels from the file's parsed JSON, in file order. */
export function parseLabels(json: unknown): Label[] {
  if (!isRecord(json)) throw new PartmapError({ detail: "the labels file must be a JSON object of part id → { color, parent? }" });
  const labels = Object.entries(json).map(([id, entry]) => parseLabel(id, entry));
  if (labels.length === 0) throw new PartmapError({ detail: "the labels file names no parts" });
  return labels;
}

/** Refuse a palette (labels plus white) with two colors at most twice the tolerance apart (classification includes the boundary): a pixel could not be told to belong to one. */
export function checkPalette(...args: [labels: readonly Label[], tolerance: number]): void {
  const [labels, tolerance] = args;
  const all = [...labels.map((l) => ({ name: `"${l.id}" (${l.hex})`, rgb: l.rgb })), { name: "white (#ffffff, the background)", rgb: WHITE }];
  for (const [i, a] of all.entries()) {
    for (const b of all.slice(i + 1)) {
      const d = distance(a.rgb, b.rgb);
      if (d <= 2 * tolerance) {
        throw new PartmapError({ detail: `colors of ${a.name} and ${b.name} are ${d.toFixed(1)} apart, within 2 × tolerance (${2 * tolerance}) of each other; pick colors further apart or lower --tolerance` });
      }
    }
  }
}

/**
 * The labels in rig order (parents before children, the root first), or undefined when no label names a
 * parent. A rig needs at least two parts and a parent named for every part but one (the root); naming
 * parents any other way is an error.
 */
export function rigOrder(labels: readonly Label[]): Label[] | undefined {
  const named = labels.filter((l) => l.parent !== undefined);
  if (named.length === 0) return undefined;
  const byId = new Map(labels.map((l) => [l.id, l]));
  for (const l of named) {
    if (l.parent !== undefined && !byId.has(l.parent)) throw new PartmapError({ detail: `label "${l.id}" names parent "${l.parent}", which is not a part in the labels file` });
  }
  const roots = labels.filter((l) => l.parent === undefined);
  if (roots.length !== 1) {
    throw new PartmapError({ detail: `a rig needs at least two parts and a parent for every part but one (the root); ${roots.length} parts name none (${roots.map((r) => r.id).join(", ")}). Name a parent for each, or for none to skip the rig` });
  }
  const order = [...roots];
  for (let i = 0; i < order.length; i++) {
    for (const l of labels) if (l.parent === order[i]?.id) order.push(l);
  }
  if (order.length !== labels.length) {
    const lost = labels.filter((l) => !order.includes(l)).map((l) => l.id);
    throw new PartmapError({ detail: `parents form a cycle among ${lost.join(", ")} (they never reach the root "${roots[0]?.id ?? ""}")` });
  }
  return order;
}
