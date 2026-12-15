// `cli perf`'s input script: a JSON file of timed steps, in canvas logical
// pixels, that the tool sends as real browser input (CDP mouse and wheel
// events) or through the page handle (params, buttons). Each step is one
// labelled phase of the report. Without a script, a default one is built from
// the figure's `gestures`: idle, then pinch in, wheel pan, drag, pinch out.
import { readFileSync } from "node:fs";
import { CdpError } from "./cdp.js";

type Point = readonly [number, number];

/** One step. `ms` is how long the step lasts; events are spread evenly over it, one every `every` ms (default 16). */
export type Step =
  | { readonly do: "idle"; readonly ms: number; readonly label?: string }
  /** A scroll of (dx, dy) CSS pixels in all, as `ms / every` wheel events at `at`. */
  | { readonly do: "wheel"; readonly at: Point; readonly dx: number; readonly dy: number; readonly ms: number; readonly every?: number; readonly label?: string }
  /** A trackpad pinch to `scale` (2: twice as large), as Ctrl-wheel events at `at`, the way browsers report one. */
  | { readonly do: "pinch"; readonly at: Point; readonly scale: number; readonly ms: number; readonly every?: number; readonly label?: string }
  /** Press at `from`, move to `to`, release. */
  | { readonly do: "drag"; readonly from: Point; readonly to: Point; readonly ms: number; readonly every?: number; readonly label?: string }
  | { readonly do: "click"; readonly at: Point; readonly label?: string; readonly ms?: number }
  /** `setParam` through the page handle, cycling `values` every `every` ms for `ms` (once, without `ms`); `{i}` in a string value is the send's number. */
  | { readonly do: "param"; readonly name: string; readonly values: readonly (number | boolean | string)[]; readonly ms?: number; readonly every?: number; readonly label?: string }
  | { readonly do: "press"; readonly name: string; readonly label?: string; readonly ms?: number };

export interface PerfScript {
  readonly steps: readonly Step[];
}

const KINDS = new Set(["idle", "wheel", "pinch", "drag", "click", "param", "press"]);

function point(v: unknown, where: string): Point {
  if (!Array.isArray(v) || v.length !== 2 || typeof v[0] !== "number" || typeof v[1] !== "number" || !Number.isFinite(v[0]) || !Number.isFinite(v[1])) throw new CdpError({ detail: `${where} must be [x, y] in canvas pixels` });
  return [v[0], v[1]];
}

function num(v: unknown, where: string): number {
  if (typeof v !== "number" || !Number.isFinite(v)) throw new CdpError({ detail: `${where} must be a number` });
  return v;
}

function opt(o: object, at: { k: string; where: string }): number | undefined {
  const { k, where } = at;
  const v: unknown = Reflect.get(o, k);
  return v === undefined ? undefined : num(v, `${where}.${k}`);
}

function label(o: object): { label?: string } {
  const l: unknown = Reflect.get(o, "label");
  return typeof l === "string" ? { label: l } : {};
}

function timing(o: object, where: string): { every?: number; ms: number } {
  const every = opt(o, { k: "every", where });
  return { ms: num(Reflect.get(o, "ms"), `${where}.ms`), ...(every === undefined ? {} : { every }) };
}

function parseStep(o: unknown, i: number): Step {
  const where = `step ${String(i + 1)}`;
  if (typeof o !== "object" || o === null) throw new CdpError({ detail: `${where} must be an object` });
  const kind: unknown = Reflect.get(o, "do");
  // MIGRATION-HINT
  if (kind === "trigger") throw new CdpError({ detail: `${where}: "trigger" was renamed to "press"` });
  if (typeof kind !== "string" || !KINDS.has(kind)) throw new CdpError({ detail: `${where}: "do" must be one of ${[...KINDS].join(", ")}` });
  const g = (k: string): unknown => Reflect.get(o, k);
  const ms = opt(o, { k: "ms", where });
  const msPart = ms === undefined ? {} : { ms };
  switch (kind) {
    case "idle":
      return { do: "idle", ms: num(g("ms"), `${where}.ms`), ...label(o) };
    case "wheel":
      return { do: "wheel", at: point(g("at"), `${where}.at`), dx: num(g("dx") ?? 0, `${where}.dx`), dy: num(g("dy") ?? 0, `${where}.dy`), ...timing(o, where), ...label(o) };
    case "pinch":
      return { do: "pinch", at: point(g("at"), `${where}.at`), scale: num(g("scale"), `${where}.scale`), ...timing(o, where), ...label(o) };
    case "drag":
      return { do: "drag", from: point(g("from"), `${where}.from`), to: point(g("to"), `${where}.to`), ...timing(o, where), ...label(o) };
    case "click":
      return { do: "click", at: point(g("at"), `${where}.at`), ...msPart, ...label(o) };
    case "press":
      return { do: "press", name: String(g("name")), ...msPart, ...label(o) };
    default: {
      const values: unknown = g("values") ?? [g("value")];
      if (!Array.isArray(values) || values.some((v) => !["number", "boolean", "string"].includes(typeof v))) throw new CdpError({ detail: `${where}: "values" must be a list of numbers, booleans or strings` });
      const every = opt(o, { k: "every", where });
      return { do: "param", name: String(g("name")), values: values.filter((v): v is number | boolean | string => typeof v !== "object"), ...msPart, ...(every === undefined ? {} : { every }), ...label(o) };
    }
  }
}

/** A step whose times and scale can be played: `ms` at least 0, `every` and `scale` above 0. */
function checked(s: Step, i: number): Step {
  const where = `step ${String(i + 1)}`;
  if ((s.ms ?? 0) < 0) throw new CdpError({ detail: `${where}.ms must be at least 0` });
  if ("every" in s && (s.every ?? 1) <= 0) throw new CdpError({ detail: `${where}.every must be above 0 ms` });
  if (s.do === "pinch" && s.scale <= 0) throw new CdpError({ detail: `${where}.scale must be above 0` });
  return s;
}

export function readScript(path: string): PerfScript {
  const raw: unknown = JSON.parse(readFileSync(path, "utf8"));
  const steps: unknown = Array.isArray(raw) ? raw : typeof raw === "object" && raw !== null ? Reflect.get(raw, "steps") : undefined;
  if (!Array.isArray(steps) || steps.length === 0) throw new CdpError({ detail: `${path}: expected a list of steps, or { "steps": [...] }` });
  return { steps: steps.map((s: unknown, i) => checked(parseStep(s, i), i)) };
}

/** The default script for a canvas of `size` that takes `gestures` (the figure's `gestures.use`). */
export function defaultScript(a: { size: { width: number; height: number }; gestures: readonly string[] }): PerfScript {
  const { width: w, height: h } = a.size;
  const c: Point = [w / 2, h / 2];
  const steps: Step[] = [{ do: "idle", ms: 1000, label: "idle" }];
  if (a.gestures.includes("pinch")) steps.push({ do: "pinch", at: c, scale: 2, ms: 600, label: "pinch in" }, { do: "idle", ms: 500, label: "settle" });
  if (a.gestures.includes("wheel")) steps.push({ do: "wheel", at: c, dx: w * 0.4, dy: h * 0.3, ms: 1500, label: "wheel pan" }, { do: "wheel", at: c, dx: -w * 0.4, dy: -h * 0.3, ms: 1500, label: "wheel pan back" });
  steps.push({ do: "drag", from: [w * 0.6, h * 0.6], to: [w * 0.4, h * 0.4], ms: 800, label: "drag" }, { do: "idle", ms: 500, label: "idle after" });
  if (a.gestures.includes("pinch")) steps.push({ do: "pinch", at: c, scale: 0.5, ms: 600, label: "pinch out" }, { do: "idle", ms: 500, label: "settle out" });
  return { steps };
}

/** A step's label, or its kind and number. */
export function stepLabel(s: Step, i: number): string {
  return s.label ?? `${String(i + 1)} ${s.do}`;
}
