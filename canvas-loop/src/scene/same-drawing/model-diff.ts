// Which model fields changed between two models: what the idle-redraw warning
// names, so an author knows which field to stop changing (scene/same-drawing/watch.ts).
// Walks plain objects and arrays only, by own data properties, so no getter
// runs; any other value (a Map, a typed array, a class instance) is compared by
// identity and named by its path when it differs. Bounded in depth and visits.

/** What two models differ in: up to `MAX_PATHS` field paths; none at all (a new model equal to the last); or a walk cut off by `MAX_VISITS` before any path. */
export type ModelDiff = { readonly kind: "paths"; readonly paths: readonly string[] } | { readonly kind: "equal" } | { readonly kind: "uncompared" };

/** Below this depth values are compared by identity: `ball.vy` is depth 2. */
const MAX_DEPTH = 3;
const MAX_PATHS = 4;
const MAX_VISITS = 10_000;

interface Walk {
  readonly paths: string[];
  visits: number;
  capped: boolean;
}

function isPlain(x: unknown): x is object {
  if (typeof x !== "object" || x === null) return false;
  if (Array.isArray(x)) return true;
  const proto: unknown = Object.getPrototypeOf(x);
  return proto === Object.prototype || proto === null;
}

/** Stands for a property that is not there, so it differs from one that holds `undefined`. */
const ABSENT = Symbol("absent");

/** A property's value, or for an accessor its getter (compared by identity; never called); `ABSENT` when there is none. */
function own(x: object, key: string): unknown {
  const d = Object.getOwnPropertyDescriptor(x, key);
  if (d === undefined) return ABSENT;
  return "value" in d ? d.value : d.get;
}

/** `path` and `key` as one path: `a.b`, `a[2]`, or `a["b.c"]` for a key that is not a plain name. */
function childPath(...[path, key, array]: [string, string, boolean]): string {
  if (array && /^\d+$/u.test(key)) return `${path}[${key}]`;
  if (array || !/^[A-Za-z_$][\w$]*$/u.test(key)) return `${path}[${JSON.stringify(key)}]`;
  return path === "" ? key : `${path}.${key}`;
}

const stop = (w: Walk): boolean => w.paths.length >= MAX_PATHS || w.capped;

function walk(...[a, b, at, w]: [unknown, unknown, { path: string; depth: number }, Walk]): void {
  if (stop(w)) return;
  w.visits++;
  if (w.visits > MAX_VISITS) {
    w.capped = true;
    return;
  }
  if (Object.is(a, b)) return;
  const array = Array.isArray(a);
  if (at.depth >= MAX_DEPTH || !isPlain(a) || !isPlain(b) || array !== Array.isArray(b)) {
    w.paths.push(at.path === "" ? "(the model)" : at.path);
    return;
  }
  const keys = new Set([...Object.getOwnPropertyNames(a), ...Object.getOwnPropertyNames(b)]);
  // An array's `length` is compared as a field: `[]` and `new Array(2)` differ only there.
  if (array && own(a, "length") === own(b, "length")) keys.delete("length");
  for (const key of keys) {
    if (stop(w)) return;
    walk(own(a, key), own(b, key), { path: array && key === "length" ? `${at.path}.length` : childPath(at.path, key, array), depth: at.depth + 1 }, w);
  }
}

/** The fields that differ between `before` and `after`. */
export function modelDiff(before: unknown, after: unknown): ModelDiff {
  const w: Walk = { paths: [], visits: 0, capped: false };
  walk(before, after, { path: "", depth: 0 }, w);
  if (w.paths.length > 0) return { kind: "paths", paths: w.paths };
  return w.capped ? { kind: "uncompared" } : { kind: "equal" };
}

/** Field counts over idle redraws: how often each path changed, and how often `update` returned a new model equal to the last. */
export class FieldTally {
  readonly fields = new Map<string, number>();
  equal = 0;

  add(diff: ModelDiff): void {
    if (diff.kind === "equal") this.equal++;
    if (diff.kind === "paths") for (const p of diff.paths) this.fields.set(p, (this.fields.get(p) ?? 0) + 1);
  }

  /** The fields, most often first: `` `t` (32 of 32 idle redraws) ``, with `of` the idle redraws they are counted over; at most four. */
  named(of: number | undefined): string | undefined {
    const top = [...this.fields].toSorted((x, y) => y[1] - x[1]).slice(0, 4);
    if (top.length === 0) return undefined;
    return top.map(([p, n]) => `\`${p}\` (${of === undefined ? n : `${n} of ${of} idle redraws`})`).join(", ");
  }

  /** Whether a changing field counts time (ends in `t` or `frame`): the model keeps the clock instead of when something started. */
  countsTime(): boolean {
    return [...this.fields.keys()].some((p) => /(?:^|\.)(?:t|frame)$/u.test(p));
  }
}
