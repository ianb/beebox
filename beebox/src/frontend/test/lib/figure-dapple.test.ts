// # dapple figure harness
//
// FigureMount hands a dapple figure's factory a `mountFigure` that mounts the
// entry's own named exports with the figure's manifest, warns about
// card/figure param drift and reports learner activity (plan
// plan:figure-check, Track C; plan:dapple-december-migration). The activity
// detail is an allowlist: declared param values, handled names and the named
// drawing a handled pointer input landed on, capped at 200 characters; never
// coordinates, raw keys or model state.

// First, and bare: a happy-dom window, so the fake mount is a real element.
import "../helpers/dom-globals.js";
import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { NoGpuAdapterError, NoWebGpuError, SketchMountError, type EmittedEvent, type MountFigureOptions, type MountHandle } from "@ianb/dapple/browser";
import { figureNotice, wrapDappleLib } from "../../src/lib/figure-dapple.js";

/** The host's error handler, for the tests that raise no error. */
const onError = (_error: unknown): void => {};

/** A stand-in dapple namespace that records each `mountFigure` call's options. */
function fakeLib() {
  const calls: MountFigureOptions[] = [];
  const handle: MountHandle = Object.assign(() => {}, {
    accepts: { time: "none" as const }, nextWake: undefined, asleepUntil: undefined, clockExpiresAt: undefined, atRest: false, suspended: true,
    setParam: () => {}, press: () => {}, dispose: () => {},
    paused: true, setPaused: () => {}, tick: 0, furthestTick: 0, seed: undefined, params: {}, restart: () => {}, seek: () => {}, recording: () => ({ seed: 0, tick: 0, at: 0, exact: true, params: {}, inputs: [] }), pointAt: () => ({ x: 0, y: 0, width: 0, height: 0, targets: [] }),
  });
  return { calls, lib: { mountFigure: (_mount: HTMLElement, opts: MountFigureOptions) => { calls.push(opts); return handle; } } };
}

const mount = document.createElement("div");

function captureWarnings(t: Test): string[] {
  const warnings: string[] = [];
  const original = console.warn;
  console.warn = (...args: unknown[]) => { warnings.push(args.map(String).join(" ")); };
  t.teardown(() => { console.warn = original; });
  return warnings;
}

// The headless run (`bbx figure run`) loads the entry's named exports, so a
// factory that passes no `module` mounts the same ones, `wake` included. A
// factory that builds its figure from the embed link (here a size from a
// param) passes its own module, and that is what mounts
// (plan:dapple-december-migration, Track 2).
void test("the entry's named exports are mounted unless the factory passes its own module", async (t) => {
  const draw = () => null;
  const wake = () => "never";
  const entry = { accepts: { time: "request" }, size: { width: 60, height: 40 }, draw, wake, default: () => {} };
  const plain = fakeLib();
  wrapDappleLib(plain.lib, { onError, declared: [], module: entry }).mountFigure(mount, {});
  t.check(plain.calls[0]?.module, entry);
  const built = fakeLib();
  const tall = { ...entry, size: { width: 60, height: 90 } };
  wrapDappleLib(built.lib, { onError, declared: [], module: entry }).mountFigure(mount, { module: tall });
  t.check(built.calls[0]?.module, tall);
});

// dapple picks the renderer (SVG for a figure without time, the GPU for a
// timed one) unless the figure's manifest names one in `renderers.preferred`:
// that is how a figure whose effects SVG cannot draw asks for the GPU. The
// manifest itself reaches the mount. The factory supplies neither.
void test("the renderer is dapple's choice unless the manifest prefers one; the host's manifest replaces the factory's", async (t) => {
  const plain = fakeLib();
  wrapDappleLib(plain.lib, { onError, declared: [], module: {} }).mountFigure(mount, { renderer: "svg", manifest: { description: "from the factory" } });
  const preferring = fakeLib();
  const manifest = { description: "A seed tray.", renderers: { preferred: "svg" as const } };
  wrapDappleLib(preferring.lib, { onError, declared: [], module: {}, manifest }).mountFigure(mount, { renderer: "gpu" });
  t.check([plain.calls[0], preferring.calls[0]].map((c) => ({ renderer: c?.renderer, manifest: c?.manifest })), [
    { renderer: undefined, manifest: undefined },
    { renderer: "svg", manifest },
  ]);
  const gpu = fakeLib();
  wrapDappleLib(gpu.lib, { onError, declared: [], module: {}, manifest: { renderers: { preferred: "gpu" } } }).mountFigure(mount, {});
  t.check(gpu.calls[0]?.renderer, "gpu");
});

// Card types map string→select, number→number, boolean→boolean. A param whose
// type cannot map warns once per mount wrapper. A param the figure lacks is
// quiet: the factory may read it from figure.params (bbx figure run names it).
// The figure's params are its `accepts.params`.
void test("card params the figure declares with another type warn once each; undeclared ones are quiet", async (t) => {
  const warnings = captureWarnings(t);
  const { lib } = fakeLib();
  const module = { accepts: { params: { mode: { type: "select" }, formula: { type: "text" }, mass: { type: "number" }, tare: { type: "button" } } } };
  const wrapped = wrapDappleLib(lib, { onError, module, declared: [
    { name: "mode", type: "string" },
    { name: "formula", type: "string" },
    { name: "mass", type: "number" },
    { name: "tare", type: "boolean" },
    { name: "ghost", type: "number" },
  ] });
  wrapped.mountFigure(mount, {});
  wrapped.mountFigure(mount, {});
  t.check(warnings, [
    "figure params: card param \"tare\" is boolean, but the figure declares it button (card string→select or text, number→number, boolean→boolean)",
  ]);
});

// The figure's own onEvent runs first, then the report. A param input reports
// its value (it carries no handled names); a pointer input reports only the
// names the figure handled, and an unhandled one reports nothing.
void test("activity reports params and handled names after the figure's onEvent", async (t) => {
  const log: string[] = [];
  const { calls, lib } = fakeLib();
  const wrapped = wrapDappleLib(lib, { onError, declared: [], module: {}, report: (kind, detail) => { log.push(`report ${kind}: ${detail ?? ""}`); } });
  wrapped.mountFigure(mount, { onEvent: (event) => { log.push(`figure ${event.type}`); } });
  const events: EmittedEvent[] = [
    { tick: 1, type: "param", name: "mass", value: 2.5 },
    { tick: 2, type: "mousedown", x: 40, y: 12, handled: ["tare button", "pan"], changed: true },
    { tick: 3, type: "keydown", key: "q", handled: [], changed: false },
    { tick: 4, type: "mousemove", x: 41, y: 12 },
  ];
  for (const event of events) calls[0]?.onEvent?.(event);
  t.check(log, [
    "figure param",
    "report explored: set mass = 2.5",
    "figure mousedown",
    "report explored: pressed tare button, pan",
    "figure keydown",
    "figure mousemove",
  ]);
});

// A handled pointer input names the innermost drawing it landed on; an
// unhandled one stays silent even with a target, and no target adds nothing.
void test("a handled pointer input adds the named drawing it landed on", async (t) => {
  const details: string[] = [];
  const { calls, lib } = fakeLib();
  const wrapped = wrapDappleLib(lib, { onError, declared: [], module: {}, report: (_kind, detail) => { details.push(detail ?? ""); } });
  wrapped.mountFigure(mount, {});
  calls[0]?.onEvent?.({ tick: 1, type: "mousedown", x: 180, y: 216, handled: ["add-weight"], changed: true, targets: ["pan-left"] });
  calls[0]?.onEvent?.({ tick: 2, type: "mousedown", x: 170, y: 200, handled: ["remove-weight"], changed: true, targets: ["weight-2", "pan-left"] });
  calls[0]?.onEvent?.({ tick: 3, type: "mousedown", x: 10, y: 10, handled: [], changed: false, targets: ["pan-right"] });
  calls[0]?.onEvent?.({ tick: 4, type: "mousedown", x: 10, y: 10, handled: ["reset"], changed: true, targets: [] });
  t.check(details, ["pressed add-weight on pan-left", "pressed remove-weight on weight-2", "pressed reset"]);
});

// 200 characters is the plan's cap: 199 kept plus an ellipsis.
void test("a long detail is capped at 200 characters", async (t) => {
  const details: string[] = [];
  const { calls, lib } = fakeLib();
  const wrapped = wrapDappleLib(lib, { onError, declared: [], module: {}, report: (_kind, detail) => { details.push(detail ?? ""); } });
  wrapped.mountFigure(mount, {});
  calls[0]?.onEvent?.({ tick: 1, type: "button", name: "x", handled: ["n".repeat(300)] });
  t.check(details, [`pressed ${"n".repeat(191)}…`]);
});

// The figure's `summary(model)` value rides along as the third argument.
// Inputs with nothing handled report nothing.
void test("reports carry the figure's summary", async (t) => {
  const reported: unknown[][] = [];
  const { calls, lib } = fakeLib();
  const wrapped = wrapDappleLib(lib, { onError, declared: [], module: {}, report: (...args) => { reported.push(args); } });
  wrapped.mountFigure(mount, {});
  calls[0]?.onEvent?.({ tick: 1, type: "mousedown", x: 4, y: 5, handled: ["add H"], changed: true, summary: { molecules: ["H2"] } });
  calls[0]?.onEvent?.({ tick: 2, type: "mousemove", x: 4, y: 6 });
  calls[0]?.onEvent?.({ tick: 3, type: "param", name: "mass", value: 2 });
  t.check(reported, [
    ["explored", "pressed add H", { molecules: ["H2"] }],
    ["explored", "set mass = 2", undefined],
  ]);
});

// Wheel and pinch inputs are not activity: a pan or zoom is a coordinate, one
// per wheel event (plan:dapple-wheel-and-pinch).
void test("wheel and pinch inputs report nothing", async (t) => {
  const reports: string[] = [];
  const { calls, lib } = fakeLib();
  wrapDappleLib(lib, { onError, declared: [], module: {}, report: (_kind, detail) => void reports.push(detail ?? "") }).mountFigure(mount, {});
  calls[0]?.onEvent?.({ tick: 1, type: "wheel", x: 4, y: 5, dx: 0, dy: 40, handled: ["pan"], changed: true, targets: ["park"] });
  calls[0]?.onEvent?.({ tick: 2, type: "pinch", x: 4, y: 5, scale: 1.2, handled: ["zoom"], changed: true, targets: [] });
  calls[0]?.onEvent?.({ tick: 3, type: "mousedown", x: 4, y: 5, handled: ["open"], changed: true, targets: ["park"] });
  t.check(reports, ["pressed open on park"]);
});

// After a seek back, dapple plays recorded inputs again and marks each
// `replayed`; the learner did not make them now, so the card does not report
// them. The figure's own onEvent still hears them.
void test("replayed inputs report nothing", async (t) => {
  const reports: string[] = [];
  const heard: number[] = [];
  const { calls, lib } = fakeLib();
  wrapDappleLib(lib, { onError, declared: [], module: {}, report: (_kind, detail) => void reports.push(detail ?? "") }).mountFigure(mount, { onEvent: (event) => void heard.push(event.tick) });
  calls[0]?.onEvent?.({ tick: 1, type: "param", name: "mass", value: 2 });
  calls[0]?.onEvent?.({ tick: 1, type: "param", name: "mass", value: 2, replayed: true });
  calls[0]?.onEvent?.({ tick: 3, type: "mousedown", x: 4, y: 5, handled: ["open"], changed: true, targets: ["park"], replayed: true });
  t.check({ reports, heard }, { reports: ["set mass = 2"], heard: [1, 1, 3] });
});

// A mount failure goes to the card first, then to the figure's own onError,
// each in its own try: a figure callback that throws cannot keep the error
// from the card, and its throw is logged.
void test("a mount error reaches the host first, even when the figure's onError throws", async (t) => {
  const log: string[] = [];
  const logged: unknown[][] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => { logged.push(args); };
  t.teardown(() => { console.error = original; });
  const { calls, lib } = fakeLib();
  const wrapped = wrapDappleLib(lib, { declared: [], module: {}, onError: (error) => { log.push(`host ${String(error)}`); } });
  const thrown = new SketchMountError({ detail: "figure handler broke" });
  wrapped.mountFigure(mount, { onError: (error) => { log.push(`figure ${String(error)}`); throw thrown; } });
  calls[0]?.onError?.("no webgpu");
  t.check({ log, logged }, { log: ["host no webgpu", "figure no webgpu"], logged: [["figure onError threw", thrown]] });
});

// A figure with no onError of its own: the host still hears the error.
void test("a mount error reaches the host when the figure has no onError", async (t) => {
  const heard: unknown[] = [];
  const { calls, lib } = fakeLib();
  wrapDappleLib(lib, { declared: [], module: {}, onError: (error) => { heard.push(error); } }).mountFigure(mount, {});
  calls[0]?.onError?.("lost");
  t.check(heard, ["lost"]);
});

// dapple's own error classes. The card matches them by name, since they
// arrive from a lazily loaded chunk. The notice kinds: no WebGPU and no
// adapter each have their own kind; anything else, and a compile error
// string from the module route, is `error`.
void test("figureNotice picks the notice by the error's name", async (t) => {
  t.check([
    figureNotice(new NoWebGpuError()),
    figureNotice(new NoGpuAdapterError({ browser: true })),
    figureNotice(new SketchMountError({ detail: "module must be a TEA figure module object with a draw export" })),
    figureNotice("Build failed with 1 error"),
  ], [
    { kind: "no-webgpu", detail: "no WebGPU: this browser has no navigator.gpu, so the figure cannot draw (dapple figures need WebGPU)" },
    { kind: "no-adapter", detail: "no GPU adapter: the browser has WebGPU but gave no adapter, so the figure cannot draw. Possible causes: the GPU is blocked for this browser or site, or unavailable" },
    { kind: "error", detail: "mountFigure: module must be a TEA figure module object with a draw export" },
    { kind: "error", detail: "Build failed with 1 error" },
  ]);
});

// Figure code never holds the page's GPU device: `inspect` would hand it over
// and `gpu` would replace where it comes from, so the wrapper drops both; and
// a card figure never engages on load, so `engage` goes too
// (plan:dapple-figure-keys). The rest of the factory's options pass.
void test("the wrapper drops the options that reach the GPU device or engage on load, and passes the rest", async (t) => {
  const { calls, lib } = fakeLib();
  const wrapped = wrapDappleLib(lib, { declared: [], module: {}, onError });
  wrapped.mountFigure(mount, { autoplay: false, reducedMotion: true, today: "2026-12-14", inspect: () => {}, gpu: {}, engage: "page" });
  t.check(Object.keys(calls[0] ?? {}).toSorted(), ["autoplay", "module", "onError", "reducedMotion", "today"]);
});

// The dev build asks dapple for cost warnings; otherwise the figure says nothing about cost.
void test("cost warnings are asked for only when the harness says so (the dev build)", async (t) => {
  const dev = fakeLib();
  wrapDappleLib(dev.lib, { declared: [], module: {}, onError: () => {}, costWarnings: true }).mountFigure(mount, {});
  const published = fakeLib();
  wrapDappleLib(published.lib, { declared: [], module: {}, onError: () => {} }).mountFigure(mount, {});
  t.check([dev.calls[0]?.costWarnings, published.calls[0]?.costWarnings], [true, undefined]);
});
