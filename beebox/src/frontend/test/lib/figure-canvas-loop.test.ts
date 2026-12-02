// # canvas-loop figure harness
//
// FigureMount hands a canvas-loop sketch a `mountSketch` that warns about
// card/module param drift and reports learner activity (plan
// plan:figure-check, Track C). The activity
// detail is an allowlist: declared param values, handled names and the named
// drawing a handled pointer input landed on, capped at 200 characters; never
// coordinates, raw keys or model state.

// First, and bare: a happy-dom window, so the fake mount is a real element.
import "../helpers/dom-globals.js";
import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { NoGpuAdapterError, NoWebGpuError, RemovedCallError, SketchMountError, type EmittedEvent, type MountedSketch, type MountSketchOptions } from "@ianbicking/canvas-loop/browser";
import { figureNotice, moduleStills, wrapCanvasLoopLib } from "../../src/lib/figure-canvas-loop.js";
import { apiRawFileUrl } from "../../src/api-core.js";

/** A stand-in canvas-loop namespace that records each `mountSketch` call's options. */
/** The host's error handler, for the tests that raise no error. */
const onError = (_error: unknown): void => {};

function fakeLib() {
  const calls: MountSketchOptions[] = [];
  const handle: MountedSketch = Object.assign(() => {}, { setParam: () => {}, trigger: () => {}, dispose: () => {} });
  return { calls, lib: { mountSketch: (_mount: HTMLElement, opts: MountSketchOptions) => { calls.push(opts); return handle; } } };
}

const mount = document.createElement("div");

function captureWarnings(t: Test): string[] {
  const warnings: string[] = [];
  const original = console.warn;
  console.warn = (...args: unknown[]) => { warnings.push(args.map(String).join(" ")); };
  t.teardown(() => { console.warn = original; });
  return warnings;
}

// Card types map string→select, number→number, boolean→boolean. A param whose
// type cannot map warns once per mount wrapper. A param the module lacks is
// quiet: the factory may read it from figure.params (bbx figure run names it).
void test("card params the module declares with another type warn once each; undeclared ones are quiet", async (t) => {
  const warnings = captureWarnings(t);
  const { lib } = fakeLib();
  const wrapped = wrapCanvasLoopLib(lib, { onError, declared: [
    { name: "mode", type: "string" },
    { name: "formula", type: "string" },
    { name: "mass", type: "number" },
    { name: "tare", type: "boolean" },
    { name: "ghost", type: "number" },
  ] });
  const module = { params: { mode: { type: "select" }, formula: { type: "text" }, mass: { type: "number" }, tare: { type: "trigger" } } };
  wrapped.mountSketch(mount, { module });
  wrapped.mountSketch(mount, { module });
  t.check(warnings, [
    "figure params: card param \"tare\" is boolean, but the module declares it trigger (card string→select or text, number→number, boolean→boolean)",
  ]);
});

// The sketch's own onEvent runs first, then the report. A param event reports
// its value (it carries no handled names); a pointer event reports only the
// names the sketch handled, and an unhandled one reports nothing.
void test("activity reports params and handled names after the sketch's onEvent", async (t) => {
  const log: string[] = [];
  const { calls, lib } = fakeLib();
  const wrapped = wrapCanvasLoopLib(lib, { onError, declared: [], report: (kind, detail) => { log.push(`report ${kind}: ${detail ?? ""}`); } });
  wrapped.mountSketch(mount, { module: {}, onEvent: (event) => { log.push(`sketch ${event.type}`); } });
  const events: EmittedEvent[] = [
    { frame: 1, type: "param", name: "mass", value: 2.5 },
    { frame: 2, type: "mousedown", x: 40, y: 12, handled: ["tare button", "pan"], changed: true },
    { frame: 3, type: "keydown", key: "q", handled: [], changed: false },
    { frame: 4, type: "mousemove", x: 41, y: 12 },
  ];
  for (const event of events) calls[0]?.onEvent?.(event);
  t.check(log, [
    "sketch param",
    "report explored: set mass = 2.5",
    "sketch mousedown",
    "report explored: pressed tare button, pan",
    "sketch keydown",
    "sketch mousemove",
  ]);
});

// A handled pointer input names the innermost drawing it landed on; an
// unhandled one stays silent even with a target, and no target adds nothing.
void test("a handled pointer input adds the named drawing it landed on", async (t) => {
  const details: string[] = [];
  const { calls, lib } = fakeLib();
  const wrapped = wrapCanvasLoopLib(lib, { onError, declared: [], report: (_kind, detail) => { details.push(detail ?? ""); } });
  wrapped.mountSketch(mount, { module: {} });
  calls[0]?.onEvent?.({ frame: 1, type: "mousedown", x: 180, y: 216, handled: ["add-weight"], changed: true, targets: ["pan-left"] });
  calls[0]?.onEvent?.({ frame: 2, type: "mousedown", x: 170, y: 200, handled: ["remove-weight"], changed: true, targets: ["weight-2", "pan-left"] });
  calls[0]?.onEvent?.({ frame: 3, type: "mousedown", x: 10, y: 10, handled: [], changed: false, targets: ["pan-right"] });
  calls[0]?.onEvent?.({ frame: 4, type: "mousedown", x: 10, y: 10, handled: ["reset"], changed: true, targets: [] });
  t.check(details, ["pressed add-weight on pan-left", "pressed remove-weight on weight-2", "pressed reset"]);
});

// 200 characters is the plan's cap: 199 kept plus an ellipsis.
void test("a long detail is capped at 200 characters", async (t) => {
  const details: string[] = [];
  const { calls, lib } = fakeLib();
  const wrapped = wrapCanvasLoopLib(lib, { onError, declared: [], report: (_kind, detail) => { details.push(detail ?? ""); } });
  wrapped.mountSketch(mount, { module: {} });
  calls[0]?.onEvent?.({ frame: 1, type: "trigger", name: "x", handled: ["n".repeat(300)] });
  t.check(details, [`pressed ${"n".repeat(191)}…`]);
});

// The sketch's `activity(model)` value rides along as the third argument.
// Events with nothing handled report nothing.
void test("reports carry the sketch's activity", async (t) => {
  const reported: unknown[][] = [];
  const { calls, lib } = fakeLib();
  const wrapped = wrapCanvasLoopLib(lib, { onError, declared: [], report: (...args) => { reported.push(args); } });
  wrapped.mountSketch(mount, { module: {} });
  calls[0]?.onEvent?.({ frame: 1, type: "mousedown", x: 4, y: 5, handled: ["add H"], changed: true, activity: { molecules: ["H2"] } });
  calls[0]?.onEvent?.({ frame: 2, type: "mousemove", x: 4, y: 6 });
  calls[0]?.onEvent?.({ frame: 3, type: "param", name: "mass", value: 2 });
  t.check(reported, [
    ["explored", "pressed add H", { molecules: ["H2"] }],
    ["explored", "set mass = 2", undefined],
  ]);
});

// A mount failure goes to the card first, then to the sketch's own onError,
// each in its own try: a sketch callback that throws cannot keep the error
// from the card, and its throw is logged.
void test("a mount error reaches the host first, even when the sketch's onError throws", async (t) => {
  const log: string[] = [];
  const logged: unknown[][] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => { logged.push(args); };
  t.teardown(() => { console.error = original; });
  const { calls, lib } = fakeLib();
  const wrapped = wrapCanvasLoopLib(lib, { declared: [], onError: (error) => { log.push(`host ${String(error)}`); } });
  const thrown = new SketchMountError({ detail: "sketch handler broke" });
  wrapped.mountSketch(mount, { module: {}, onError: (error) => { log.push(`sketch ${String(error)}`); throw thrown; } });
  calls[0]?.onError?.("no webgpu");
  t.check({ log, logged }, { log: ["host no webgpu", "sketch no webgpu"], logged: [["figure sketch onError threw", thrown]] });
});

// A sketch with no onError of its own: the host still hears the error.
void test("a mount error reaches the host when the sketch has no onError", async (t) => {
  const heard: unknown[] = [];
  const { calls, lib } = fakeLib();
  wrapCanvasLoopLib(lib, { declared: [], onError: (error) => { heard.push(error); } }).mountSketch(mount, { module: {} });
  calls[0]?.onError?.("lost");
  t.check(heard, ["lost"]);
});

// canvas-loop's own error classes. The card matches them by name, since they
// arrive from a lazily loaded chunk. The notice kinds: a removed call is `outdated` with its replacement line;
// no WebGPU and no adapter each have their own kind; anything else, and a
// compile error string from the module route, is `error`.
void test("figureNotice picks the notice by the error's name", async (t) => {
  t.check([
    figureNotice(new RemovedCallError({ call: "v.cache", replacement: "use v.picture" })),
    figureNotice(new NoWebGpuError()),
    figureNotice(new NoGpuAdapterError({ browser: true })),
    figureNotice(new SketchMountError({ detail: "module must be a TEA sketch module object" })),
    figureNotice("Build failed with 1 error"),
  ], [
    { kind: "outdated", detail: "v.cache was removed: use v.picture" },
    { kind: "no-webgpu", detail: "no WebGPU: this browser has no navigator.gpu, so the figure cannot draw (canvas-loop figures need WebGPU)" },
    { kind: "no-adapter", detail: "no GPU adapter: the browser has WebGPU but gave no adapter, so the figure cannot draw. Possible causes: the GPU is blocked for this browser or site, or unavailable" },
    { kind: "error", detail: "mountSketch: module must be a TEA sketch module object" },
    { kind: "error", detail: "Build failed with 1 error" },
  ]);
});

// Sketch code never holds the page's GPU device: `inspect` would hand it over
// and `gpu` would replace where it comes from, so the wrapper drops both.
void test("the wrapper drops the options that reach the GPU device", async (t) => {
  const { calls, lib } = fakeLib();
  const wrapped = wrapCanvasLoopLib(lib, { declared: [], onError });
  wrapped.mountSketch(mount, { module: {}, autoplay: false, inspect: () => {}, gpu: {} });
  t.check(Object.keys(calls[0] ?? {}).toSorted(), ["autoplay", "module", "onError"]);
});

// The dev build asks canvas-loop for cost warnings; otherwise the figure says nothing about cost.
void test("cost warnings are asked for only when the harness says so (the dev build)", async (t) => {
  const dev = fakeLib();
  wrapCanvasLoopLib(dev.lib, { declared: [], onError: () => {}, costWarnings: true }).mountSketch(mount, { module: {} });
  const published = fakeLib();
  wrapCanvasLoopLib(published.lib, { declared: [], onError: () => {} }).mountSketch(mount, { module: {} });
  t.check([dev.calls[0]?.costWarnings, published.calls[0]?.costWarnings], [true, undefined]);
});

// The sketch's named `keys` export is what the browser uses: the factory's
// module literal need not repeat it, one that disagrees is an error, and a
// card figure never engages on load (plan:canvas-loop-figure-keys).
void test("the named keys export reaches the mounted module; a disagreeing literal throws; engage is dropped", async (t) => {
  const { calls, lib } = fakeLib();
  const keys = { use: [" "], hint: "Hold Space" };
  const wrapped = wrapCanvasLoopLib(lib, { onError, declared: [], moduleKeys: keys });
  wrapped.mountSketch(mount, { module: { params: {} }, engage: "page" });
  wrapped.mountSketch(mount, { module: { params: {}, keys: { hint: "Hold Space", use: [" "] } } });
  t.check(calls.map((c) => [c.module, c.engage]), [[{ params: {}, keys }, undefined], [{ params: {}, keys }, undefined]]);
  await t.checkThrows(() => wrapped.mountSketch(mount, { module: { keys: { use: ["x"] } } }), "FigureKeysMismatchError");
  const plain = fakeLib();
  const unexported = wrapCanvasLoopLib(plain.lib, { onError, declared: [] });
  unexported.mountSketch(mount, { module: { params: {} } });
  t.check(plain.calls[0]?.module, { params: {} });
  // Keys only in the literal would reach the browser but not bbx figure run.
  await t.checkThrows(() => unexported.mountSketch(mount, { module: { keys: { use: [" "] } } }), "FigureKeysMismatchError: the module literal has keys but the sketch exports none: move them to export const keys, which bbx figure run reads");
});

// The named `gestures` export reaches the module the same way, and wheel and
// pinch inputs are not activity: a pan or zoom is a coordinate, one per wheel
// event (plan:canvas-loop-wheel-and-pinch).
void test("the named gestures export reaches the mounted module; a disagreeing literal throws; wheel and pinch report nothing", async (t) => {
  const { calls, lib } = fakeLib();
  const gestures = { use: ["wheel", "pinch"], hint: "Scroll to move" };
  const reports: string[] = [];
  const wrapped = wrapCanvasLoopLib(lib, { onError, declared: [], moduleGestures: gestures, report: (_kind, detail) => void reports.push(detail ?? "") });
  wrapped.mountSketch(mount, { module: { params: {}, gestures: { use: ["pinch", "wheel"], hint: "Scroll to move" } } });
  t.check(calls[0]?.module, { params: {}, gestures });
  await t.checkThrows(() => wrapped.mountSketch(mount, { module: { gestures: { use: ["pinch"] } } }), "FigureKeysMismatchError: the module literal's gestures differ from the sketch's gestures export: drop gestures from the literal, the export is enough");
  // A repeat the validator refuses is a difference, not the same declaration.
  await t.checkThrows(() => wrapped.mountSketch(mount, { module: { gestures: { use: ["wheel", "pinch", "wheel"], hint: "Scroll to move" } } }), "FigureKeysMismatchError");
  calls[0]?.onEvent?.({ frame: 1, type: "wheel", x: 4, y: 5, dx: 0, dy: 40, handled: ["pan"], changed: true, targets: ["park"] });
  calls[0]?.onEvent?.({ frame: 2, type: "pinch", x: 4, y: 5, scale: 1.2, handled: ["zoom"], changed: true, targets: [] });
  calls[0]?.onEvent?.({ frame: 3, type: "mousedown", x: 4, y: 5, handled: ["open"], changed: true, targets: ["park"] });
  t.check(reports, ["pressed open on park"]);
  const plain = fakeLib();
  await t.checkThrows(() => wrapCanvasLoopLib(plain.lib, { onError, declared: [] }).mountSketch(mount, { module: { gestures } }), "FigureKeysMismatchError: the module literal has gestures but the sketch exports none: move them to export const gestures, which bbx figure run reads");
});

// The sketch's `stills` export reaches the module, and the tile directories
// the box built for this module's code reach canvas-loop as `stillImages`; a
// module that declares stills with no images warns once, naming the command
// (plan:canvas-loop-tiles, Track 4). A sketch's own `stillImages` is dropped.
void test("the stills export and its built images reach the mount; unbuilt stills warn once", async (t) => {
  const warnings = captureWarnings(t);
  const stills = { ground: { width: 10, height: 10, draw: () => null } };
  const built = fakeLib();
  const images = { ground: { tiles: "/api/files/_tmp/figure-stills/abc/ground/" } };
  wrapCanvasLoopLib(built.lib, { onError, declared: [], moduleStills: { decl: stills, images, card: "Map.figure.card" } }).mountSketch(mount, { module: { params: {} }, stillImages: { ground: { tiles: "/elsewhere/" } } });
  t.check(built.calls.map((c) => [c.module, c.stillImages]), [[{ params: {}, stills }, images]]);
  const unbuilt = fakeLib();
  const wrapped = wrapCanvasLoopLib(unbuilt.lib, { onError, declared: [], moduleStills: { decl: stills, images: undefined, card: "Map.figure.card" } });
  wrapped.mountSketch(mount, { module: { params: {}, stills } });
  wrapped.mountSketch(mount, { module: { params: {} } });
  t.check(unbuilt.calls.map((c) => c.stillImages), [undefined, undefined]);
  t.check(warnings, ["figure Map.figure.card: stills not built for this code: run bbx figure stills Map.figure.card"]);
  // Stills hold functions: a literal is the export itself or it differs.
  await t.checkThrows(() => wrapped.mountSketch(mount, { module: { stills: { ...stills } } }), "FigureKeysMismatchError: the module literal's stills differ from the sketch's stills export: drop stills from the literal, the export is enough");
});

// The route's `"bbx:stills"` export names each built still's tile directory in
// the box; the page turns it into the box-scoped files URL, keeping the
// trailing slash, so canvas-loop's `<tiles><k>/<col>-<row>.webp` is the files
// route's URL for that tile (plan:canvas-loop-tiles-phase2.subplan, Track 3).
void test("a built still's tile directory becomes the files URL its nested tiles load from", async (t) => {
  const fp = "0123456789abcdef".repeat(4);
  const stills = { "ground-summer": { width: 960, height: 1960, draw: () => null } };
  const apiBase = "/canvas-brushes/test1/api";
  const read = moduleStills({ stills, "bbx:stills": { "ground-summer": `_tmp/figure-stills/${fp}/ground-summer/` } }, { apiBase, card: "_content/map/Map.figure.card" });
  const tiles = `${apiBase}/files/_tmp/figure-stills/${fp}/ground-summer/`;
  t.check(read, { decl: stills, images: { "ground-summer": { tiles } }, card: "_content/map/Map.figure.card" });
  t.check(`${read?.images?.["ground-summer"]?.tiles ?? ""}3/1-2.webp`, apiRawFileUrl(apiBase, `_tmp/figure-stills/${fp}/ground-summer/3/1-2.webp`));
  // No "bbx:stills" export: not built. No stills export: nothing.
  t.check(moduleStills({ stills }, { apiBase, card: "c" })?.images, undefined);
  t.check(moduleStills({}, { apiBase, card: "c" }), undefined);
});
