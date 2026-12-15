// `d.symbol` and `d.pixels` (draft section 5): find or record the version
// for the current values. In testing mode an asked-for version is recorded
// again and compared when its audit is due (`SymbolTable.auditDue`), and a
// difference warns, telling a stale capture (the
// body reads a value not in deps) from two drawings sharing a key. A key that
// records a new version in every frame for over half a second, whose versions
// are not asked for again, warns.
import { SketchUsageError } from "../../core/errors.js";
import type { DecodedImages } from "../images/preload.js";
import { SYMBOLS, RemovedCallError } from "../errors.js";
import type { RegionLayer } from "../../core/regions.js";
import type { DrawingSymbolOptions } from "../../core/tea.js";
import { versionName } from "../outline/describe.js";
import type { PaperSettings, SymbolVersion, PixelsVersion, SceneNode } from "../nodes.js";
import { SymbolHandle, REUSE_WINDOW, checkSymbolOptions, copyDeps, firstDifference, sameData } from "./symbols.js";
import { DEFAULT_PAPER } from "../nodes.js";
import { resolvePaper } from "./brush-style.js";
import { inkBox } from "../bounds.js";
import type { SymbolTable } from "./symbols.js";

/** What the recorder lends a symbol call. */
export interface SymbolScope {
  readonly table: SymbolTable;
  readonly audit: boolean;
  readonly frame: object;
  /** Record a body in the symbol's own coordinates, box and paper; `again` for a testing-mode re-record of a kept version. */
  readonly recordBody: (name: string, a: { size: { width: number; height: number } | undefined; paper: PaperSettings; body: () => unknown; again: boolean }) => readonly SceneNode[];
  readonly warn: (once: string, message: string) => void;
  /** A new version was recorded, taking `ms`. */
  readonly recorded: (key: string, ms: number) => void;
}

type Version = SymbolVersion | PixelsVersion;

/** The clock, kept at load: a headless run's determinism guard refuses `performance.now` while the figure runs, and timing a body is the runtime's business. */
const clock = performance.now.bind(performance);
type Fill = (image: { data: Uint8ClampedArray; width: number; height: number }) => void;

const depsText = (v: Version): string => (v.deps === undefined ? "no deps" : `deps ${JSON.stringify(v.deps)}`);

function added(s: SymbolScope, version: Version): SymbolHandle {
  const run = s.table.add(version);
  if (run !== undefined) {
    s.warn(`every ${version.key}`, `${version.kind} "${version.key}" recorded a new version in each of the last ${run} draws (now ${depsText(version)}, ${version.width}×${version.height}), and the versions from ${REUSE_WINDOW} draws ago were not asked for again: its deps or size change every draw, so each new version is used once; keep per-draw values out of the ${version.kind} and apply them with d.group, d.use or a drawing beside it (docs/draw-symbols.md#using-a-symbol)`);
  }
  return new SymbolHandle(version, s.frame);
}

function warnStale(s: SymbolScope, a: { name: string; version: Version; diff: string }): void {
  const deps = depsText(a.version);
  const shared = s.table.madeThisFrame(a.version);
  const why = shared
    ? `was asked for twice this draw with the same key and ${deps} and drew differently: two drawings share the key, or the body reads a value (such as a loop variable) that is not in deps`
    : `drew differently from its kept version with the same key and ${deps}: the body reads a value (a model field, a param, the tick) that is not in deps, so the kept version is stale`;
  s.warn(`${shared ? "shared" : "stale"} ${a.version.key}`, `${a.name} ${why}; first difference at ${a.diff}. Use distinct keys or add changing inputs to deps. (docs/draw-symbols.md#using-a-symbol)`);
}

/** A self-sizing symbol's box: around everything its drawing paints (`inkBox`), out to whole logical pixels; empty at the origin when it paints nothing. */
function selfSize(children: readonly SceneNode[]): { x: number; y: number; width: number; height: number } {
  const box = inkBox(children);
  if (box === null) return { x: 0, y: 0, width: 0, height: 0 };
  const x = Math.floor(box.x0);
  const y = Math.floor(box.y0);
  return { x, y, width: Math.ceil(box.x1) - x, height: Math.ceil(box.y1) - y };
}

/** Each recorder owns its layer names. One declaration can be placed repeatedly. */
export function regionLayers(scope: () => SymbolScope): RegionLayer {
  const layers = new Map<string, object>();
  return ({ key, declaration, hazard }) => {
    const s = scope();
    const known = layers.get(key);
    if (known !== undefined && known !== declaration) throw new SketchUsageError({ detail: `regions "${key}" declared twice. Give each layer a unique key and build it once outside draw.` });
    layers.set(key, declaration);
    if (hazard && s.audit) s.warn(`batch ${key}`, `regions "${key}": maxSpan groups regions into one symbol. Omit maxSpan for individual opacity, blending, erase or padded hits. (docs/regions.md#checks)`);
    return ({ kind, deps }, body) => recordSymbol(s, { options: { key: `${kind}:${key}`, deps }, body, region: true });
  };
}

/** Public calls cannot stand in for an internal symbol in the version table. */
function checkPublicKey(key: string, call: "symbol" | "pixels"): void {
  if (key.startsWith("regions:") || key.startsWith("detail:")) throw new SketchUsageError({ detail: `${call} key ${JSON.stringify(key)}: regions reserves "regions:" and "detail:". Give it another key.` });
}

export function recordSymbol(s: SymbolScope, a: { options: DrawingSymbolOptions; body: () => unknown; region?: true }): SymbolHandle {
  const { key, size } = checkSymbolOptions(a.options, "symbol");
  if (a.region !== true) checkPublicKey(key, "symbol");
  const deps = copyDeps(a.options.deps, key);
  const paper = a.options.paper === undefined ? DEFAULT_PAPER : resolvePaper(a.options.paper);
  const found = s.table.find({ kind: "symbol", key, size, deps, paper });
  if (found !== undefined && !(s.audit && s.table.auditDue(found))) return new SymbolHandle(found, s.frame);
  const name = versionName({ kind: "symbol", key, deps });
  const t0 = clock();
  const children = s.recordBody(name, { size, paper, body: a.body, again: found !== undefined });
  if (found?.kind === "symbol") {
    const diff = firstDifference({ a: found.children, b: children }, name);
    if (diff !== undefined) warnStale(s, { name, version: found, diff });
    return new SymbolHandle(found, s.frame);
  }
  const box = size === undefined ? selfSize(children) : { x: 0, y: 0, ...size };
  s.recorded(key, clock() - t0);
  return added(s, { kind: "symbol", key, sized: size !== undefined, ...box, deps, paper, children });
}

export function recordPixels(s: SymbolScope, a: { options: DrawingSymbolOptions; fill: Fill }): SymbolHandle {
  const { key, size } = checkSymbolOptions(a.options, "pixels");
  checkPublicKey(key, "pixels");
  if (size === undefined) throw new SketchUsageError({ detail: `pixels "${key}": width and height are required` });
  const { width, height } = size;
  const deps = copyDeps(a.options.deps, key);
  const found = s.table.find({ kind: "pixels", key, size, deps });
  if (found !== undefined && !(s.audit && s.table.auditDue(found))) return new SymbolHandle(found, s.frame);
  const t0 = clock();
  const given = new Uint8ClampedArray(width * height * 4);
  const image = { data: given, width, height };
  a.fill(image);
  const name = versionName({ kind: "pixels", key, deps });
  if (image.data !== given) throw new SketchUsageError({ detail: `${name}: the fill replaced image.data; write into the array it is given (data[(y * width + x) * 4 + channel] = …), which holds ${width}×${height}×4 bytes` });
  const data = new Uint8Array(given);
  if (found !== undefined) {
    if (!sameData(found.kind === "pixels" ? found.data : undefined, data)) s.warn(`stale ${key}`, `${name} filled differently with the same deps: the fill reads a value that is not in deps. Include it in deps. (docs/draw-symbols.md#raw-pixels)`);
    return new SymbolHandle(found, s.frame);
  }
  if (s.audit && data.every((v, i) => i % 4 !== 3 || v === 0)) s.warn(`clear ${key}`, `${name}: the fill left every pixel transparent (alpha is every 4th byte, data[i + 3]; 255 is opaque). Set the alpha byte for visible pixels. (docs/draw-symbols.md#raw-pixels)`);
  s.recorded(key, clock() - t0);
  return added(s, { kind: "pixels", key, width, height, deps, data });
}

/**
 * `d.image(name)`: the decoded image the figure declared as `name`, in this
 * frame's DrawingSymbol. A name it did not declare lists those it did; a first
 * argument that is not a string is the removed draw-an-image call.
 */
export function recordImage(images: DecodedImages, a: { name: unknown; frame: object }): SymbolHandle {
  const { name } = a;
  // MIGRATION-HINT
  if (typeof name !== "string") throw new RemovedCallError({ call: "d.image(image, x, y)", replacement: `d.image(name) now takes the name of an image the sketch declares in \`export const images\` (dapple docs, draw-images); for a drawing kept as an image, ${SYMBOLS}` });
  const version = images.get(name);
  if (version !== undefined) return new SymbolHandle(version, a.frame);
  const declared = images.size === 0 ? 'the figure declares none (export const images = { photo } with import photo from "./photo.png"; dapple docs, draw-images)' : `the declared images are ${[...images.keys()].map((n) => `"${n}"`).join(", ")}`;
  throw new SketchUsageError({ detail: `d.image("${name}"): no image is declared with that name; ${declared}` });
}
