// The sketch contract check (returned-scene plan, Track 4): a type error in a
// sketch, in a file it imports, or between its exports fails the check, and
// `cli run` and `examples check` stop before rendering such a sketch. The
// fixtures sit in a temp directory, outside the package, as a box figure or a
// scratch sketch would.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { after, test } from "node:test";
import { checkExamples } from "../../src/headless/examples-check.js";
import { checkSketchTypes } from "../../src/headless/sketch-types.js";
import type { SketchTypeError } from "../../src/headless/sketch-types.js";

const dir = mkdtempSync(join(tmpdir(), "dapple-sketch-types-"));
after(() => rmSync(dir, { recursive: true, force: true }));

const HEAD = 'import type { DeepReadonly, Msg, ParamsDecl, ParamValues, RootDrawing, UpdateTools, DrawTools } from "@ianb/dapple";\n';
const PARAMS = 'const params = { speed: { type: "number", min: 0, max: 5, default: 1 } } as const satisfies ParamsDecl; export const accepts = { time: "always", params } as const;\n';
const INIT_UPDATE = [
  "export function init(_u: UpdateTools<typeof accepts>): { n: number } { return { n: 0 }; }",
  "export function update(model: DeepReadonly<{ n: number }>, _msg: Msg<typeof accepts>, _u: UpdateTools<typeof accepts>): { n: number } { return { n: model.n + 1 }; }",
  "",
].join("\n");

function sketch(name: string, body: { draw: string; imports?: string }): string {
  const path = join(dir, name);
  writeFileSync(path, `${HEAD}${body.imports ?? ""}${PARAMS}${INIT_UPDATE}${body.draw}\n`);
  return path;
}

const clean = sketch("clean-tea.ts", { draw: "export function draw(d: DrawTools, model: DeepReadonly<{ n: number }>, p: ParamValues<typeof params>): RootDrawing {\n  return [d.background(\"#fff\"), model.n > 2 && d.circle(10, 10, p.speed, { fill: \"#000\", opacity: 0.9 })];\n}" });
const cases = {
  // An unannotated draw: its inferred return type is checked at the boundary.
  zero: sketch("zero-tea.ts", { draw: "export function draw(d: DrawTools, model: DeepReadonly<{ n: number }>) {\n  return model.n && d.rect(0, 0, 1, 1, { fill: \"#000\" });\n}" }),
  nothing: sketch("nothing-tea.ts", { draw: "export function draw(d: DrawTools) {\n  d.background(\"#fff\");\n}" }),
  // A model that init does not return. As a method comparison this passes (the parameter is compared both ways).
  model: sketch("model-tea.ts", { draw: "export function draw(d: DrawTools, model: DeepReadonly<{ n: number; label: string }>): RootDrawing {\n  return d.text(model.label, { x: 0, y: 0 });\n}" }),
  param: sketch("param-tea.ts", { draw: "export function draw(d: DrawTools, _model: unknown, p: { speed: number; size: number }): RootDrawing {\n  return d.circle(10, 10, p.speed, { fill: \"#000\" });\n}" }),
  helper: sketch("helper-tea.ts", { draw: "export function draw(d: DrawTools): RootDrawing {\n  return d.circle(10, 10, radius(), { fill: \"#000\" });\n}", imports: 'import { radius } from "./helper.js";\n' }),
};
writeFileSync(join(dir, "helper.ts"), 'export function radius(): number {\n  const r: number = "4";\n  return r;\n}\n');

const errorsIn = (errors: readonly SketchTypeError[], file: string): SketchTypeError[] => errors.filter((e) => e.file === file);

test("one check over several sketches: each case fails where it should, and the clean sketch has no errors", async () => {
  const errors = await checkSketchTypes([clean, ...Object.values(cases)]);
  assert.deepEqual(errorsIn(errors, clean), []);
  const exportError = (file: string, name: string): boolean => errorsIn(errors, file).some((e) => e.line === undefined && e.message.startsWith(`the export "${name}" does not fit the figure contract`));
  assert.ok(exportError(cases.zero, "draw"), "draw returns a number");
  assert.ok(exportError(cases.nothing, "draw"), "draw returns nothing");
  assert.ok(exportError(cases.model, "draw"), "draw expects another model than init returns");
  assert.ok(exportError(cases.param, "draw"), "draw expects a param that params does not declare");
  const inHelper = errorsIn(errors, join(dir, "helper.ts"));
  assert.deepEqual(inHelper.map((e) => [e.line, e.column, e.code]), [[2, 9, 2322]]);
  assert.deepEqual(errorsIn(errors, cases.helper), []);
  // Every error is in a fixture, so none is in dapple or a boundary file.
  assert.deepEqual(errors.filter((e) => e.file === undefined || !e.file.startsWith(dir)), []);
});

test("accepts takes keys and select options from a shared constant declared as const", async () => {
  writeFileSync(join(dir, "shared-keys.ts"), 'export const TYPING_KEYS = ["a", "b", "Enter", "Backspace"] as const;\nexport const TONES = ["warm", "cool"] as const;\n');
  const path = join(dir, "shared-tea.ts");
  writeFileSync(path, `import type { AcceptsDecl, DrawTools, Msg, UpdateTools } from "@ianb/dapple";
import { TONES, TYPING_KEYS } from "./shared-keys.ts";
export const accepts = { keys: TYPING_KEYS, params: { tone: { type: "select", options: TONES, default: TONES[0] } } } as const satisfies AcceptsDecl;
export function init(): number { return 0; }
export function update(n: number, msg: Msg<typeof accepts>, u: UpdateTools<typeof accepts>): number {
  // The options kept their literal types: tone is "warm" | "cool", not string.
  const tone: "warm" | "cool" = u.params.tone;
  return msg.type === "key" && msg.phase === "down" ? n + tone.length : n;
}
export function draw(d: DrawTools<typeof accepts>, n: number) {
  return d.rect(0, 0, n, 1, { fill: "#a00" });
}
`);
  assert.deepEqual(await checkSketchTypes([path]), []);
});

test("the type check takes text suggestions from a shared constant and refuses them with multiline", async () => {
  const body = "export function draw(d: DrawTools) { return d.rect(0, 0, 1, 1, { fill: \"#000\" }); }\n";
  const head = 'import type { AcceptsDecl, DrawTools } from "@ianb/dapple";\nconst TONES = ["warm", "cool"] as const;\n';
  const ok = join(dir, "suggest-tea.ts");
  writeFileSync(ok, `${head}export const accepts = { params: { tone: { type: "text", default: "", suggestions: TONES } } } as const satisfies AcceptsDecl;\n${body}`);
  const both = join(dir, "suggest-lines-tea.ts");
  writeFileSync(both, `${head}export const accepts = { params: { tone: { type: "text", default: "", multiline: true, suggestions: TONES } } } as const satisfies AcceptsDecl;\n${body}`);
  const errors = await checkSketchTypes([ok, both]);
  assert.deepEqual(errors.filter((e) => e.file === ok), []);
  assert.match(errors.filter((e) => e.file === both).map((e) => e.message).join("\n"), /params\.tone: "suggestions" cannot be combined with "multiline"/u);
});

test("an accepts value that lost its literal type is named with its field and type", async () => {
  const body = "export function draw(d: DrawTools) { return d.rect(0, 0, 1, 1, { fill: \"#000\" }); }\n";
  const wide = join(dir, "wide-tea.ts");
  writeFileSync(wide, `import type { DrawTools } from "@ianb/dapple";\nconst START: string = "sky";\nexport const accepts = { params: { tone: { type: "text", default: START } } } as const;\n${body}`);
  const keys = join(dir, "keys-tea.ts");
  writeFileSync(keys, `import type { DrawTools } from "@ianb/dapple";\nconst KEYS: readonly string[] = ["a", "b"];\nexport const accepts = { keys: KEYS } as const;\n${body}`);
  const errors = await checkSketchTypes([wide, keys]);
  const message = (file: string): string => errors.filter((e) => e.file === file).map((e) => e.message).join("\n");
  assert.match(message(wide), /accepts\.params\.tone\.default must retain a literal type, but its type is string/u);
  assert.match(message(keys), /accepts\.keys must retain a literal type, but its type is readonly string\[\]/u);
});

test("without init the model is undefined, and a draw that requires a model fails", async () => {
  const path = join(dir, "no-init-tea.ts");
  writeFileSync(path, `${HEAD}export function draw(d: DrawTools, model: number) { return d.circle(model, 5, 1); }`);
  const errors = await checkSketchTypes([path]);
  assert.ok(errors.some((e) => e.file === path && e.message.startsWith('the export "draw" does not fit') && e.message.includes("undefined")), JSON.stringify(errors));
});

test("a sketch exporting only init, update and draw has no errors", async () => {
  const path = join(dir, "minimal-tea.ts");
  writeFileSync(path, "export function init(): number { return 0; }\nexport function update(model: number): number { return model; }\nexport function draw(): null { return null; }\n");
  assert.deepEqual(await checkSketchTypes([path]), []);
});

test("a retired DrawTools member fails as any unknown member does, with nothing about the past", async () => {
  const path = sketch("cache-tea.ts", { draw: "export function draw(d: DrawTools): RootDrawing {\n  return d.cache(\"k\", 10, 10, () => null);\n}" });
  const errors = errorsIn(await checkSketchTypes([path]), path);
  assert.deepEqual(errors.map((e) => [e.line, e.code, e.message]), [[6, 2339, "Property 'cache' does not exist on type 'DrawTools'."]]);
});

test("a draw that returns a component's Drawing is told to wrap it in a list", async () => {
  const path = sketch("component-tea.ts", { imports: 'import type { Drawing } from "@ianb/dapple";\n', draw: "function tree(d: DrawTools): Drawing {\n  return d.circle(5, 5, 4, { fill: \"#000\" });\n}\nexport function draw(d: DrawTools): RootDrawing {\n  return tree(d);\n}" });
  const errors = errorsIn(await checkSketchTypes([path]), path);
  assert.equal(errors.length, 1, JSON.stringify(errors));
  assert.ok(errors[0]?.message.endsWith("\n  a Drawing may be undefined, which draw may not return (it means a draw that forgot to return); return a list instead: return [tree(d, model)]"), errors[0]?.message);
});

test("a draw that returns nothing is told to return the drawing, in the recorder's words", async () => {
  const errors = errorsIn(await checkSketchTypes([cases.nothing]), cases.nothing);
  assert.equal(errors.length, 1, JSON.stringify(errors));
  assert.ok(errors[0]?.message.endsWith("\n  draw returned nothing. Return the drawing: return [d.rect(…), d.group(options, [children])] (a node, a list, or null for nothing)"), errors[0]?.message);
});

test("dom adds the DOM library, for a box figure's factory; packageRoot names the package", async () => {
  const path = sketch("figure-tea.ts", { draw: 'export function draw(d: DrawTools): RootDrawing {\n  return d.background("#fff");\n}\nexport const reduced = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches;' });
  assert.deepEqual((await checkSketchTypes([path])).map((e) => e.message), ["Cannot find name 'matchMedia'."]);
  // From a bundle this module's own URL is elsewhere, so the caller names the package directory.
  const packageRoot = fileURLToPath(new URL("../../", import.meta.url));
  assert.deepEqual(await checkSketchTypes([path], { dom: true, packageRoot }), []);
});

test("paths adds module mappings, as a box maps @/ to its root", async () => {
  mkdirSync(join(dir, "box", "src", "lib"), { recursive: true });
  writeFileSync(join(dir, "box", "src", "lib", "radius.ts"), "export function radius(): number {\n  return 4;\n}\n");
  const path = sketch("aliased-tea.ts", { draw: "export function draw(d: DrawTools): RootDrawing {\n  return d.circle(10, 10, radius(), { fill: \"#000\" });\n}", imports: 'import { radius } from "@/src/lib/radius.ts";\n' });
  assert.deepEqual((await checkSketchTypes([path])).map((e) => e.code), [2307]);
  assert.deepEqual(await checkSketchTypes([path], { paths: { "@/*": [join(dir, "box", "*")] } }), []);
});

test("helpers are checked with no sketch and no contract on their exports", async () => {
  const unused = join(dir, "unused-helper.ts");
  writeFileSync(unused, "export const n: number = 1;\n");
  assert.deepEqual(await checkSketchTypes([], { helpers: [unused] }), []);
  assert.deepEqual((await checkSketchTypes([], { helpers: [join(dir, "helper.ts")] })).map((e) => [e.file, e.line, e.code]), [[join(dir, "helper.ts"), 2, 2322]]);
});

test("cli run stops before the run on a type error, with the error on stderr and in the transcript", () => {
  const out = join(dir, "out");
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "stale.png"), "");
  writeFileSync(join(dir, "figure.ts"), readFileSync(cases.nothing));
  writeFileSync(join(dir, "dapple.json"), "{}");
  const run = spawnSync(process.execPath, ["--import", "tsx", "src/headless/cli/main.ts", "run", dir, "--ticks", "1", "--out", out], { encoding: "utf8" });
  assert.equal(run.status, 1, run.stderr);
  assert.match(run.stderr, /figure\.ts - error TS2322: the export "draw" does not fit the figure contract/);
  const transcript = readFileSync(join(out, "transcript.md"), "utf8");
  assert.match(transcript, /: not run, 1 type error\n/);
  assert.match(transcript, /pass `--no-typecheck` to run it anyway/);
  assert.match(transcript, /the export "draw" does not fit/);
  assert.throws(() => readFileSync(join(out, "stale.png")), "the out directory is emptied, as a run empties it");
});

test("examples check fails an example whose exports do not fit, and does not render it", async () => {
  const examples = join(dir, "examples");
  mkdirSync(examples, { recursive: true });
  mkdirSync(join(examples, "bad"));
  writeFileSync(join(examples, "bad/figure.ts"), readFileSync(cases.model, "utf8"));
  writeFileSync(join(examples, "bad/inputs.json"), '[{ "tick": 0, "type": "snapshot" }]');
  const result = await checkExamples({ examplesDir: pathToFileURL(`${examples}/`) });
  assert.equal(result.ok, false);
  assert.deepEqual(result.entries.map((e) => [e.name, e.ok]), [["bad", false]]);
  assert.match(result.entries[0]?.detail ?? "", /^type errors, not run:\n {2}.*bad\/figure\.ts - error TS2322: the export "draw" does not fit/);
});

test("examples check renders nothing when an imported helper has a type error", async () => {
  // Example "a" imports a helper outside the examples that has a type error; "b" is clean.
  const examples = join(dir, "examples-shared");
  mkdirSync(examples, { recursive: true });
  mkdirSync(join(examples, "a"));
  writeFileSync(join(examples, "a/figure.ts"), readFileSync(cases.helper, "utf8").replace('"./helper.js"', '"../../helper.js"'));
  mkdirSync(join(examples, "b"));
  writeFileSync(join(examples, "b/figure.ts"), readFileSync(clean, "utf8"));
  const result = await checkExamples({ examplesDir: pathToFileURL(`${examples}/`) });
  assert.deepEqual(result.entries.map((e) => [e.name, e.ok]), [["(type check)", false], ["a", false], ["b", false]]);
  assert.match(result.entries[0]?.detail ?? "", /helper\.ts:2:9 - error TS2322/);
  for (const entry of result.entries.slice(1)) assert.match(entry.detail, /^not run: the type check failed/);
});

test("examples check fails an example with no inputs file, or one that does not end with a snapshot, before rendering", async () => {
  const examples = join(dir, "examples-inputs");
  mkdirSync(examples, { recursive: true });
  for (const name of ["none", "empty", "late", "unsorted"]) {
    mkdirSync(join(examples, name));
    writeFileSync(join(examples, name, "figure.ts"), readFileSync(clean, "utf8"));
  }
  writeFileSync(join(examples, "empty/inputs.json"), "[]");
  // An input listed after the closing snapshot, on its tick, would change what the snapshot's label describes.
  writeFileSync(join(examples, "late/inputs.json"), '[{ "tick": 5, "type": "snapshot" }, { "tick": 5, "type": "mousedown", "x": 1, "y": 1 }]');
  // The run length comes from the largest tick, not the last entry.
  writeFileSync(join(examples, "unsorted/inputs.json"), '[{ "tick": 9, "type": "mousedown", "x": 1, "y": 1 }, { "tick": 2, "type": "snapshot" }]');
  const result = await checkExamples({ examplesDir: pathToFileURL(`${examples}/`) });
  const detail = new Map(result.entries.map((e) => [e.name, e.detail]));
  assert.deepEqual(result.entries.map((e) => e.ok), [false, false, false, false]);
  assert.equal(detail.get("none"), "dapple: no inputs file: add none/inputs.json beside the figure");
  assert.equal(detail.get("empty"), "dapple: end the sequence with a snapshot");
  for (const name of ["late", "unsorted"]) assert.equal(detail.get(name), "dapple: end the inputs file with a snapshot at its last tick", name);
});

test("examples check fails an example whose inputs file sends a key the figure does not declare", async () => {
  const examples = join(dir, "examples-keys");
  mkdirSync(examples, { recursive: true });
  mkdirSync(join(examples, "keyed"));
  writeFileSync(join(examples, "keyed/figure.ts"), readFileSync(clean, "utf8"));
  writeFileSync(join(examples, "keyed/inputs.json"), '[{ "tick": 1, "type": "keydown", "key": "r" }, { "tick": 2, "type": "snapshot" }]');
  const result = await checkExamples({ examplesDir: pathToFileURL(`${examples}/`) });
  assert.match(result.entries.find((e) => e.name === "keyed")?.detail ?? "", /keydown "r" at tick 1 is not allowed by accepts/u);
});

test("examples check fails when it finds no examples", async () => {
  const examples = join(dir, "examples-none");
  mkdirSync(examples, { recursive: true });
  const result = await checkExamples({ examplesDir: pathToFileURL(`${examples}/`) });
  assert.deepEqual(result, { entries: [{ name: "(examples)", ok: false, detail: `no */figure.ts files in ${examples}/` }], ok: false });
});

test("a clip, group or list entry written as a callback is told that a function is not a drawing", async () => {
  const path = sketch("callback-tea.ts", { draw: `export function draw(d: DrawTools): RootDrawing {
    return [
      d.clip([[0, 0], [9, 0], [9, 9]], () => { d.rect(0, 0, 10, 10, { fill: "red" }); }),
      d.group({ translate: [5, 5] }, () => { d.rect(0, 0, 10, 10, { fill: "red" }); }),
      d.group({}, [() => d.rect(0, 0, 10, 10, { fill: "red" })]),
    ];
  }` });
  const errors = errorsIn(await checkSketchTypes([path]), path);
  assert.equal(errors.length, 3, JSON.stringify(errors));
  for (const e of errors) assert.ok(e.message.endsWith("\n  a function is not a drawing. Pass the drawings themselves, a node or a list: d.clip(shape, [d.rect(…), d.circle(…)]), d.group(options, [children])"), e.message);
});

test("a group given an SVG transform string is told the structured fields", async () => {
  const path = sketch("group-tea.ts", { draw: `export function draw(d: DrawTools): RootDrawing {
    return [d.group({ transform: "rotate(30 80 60)" }, [])];
  }` });
  const errors = errorsIn(await checkSketchTypes([path]), path);
  assert.deepEqual(errors.map((e) => e.message.split("\n")[1]?.trim()), [
    "use structured fields translate, rotate, scale, skew, matrix and pivot, for example d.group({ rotate: 30, pivot: [80, 60] }, children)",
  ]);
});

test("shape hints give positional arguments only for DrawTools calls with an object", async () => {
  const path = sketch("shapes-tea.ts", { draw: `export function draw(d: DrawTools): RootDrawing {
    const box = { x: 0, y: 0, width: 10, height: 10 };
    const other = { rect: (x: number, y: number) => x + y };
    return [
      d.rect({ x: 0, y: 0, width: 10, height: 10 }),
      d.circle(box, { fill: "red" }),
      d.path({ d: "M0 0" }, {}),
      d.rect(0), d.circle(other.rect(box), 0, 2, {})
    ];
  }` });
  const errors = errorsIn(await checkSketchTypes([path]), path);
  assert.deepEqual(errors.map((e) => e.message.split("\n")[1]?.trim()), [
    "use positional arguments: d.rect(x, y, w, h, style)",
    "use positional arguments: d.circle(x, y, radius, style)",
    "use positional arguments: d.path(commands, style)",
    undefined, undefined,
  ]);
});

test("request requires a typed wake, forbidden for other time modes", async () => {
  const body = readFileSync(clean, "utf8");
  const request = body.replace('time: "always"', 'time: "request"');
  const wake = '\nexport function wake() { return "next" as const; }';
  const files = [request, body + wake, request + wake.replace('"next"', '"later"'), request + wake].map((code, i) => {
    const path = join(dir, `wake-${i}-tea.ts`);
    writeFileSync(path, code);
    return path;
  });
  const errors = await checkSketchTypes(files);
  assert.deepEqual(files.map(file => errorsIn(errors, file).some(e => e.message.includes("wake"))), [true, true, true, false]);
});
