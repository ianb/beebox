import assert from "node:assert/strict";
import { existsSync, globSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { coerceModule } from "../../src/browser/coerce-module.js";
import { checkActions, InputGate, restrictDrawing } from "../../src/headless/input-gate.js";
import { parseTeaScript } from "../../src/headless/inputs-file.js";
import { registerSketchImports } from "../../src/headless/sketch-imports.js";
import { checkSvgMoment } from "../../src/headless/scene/svg-check.js";
import { figureManifest } from "../../src/headless/manifest.js";
import { checkSketchTypes } from "../../src/headless/sketch-types.js";
import { parseDeclaration, runtimeModule, toTeaModule } from "../../src/headless/tea-load.js";
import { teaRun } from "../../src/headless/tea-runtime/runner.js";
import type { TeaScriptInput } from "../../src/headless/tea-inputs.js";
import { teaRunOptions, tmpDir } from "../helpers.js";

const base = { init: () => 0, update: () => 0, draw: () => null };
const source = "export const init = () => 0, update = () => 0, draw = () => null;";
const dir = tmpDir();

function fixture(name: string, body: string): string {
  const file = join(dir, name + ".ts");
  writeFileSync(file, body);
  return file;
}

test("Omitting accepts declares a still, the declaration is a frozen copy and cannot mix sources", () => {
  assert.deepEqual(toTeaModule(base).accepts, { time: "none" });
  assert.deepEqual(coerceModule(base).accepts, { time: "none" });
  const keys = ["a"];
  const params = { color: { type: "select", options: ["red"], default: "red" } };
  const mod = toTeaModule({ ...base, accepts: { keys, params, wheel: true, hint: "try a" } });
  assert.equal(mod.inputVersion, 1);
  assert.equal(mod.accepts?.time, "none");
  keys.push("b");
  params.color.options.push("blue");
  assert.deepEqual(mod.keys, { use: ["a"], hint: "try a" });
  assert.deepEqual(mod.gestures, { use: ["wheel"] });
  assert.deepEqual(mod.params["color"], { ...params.color, options: ["red"] });
  assert.ok(Object.isFrozen(mod.accepts) && Object.isFrozen(mod.params["color"]));
  for (const name of ["keys", "params", "gestures", "hint", "hintCorner"]) {
    assert.throws(() => parseDeclaration({ accepts: {}, [name]: {} }), /move the/u);
  }
  for (const accepts of [undefined, null, [], new Date(), { seed: undefined }, { get time() { return "none"; } }]) {
    assert.throws(() => parseDeclaration({ accepts }), /accepts must be/u);
  }
});

test("MIGRATION-HINT the checker and loaders reject inputs and hold and name their replacements", async () => {
  const old = fixture("old", 'import type { InputsDecl } from "@ianb/dapple"; export const inputs = {} as const satisfies InputsDecl;' + source);
  const hold = fixture("hold", 'export const accepts = { pointer: ["hold", "hover"] } as const;' + source);
  const errors = await checkSketchTypes([old, hold]);
  const messages = (file: string) => errors.filter(e => e.file === file).map(e => e.message).join("\n");
  const rename = /inputs export was renamed to accepts/u;
  const pair = /replace "hold" with "down", "up"/u;
  assert.match(messages(old), rename);
  assert.match(messages(old), /InputsDecl was renamed to AcceptsDecl/u);
  assert.match(messages(hold), pair);
  const mixed = { ...base, inputs: {}, accepts: {} };
  for (const load of [toTeaModule, coerceModule, parseDeclaration]) {
    assert.throws(() => load(mixed), rename);
    assert.throws(() => load({ ...base, accepts: { pointer: ["hold"] } }), pair);
  }
  assert.throws(() => runtimeModule({ ...mixed, inputVersion: 1 }), rename);
});

test("stills need only draw, including settings, seed and motion without messages", async () => {
  const minimal = fixture("still", `
    import type { DrawTools, TeaModule } from "@ianb/dapple";
    export function draw(d: DrawTools) { return d.background("#fff"); }
    const still: TeaModule = { draw };
    const explicit: TeaModule = { accepts: {}, draw };
    // @ts-expect-error the default declaration cannot hide messages
    const hidden: TeaModule = { accepts: { time: "always" }, draw };
    // @ts-expect-error a non-undefined model needs init
    const missing: TeaModule<{}, number> = { draw };
    // @ts-expect-error declared messages need update
    const timed: TeaModule<{ time: "always" }> = { accepts: { time: "always" }, draw };
  `);
  const seeded = fixture("seeded", `
    import type { UpdateTools, DrawTools } from "@ianb/dapple";
    export const accepts = { seed: true, motion: true, time: "none" } as const;
    export const init = (u: UpdateTools<typeof accepts>) => u.reducedMotion ? 1 : u.random(1, 10);
    export const draw = (d: DrawTools, radius: number) => d.circle(10, 10, radius, { fill: "#fff" });
  `);
  const settings = fixture("settings", `
    import type { AcceptsDecl, ParamValues, DrawTools } from "@ianb/dapple";
    export const accepts = { params: { dark: { type: "boolean", default: true } } } as const satisfies AcceptsDecl;
    export const draw = (d: DrawTools, _model: undefined, p: ParamValues<typeof accepts.params>) => d.background(p.dark ? "#000" : "#fff");
  `);
  const stateless = fixture("stateless", `
    import type { Msg } from "@ianb/dapple";
    export const accepts = { keys: ["x"] } as const;
    export const update = (model: undefined, _msg: Msg<typeof accepts>) => model;
    export const draw = () => null;
  `);
  assert.deepEqual(await checkSketchTypes([minimal, seeded, settings, stateless]), []);
  for (const loader of [toTeaModule, coerceModule]) {
    const still = loader({ draw: base.draw });
    assert.equal(Reflect.apply(still.init, undefined, []), undefined);
    const init = () => 42;
    assert.equal(loader({ init, draw: base.draw, accepts: { seed: true, motion: true } }).init, init);
    for (const name of ["init", "update"]) assert.throws(() => loader({ draw: base.draw, [name]: 0 }), /must be a function/u);
  }
});

test("the headless fold passes undefined through a stateless update and a settings edit", async () => {
  const seen: unknown[] = [];
  const module = toTeaModule({
    accepts: { params: { dark: { type: "boolean", default: false, notify: true } } },
    update(model: undefined, msg: { type: "param" }) {
      seen.push([msg.type, model]);
      return model;
    },
    // eslint-disable-next-line max-params -- TEA draw signature
    draw(_d: unknown, model: undefined, p: { dark: boolean }) {
      seen.push(["draw", model, p.dark]);
      return null;
    },
  });
  await checkSvgMoment(teaRunOptions(module, { outDir: tmpDir(), inputs: [{ type: "param", name: "dark", value: true }] }));
  assert.deepEqual(seen, [["draw", undefined, false], ["param", undefined], ["draw", undefined, true]]);
});

test("missing update names only the inputs that deliver messages in every reader", async () => {
  const accepts = {
    time: "always", pointer: ["down"], keys: ["x"], wheel: true, pinch: true, html: ["press"], clock: "date",
    seed: true, motion: true, params: {
      go: { type: "button" }, flag: { type: "boolean", default: true, notify: true }, quiet: { type: "boolean", default: false },
    },
  } as const;
  const body = `export const accepts = ${JSON.stringify(accepts)} as const; export const draw = () => null;`;
  const files = [fixture("missing-update", body), fixture("type-only", body + "export type update = never;")];
  const errors = await checkSketchTypes(files);
  const message = "dapple: export update(model, msg, u) to handle messages from accepts.time, accepts.pointer, accepts.keys, accepts.wheel, accepts.pinch, accepts.html, accepts.clock, accepts.params.go (button), accepts.params.flag.notify";
  for (const file of files) assert.deepEqual(errors.filter(e => e.file === file).map(e => e.message), [message]);
  const raw = { accepts, draw: base.draw };
  for (const loader of [toTeaModule, coerceModule, runtimeModule]) assert.throws(() => loader(raw), { message });
  assert.throws(() => toTeaModule({ accepts: { time: "request" }, wake: () => "never", draw: base.draw }), /update.*accepts.time/u);
});

test("literal checker and both loaders use the same declaration errors", async () => {
  const cases = [
    { time: "sometimes" }, { clock: "week" }, { seed: false }, { pointer: ["click", "drag"] },
    { pointer: ["down", "up", "drag"] }, { pointer: ["up", "click"] }, { pointer: ["up", "up"] },
    { keys: ["Tab"] }, { keys: ["a", "a"] }, { hint: "x" }, { html: ["click"] }, { gestures: [] },
    { params: { fire: { type: "button", notify: true } } }, { params: { a: { type: "boolean", default: false, notify: false } } },
  ];
  const files = cases.map((accepts, i) => fixture("invalid-" + i, `export const accepts = ${JSON.stringify(accepts)} as const; ${source}`));
  const errors = await checkSketchTypes(files);
  for (const [index, accepts] of cases.entries()) {
    const first = errors.find((e) => e.file === files[index]);
    assert.ok(first);
    for (const loader of [toTeaModule, coerceModule]) assert.throws(() => loader({ ...base, accepts }), { message: first.message });
  }
});

test("entry annotations stay narrow, including names, correlated values and capabilities", async () => {
  const preamble = `
    import type { Msg, AcceptsDecl, DrawTools, UpdateTools, ParamsDecl, TeaModule } from "@ianb/dapple";
    export const accepts = { pointer: ["down"], keys: ["x"], html: ["press"], params: {
      go: { type: "button" }, flag: { type: "boolean", default: false, notify: true },
      quiet: { type: "boolean", default: true }, color: { type: "select", options: ["red"], default: "red", notify: true }
    } } as const satisfies AcceptsDecl;
    type I = typeof accepts;
    export const init = () => 0, draw = () => null;
  `;
  const valid = fixture("narrow", preamble + `
    export function update(m: number, msg: Msg<I>, u: UpdateTools<I>) {
      // @ts-expect-error no tick
      if (msg.type === "tick") return 1;
      // @ts-expect-error no release
      if (msg.type === "pointer" && msg.phase === "up") return 1;
      // @ts-expect-error no implicit clock via click counts
      if (msg.type === "pointer" && msg.clicks) return 1;
      // @ts-expect-error wrong key
      if (msg.type === "key" && msg.key === "y") return 1;
      // @ts-expect-error undeclared HTML family
      if (msg.type === "html" && msg.event === "link") return 1;
      // @ts-expect-error requires seed
      u.random();
      // @ts-expect-error requires motion
      u.reducedMotion;
      // @ts-expect-error requires clock
      u.clock;
      // @ts-expect-error v0 only
      u.today;
      return m;
    }
    const entry: TeaModule<I, number> = { accepts, init, update, draw };
    const send = (msg: Msg<I>) => msg;
    send({ type: "param", name: "color", value: "red" });
    send({ type: "button", name: "go" });
    // @ts-expect-error wrong button
    send({ type: "button", name: "flag" });
    // @ts-expect-error no notification
    send({ type: "param", name: "quiet", value: true });
    // @ts-expect-error wrong value for flag
    send({ type: "param", name: "flag", value: "red" });
    // @ts-expect-error not an option
    send({ type: "param", name: "color", value: "blue" });
    declare const d: DrawTools<I>;
    // @ts-expect-error no seed
    d.noise;
    declare const env: UpdateTools<{ seed: true; clock: "hour"; motion: true }>;
    env.random(); env.randomChoice([1]); env.clock.date; env.clock.hour; env.reducedMotion;
    // @ts-expect-error finer grain
    env.clock.minute;
    declare const click: Msg<{ pointer: ["click"] }>;
    const phase: "click" = click.phase;
    declare const release: Msg<{ pointer: ["up"] }>;
    const up: "up" = release.phase;
    const cancelled: true | undefined = release.cancelled;
    declare const pair: Msg<{ pointer: ["down", "up"] }>;
    const either: "down" | "up" = pair.phase;
    const both: (typeof pair.phase)[] = ["down", "up"];
    // @ts-expect-error no messages
    const nothing: Msg<{}> = click;
  `);
  const optional = fixture("optional", 'import type { Msg } from "@ianb/dapple"; export const accepts = {}; export const init = () => 0, update = (m: number, msg?: Msg) => m, draw = () => null;');
  const bad = ["Msg", "any", "unknown"].map((type) => fixture("wide-" + type, preamble + `export const update = (m: number, msg: ${type}) => m;`));
  bad.push(optional);
  const widened = fixture("wide-params", 'import type { ParamsDecl } from "@ianb/dapple"; const params: ParamsDecl = {}; export const accepts = { params } as const;' + source);
  const errors = await checkSketchTypes([valid, ...bad, widened]);
  assert.deepEqual(errors.filter((e) => e.file === valid), []);
  for (const file of bad) assert.ok(errors.some((e) => e.file === file && e.message.includes("use Msg<typeof accepts>")));
  assert.ok(errors.some((e) => e.file === widened && e.message.includes("literal names")));
});

test("the programmatic runner rejects undeclared actions before acquiring a device", async () => {
  const mod = toTeaModule({ ...base, accepts: { keys: "all", pointer: ["drag"], params: { go: { type: "button" }, flag: { type: "boolean", default: false } } } });
  const rejected: TeaScriptInput[] = [
    { tick: 0, type: "mousedown", x: NaN }, { tick: 1, type: "keyup", key: "Escape" }, { tick: 1, type: "html", event: "press", key: "go" },
    { tick: 0, type: "mousemove" }, { tick: 0, type: "mouseleave" }, { tick: 0, type: "wheel", dx: 0, dy: 1 },
    { tick: 0, type: "button", name: "flag" }, { tick: 0, type: "param", name: "go", value: 1 },
    { tick: 0, type: "param", name: "flag", value: 1 }, { tick: 0, type: "button", name: "constructor" },
  ];
  for (const entry of rejected) {
    await assert.rejects(teaRun(teaRunOptions(mod, { outDir: tmpDir(), inputs: [entry], openGpu: () => assert.fail("device opened") })), /not allowed by accepts/u);
  }
  checkActions(mod, [{ tick: 2, type: "mousemove" }, { tick: 0, type: "mousedown" }, { tick: 2, type: "mouseup" }]);
  checkActions(toTeaModule({ ...base, accepts: { clock: "hour" } }), [{ type: "clock", instant: "2026-01-01T01:00:00Z" }]);
});

test("a release can be scripted alone or paired with a press, without drag moves", async () => {
  const seen: string[] = [];
  function update(model: number, msg: { phase: string; cancelled?: true }) {
    seen.push(msg.cancelled ? "cancel" : msg.phase);
    return model + 1;
  }
  const up = toTeaModule({ ...base, accepts: { pointer: ["up"] }, update });
  const { inputs } = parseTeaScript([{ type: "mouseup", x: 250, y: 150 }], up.params);
  await checkSvgMoment(teaRunOptions(up, { outDir: tmpDir(), inputs }));
  assert.deepEqual(seen, ["up"]);
  checkActions(up, [{ type: "mouseup", cancelled: true }]);
  assert.throws(() => checkActions(up, [{ type: "mousedown" }]), /not allowed/u);

  seen.length = 0;
  const pair = toTeaModule({ ...base, accepts: { pointer: ["down", "up"] }, update });
  await checkSvgMoment(teaRunOptions(pair, { outDir: tmpDir(), inputs: [
    { type: "mousedown" }, { type: "mouseup" }, { type: "mousedown" }, { type: "mouseup", cancelled: true },
  ] }));
  assert.deepEqual(seen, ["down", "up", "down", "cancel"]);
  assert.throws(() => checkActions(pair, [{ type: "mousedown" }, { type: "mousemove" }]), /not allowed/u);
});

test("no click across targets, and no way to draw seeded noise without seed", () => {
  const gate = new InputGate(toTeaModule({ ...base, accepts: { pointer: ["click"] } }));
  const at = { type: "pointer", x: 1, y: 1, target: "a", targets: ["a"] } as const;
  assert.equal(gate.message({ ...at, phase: "down" }), undefined);
  assert.equal(gate.message({ ...at, phase: "up", target: "b" }), undefined);
  const d = { noise: () => 1 };
  assert.equal(restrictDrawing(d, { seed: true }).noise(), 1);
  restrictDrawing(d, {});
  assert.throws(() => restrictDrawing(d, {}).noise(), /accepts.seed/u);
});

test("manifest checks the mirror and source dependencies and preserves authored fields", async () => {
  const helper = fixture("dep", "export const key = 'x';");
  const entry = fixture("mirror", 'import { key } from "./dep.js"; export const accepts = { keys: [key] };' + source);
  const out = join(dir, "dapple.json");
  writeFileSync(out, '{"title":"a figure"}');
  assert.equal(await figureManifest(entry), out);
  await figureManifest(entry, { check: true });
  const read = (): Record<string, unknown> => JSON.parse(readFileSync(out, "utf8"));
  assert.deepEqual(read()["accepts"], { keys: ["x"], time: "none" });
  assert.equal(read()["title"], "a figure");
  writeFileSync(helper, "export const key = 'x'; // changed");
  await assert.rejects(figureManifest(entry, { check: true }), /stale digest/u);
  writeFileSync(helper, "export const key = 'y';");
  await assert.rejects(figureManifest(entry, { check: true }), /stale accepts/u);
  await figureManifest(entry);
  assert.deepEqual(read()["accepts"], { keys: ["y"], time: "none" });
});

test("shipped figures and fixture entries declare the actions in their scripts", async () => {
  registerSketchImports();
  const entries = globSync([
    "src/examples/*/figure.ts", "gallery/**/figure.ts",
    "site/**/figure.ts", "src/site/*/figure.ts",
    "test/gpu/*/figure.ts", "test/gpu/scene-sketch.ts", "test/eslint/fixtures/keys-tea.ts",
  ]);
  assert.ok(entries.length > 0);
  for (const file of entries) {
    const raw: Record<string, unknown> = await import(pathToFileURL(file).href);
    if (!("draw" in raw)) continue; // e.g. the debugging page's shared fixed setting
    const mod = toTeaModule(raw);
    assert.equal(mod.inputVersion, 1, file);
    let script = file.replace(/\.ts$/u, "-inputs.json");
    if (file.endsWith("/figure.ts")) script = join(dirname(file), "inputs.json");
    if (file === "site/title/figure.ts") script = "site/title/title-dark-inputs.json";
    if (file.startsWith("site/debugging/") && mod.params["fixed"]) script = join(dirname(file), "fixed-inputs.json");
    if (!existsSync(script)) continue;
    const { inputs } = parseTeaScript(JSON.parse(readFileSync(script, "utf8")), mod.params);
    assert.doesNotThrow(() => checkActions(mod, inputs), file);
  }
});
