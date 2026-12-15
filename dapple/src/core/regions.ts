// A spatial index over a fixed paint order. No drawing or frame handle lives
// here. The recorder owns all memory of what has already been drawn.
import type { Drawing, DrawingSymbol, UseOptions, RootDrawing, DrawTools } from "./tea.js";
import { SketchUsageError } from "./errors.js";
import { rectUnion, type Rect } from "./point-tests.js";

interface Art<D extends readonly unknown[]> {
  readonly key: string;
  readonly draw: (d: DrawTools, ...deps: D) => Drawing;
}

export interface Detail<D extends readonly unknown[] = []> extends Art<D> {
  /** Part of the region occupied by this addition. Defaults to the whole region. */
  readonly cullBox?: Rect;
  /** Start at this many logical pixels across the reference width. */
  readonly minWidthPx: number;
  /** Fade in over this many more pixels of reference width. */
  readonly fadeOverPx?: number;
}

export interface Region<D extends readonly unknown[] = []> extends Art<D> {
  /**
   * The cull box must contain everything the region paints, including detail, in world coordinates.
   * It controls when dapple can skip drawing. It does not clip, and it is not a click target.
   * Batched neighbors can be drawn together.
   */
  readonly cullBox: Rect;
  /** Width to measure for detail, in world units. Defaults to cullBox.w. */
  readonly referenceWidth?: number;
  readonly details?: readonly Detail<D>[];
}

interface Camera {
  readonly view: Rect;
  readonly scale: number;
  /** Options passed to `d.use` for the visible symbols. */
  readonly use?: UseOptions | undefined;
}

// Optional recorder hook, private to dapple. The helper also works with
// ordinary drawing tools, including a host with no testing mode.
export type RegionAudit = (drawing: Drawing, declaration: { key: string; cullBox: Rect }) => void;
type RegionSymbol = (options: { kind: "regions" | "detail"; deps: readonly unknown[] }, body: () => Drawing) => DrawingSymbol;
export type RegionLayer = (options: { key: string; declaration: object; hazard: boolean }) => RegionSymbol;
type RegionTools = DrawTools & {
  readonly auditRegion?: RegionAudit;
  readonly regionLayer?: RegionLayer;
};

function positive(n: number, what: string): void {
  if (!Number.isFinite(n) || n <= 0) throw new SketchUsageError({ detail: `${what} must be finite and positive, got ${n}` });
}

function checkBox(b: Rect, what: string): void {
  positive(b.w, `${what}.w`);
  positive(b.h, `${what}.h`);
  if (!Number.isFinite(b.x + b.w) || !Number.isFinite(b.y + b.h)) throw new SketchUsageError({ detail: `${what} needs finite coordinates` });
}

function checkKeys(items: readonly { key: string }[], where: string): void {
  const seen = new Set<string>();
  for (const { key } of items) {
    if (typeof key !== "string" || key === "" || seen.has(key)) throw new SketchUsageError({ detail: `${where} needs unique non-empty keys, got "${key}"` });
    seen.add(key);
  }
}

function checkRegion<D extends readonly unknown[]>(r: Region<D>, layer: string): void {
  const name = `regions "${layer}" / "${r.key}"`;
  // MIGRATION-HINT
  if ("box" in r) throw new SketchUsageError({ detail: `${name}: box was renamed to cullBox` });
  // MIGRATION-HINT
  if ("width" in r) throw new SketchUsageError({ detail: `${name}: width was renamed to referenceWidth` });
  const b = r.cullBox;
  checkBox(b, `${name} cullBox`);
  positive(r.referenceWidth ?? b.w, `${name} referenceWidth`);
  checkKeys(r.details ?? [], name);
  for (const d of r.details ?? []) {
    const label = `${name} detail "${d.key}"`;
    // MIGRATION-HINT
    if ("box" in d) throw new SketchUsageError({ detail: `${label}: box was renamed to cullBox` });
    // MIGRATION-HINT
    if ("minPx" in d) throw new SketchUsageError({ detail: `${label}: minPx was renamed to minWidthPx` });
    // MIGRATION-HINT
    if ("fadePx" in d) throw new SketchUsageError({ detail: `${label}: fadePx was renamed to fadeOverPx` });
    positive(d.minWidthPx, `${label} minWidthPx`);
    if (d.fadeOverPx !== undefined) positive(d.fadeOverPx, `${label} fadeOverPx`);
    const q = d.cullBox ?? b;
    checkBox(q, `${label} cullBox`);
    if (q.x < b.x || q.y < b.y || q.x + q.w > b.x + b.w || q.y + q.h > b.y + b.h) {
      throw new SketchUsageError({ detail: `${label} extends outside its region. Enlarge the region cull box to include all detail.` });
    }
  }
}

const meets = (a: Rect, b: Rect): boolean => a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;

interface Batch<D extends readonly unknown[]> {
  cullBox: Rect;
  items: Region<D>[];
  order: number;
}

// Only cross disjoint boxes. A detailed region always gets its own
// recording, so there is a place for additions before the next region.
function batches<D extends readonly unknown[]>(items: readonly Region<D>[], span: number): Batch<D>[] {
  const out: Batch<D>[] = [];
  for (const r of items) {
    let found = false;
    if (span > 0 && !r.details?.length) {
      // Bound construction cost even for a long strip of disjoint regions.
      for (let i = out.length - 1; i >= 0 && i >= out.length - 24; i--) {
        const b = out[i];
        if (!b) continue;
        const cullBox = rectUnion(b.cullBox, r.cullBox);
        if (!b.items[0]?.details?.length && cullBox.w <= span && cullBox.h <= span) {
          b.items.push(r);
          b.cullBox = cullBox;
          found = true;
          break;
        }
        if (meets(b.cullBox, r.cullBox)) break;
      }
    }
    if (!found) out.push({ cullBox: r.cullBox, items: [r], order: out.length });
  }
  return out;
}

// Split on the longer axis. Return hits in paint order, independent of
// which side of a split the camera approached from.
function index<T extends { cullBox: Rect }>(items: T[]): (view: Rect, hits: T[]) => void {
  if (items.length <= 6) return (view, hits) => {
    for (const b of items) if (meets(b.cullBox, view)) hits.push(b);
  };
  const cullBox = items.map((b) => b.cullBox).reduce(rectUnion);
  const mid = ({ cullBox: b }: T): number => cullBox.w > cullBox.h ? b.x + b.w / 2 : b.y + b.h / 2;
  items.sort((a, b) => mid(a) - mid(b));
  const half = Math.floor(items.length / 2);
  const left = index(items.slice(0, half));
  const right = index(items.slice(half));
  return (view, hits) => {
    if (!meets(cullBox, view)) return;
    left(view, hits);
    right(view, hits);
  };
}

interface Frame<D extends readonly unknown[]> extends Camera {
  d: RegionTools;
  deps: D;
  layer: string;
  symbol: RegionSymbol;
}

function additions<D extends readonly unknown[]>(r: Region<D>, frame: Frame<D>): Drawing {
  const { d, view, scale, deps, use, layer } = frame;
  const px = (r.referenceWidth ?? r.cullBox.w) * scale;
  return r.details?.map((detail) => {
    const cullBox = detail.cullBox ?? r.cullBox;
    if (px < detail.minWidthPx || !meets(cullBox, view)) return null;
    const fade = detail.fadeOverPx === undefined ? 1 : Math.min(1, (px - detail.minWidthPx) / detail.fadeOverPx);
    if (fade === 0) return null;
    const symbol = frame.symbol({ kind: "detail", deps: [r.key, detail.key, ...deps] }, () => {
      const drawing = detail.draw(d, ...deps);
      d.auditRegion?.(drawing, { key: `detail:${JSON.stringify([layer, r.key, detail.key])}`, cullBox });
      return drawing;
    });
    return d.use(symbol, 0, 0, fade === 1 ? use : { ...use, opacity: fade * (use?.opacity ?? 1) });
  });
}

/** Build once in back-to-front order. Call the result under the camera's d.group each frame. */
export function regions<D extends readonly unknown[] = []>(
  options: { key: string; maxSpan?: number },
  items: readonly Region<D>[],
): (...args: [d: DrawTools, camera: Camera, ...deps: D]) => RootDrawing {
  const { key: layer, maxSpan } = options;
  checkKeys([options], "regions");
  if (maxSpan !== undefined) positive(maxSpan, `regions "${layer}" maxSpan`);
  checkKeys(items, `regions "${layer}"`);
  for (const r of items) checkRegion(r, layer);
  // Keep the recorder key count proportional to layers. Put batch
  // membership in deps, encoded once and unambiguous even for keys with
  // punctuation. No camera input belongs to the symbol version.
  const entries = batches(items, maxSpan ?? 0).map((b) => ({
    ...b, id: JSON.stringify(b.items.map((r) => r.key)),
  }));
  const visit = index(entries);
  const declaration = {};
  const grouped = entries.some((b) => b.items.length > 1);
  return (...[d, camera, ...deps]: [RegionTools, Camera, ...D]) => {
    // MIGRATION-HINT
    if ("place" in camera) throw new SketchUsageError({ detail: "regions camera: place was renamed to use" });
    checkBox(camera.view, "regions view");
    positive(camera.scale, "regions scale");
    const hits: typeof entries = [];
    visit(camera.view, hits);
    const p = camera.use;
    const hazard = grouped && p !== undefined && ((p.opacity ?? 1) < 1 || (p.blend ?? "normal") !== "normal" || p.erase === true || (p.hitPad ?? 0) > 0);
    const make: RegionSymbol = d.regionLayer?.({ key: layer, declaration, hazard }) ??
      (({ kind, deps: values }, body) => d.symbol({ key: `${kind}:${layer}`, deps: values }, body));
    const frame = { ...camera, d, deps, layer, symbol: make };
    return hits.toSorted((a, b) => a.order - b.order).map(({ items: group, id }) => {
      const symbol = make({ kind: "regions", deps: [id, ...deps] }, () => group.map((r) => {
        const drawing = r.draw(d, ...deps);
        d.auditRegion?.(drawing, { key: `regions:${JSON.stringify([layer, r.key])}`, cullBox: r.cullBox });
        return drawing;
      }));
      const base = d.use(symbol, 0, 0, camera.use);
      const first = group[0];
      return first?.details?.length ? [base, additions(first, frame)] : base;
    });
  };
}
