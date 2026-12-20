// A figure's size: its `size` export, that export called once with the
// starting params, or the default. Every host reads it through figureSize.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { defaultParams, figureSize } from "../../src/core/figure-size.js";
import { SketchUsageError } from "../../src/core/errors.js";
import type { ParamsDecl, ParamValues } from "../../src/core/tea.js";
import { figureManifest, manifestFacts } from "../../src/headless/manifest.js";
import { validateManifest } from "../../src/headless/moments.js";
import { renderSvg } from "../../src/headless/scene/svg-check.js";
import { checkSketchTypes } from "../../src/headless/sketch-types.js";
import { toTeaModule } from "../../src/headless/tea-load.js";
import { validateRun } from "../../src/headless/tea-runtime/validate-run.js";
import { momentRun } from "../../src/headless/moments.js";
import { teaRunOptions, tmpDir } from "../helpers.js";

const accepts = { params: { rows: { type: "number", min: 1, max: 6, step: 1, default: 2 }, layout: { type: "select", options: ["wide", "tall"], default: "wide" }, go: { type: "button" } } };
const bySettings = (p: ParamValues<ParamsDecl>): { width: number; height: number } => (p["layout"] === "wide" ? { width: 300, height: 40 * Number(p["rows"]) } : { width: 120, height: 80 * Number(p["rows"]) });
const draw = (): null => null;
const update = (model: undefined): undefined => model;

test("figureSize: the export, the export called with the starting params, or the default", () => {
  assert.deepEqual(figureSize({}, {}), { width: 400, height: 300, from: "default" });
  assert.deepEqual(figureSize({ size: { width: 20, height: 10 } }, {}), { width: 20, height: 10, from: "export" });
  const module = toTeaModule({ accepts, size: bySettings, update, draw });
  assert.deepEqual(defaultParams(module.params), { rows: 2, layout: "wide" }, "a button has no value");
  assert.deepEqual(figureSize(module, defaultParams(module.params)), { width: 300, height: 80, from: "params" });
  assert.deepEqual(figureSize(module, { rows: 4, layout: "tall" }), { width: 120, height: 320, from: "params" });
});

test("a size that is not finite and positive is an error naming the figure's size and the params", () => {
  const bad = (size: unknown, text: RegExp): void => {
    // eslint-disable-next-line no-restricted-syntax -- a figure's export is unchecked at run time: these are the wrong values one can hold
    assert.throws(() => figureSize({ size: size as { width: number; height: number } }, { rows: 2 }), (e: unknown) => e instanceof SketchUsageError && text.test(e.message));
  };
  bad(() => ({ width: 0, height: 10 }), /the figure's size\(params\), called with the starting params \{"rows":2\}, must be \{ width, height \} with finite positive numbers, got \{ width: 0, height: 10 \}/u);
  bad(() => ({ width: 10, height: Number.NaN }), /got \{ width: 10, height: NaN \}/u);
  bad(() => ({ width: 10 }), /got \{ width: 10, height: undefined \}/u);
  bad(() => 300, /got 300/u);
  bad(() => { throw new Error("no rows"); }, /the figure's size\(params\) threw for the starting params \{"rows":2\}: no rows/u);
  bad({ width: -5, height: 10 }, /the figure's size export must be \{ width, height \} with finite positive numbers/u);
  assert.throws(() => toTeaModule({ size: "big", draw }), /"size" export must be \{ width, height \}, or a function of the starting params/u);
});

test("a run's checks stop on a bad size before any device opens, and on starting params the figure refuses", () => {
  const module = toTeaModule({ accepts, size: (p: ParamValues<ParamsDecl>) => ({ width: 100, height: Number(p["rows"]) > 3 ? -1 : 50 }), update, draw });
  const run = { module, tickRate: 60, inputs: [] };
  validateRun(run);
  assert.throws(() => validateRun({ ...run, initialParams: { rows: 4 } }), /the figure's size\(params\), called with the starting params \{"rows":4,"layout":"wide"\}/u);
  assert.throws(() => validateRun({ ...run, initialParams: { rows: 99 } }), /initial param "rows"/u);
});

test("the manifest records the size at the default params and says it comes from params", async () => {
  const facts = manifestFacts(toTeaModule({ accepts, size: bySettings, update, draw }));
  assert.deepEqual(facts.size, { width: 300, height: 80, fromParams: true });
  validateManifest(facts);
  assert.deepEqual(manifestFacts(toTeaModule({ size: { width: 20, height: 10 }, draw })).size, { width: 20, height: 10 });
  assert.deepEqual(manifestFacts(toTeaModule({ draw })).size, { width: 400, height: 300 });
  assert.throws(() => validateManifest({ size: { width: 1, height: 1, fromParams: false } }), /size\.fromParams must be true or absent/u);
  // A moment whose params give a bad size fails `manifest` itself, as a moment with a bad param does.
  const dir = tmpDir();
  const entry = join(dir, "figure.ts");
  writeFileSync(entry, `export const accepts = { params: { rows: { type: "number", min: 1, max: 6, default: 2 } } };
    export const size = (p) => ({ width: 100, height: p.rows > 3 ? 0 : 40 * p.rows });
    export const draw = (d) => d.rect(0, 0, d.width, d.height, { fill: "#246" });`);
  writeFileSync(join(dir, "dapple.json"), JSON.stringify({ moments: { small: {}, tall: { params: { rows: 3 } } }, renderers: { checked: ["svg"] } }));
  await figureManifest(entry, { check: false });
  const written: Record<string, unknown> = JSON.parse(readFileSync(join(dir, "dapple.json"), "utf8"));
  assert.deepEqual(written["size"], { width: 100, height: 80, fromParams: true });
  await figureManifest(entry, { check: true });
  writeFileSync(join(dir, "dapple.json"), JSON.stringify({ ...written, moments: { broken: { params: { rows: 5 } } } }));
  await assert.rejects(figureManifest(entry), /the figure's size\(params\), called with the starting params \{"rows":5\}/u);
});

test("each moment is drawn at the size its own params give: two moments, two sizes", async () => {
  const module = toTeaModule({ accepts, size: bySettings, update, draw: (d: { width: number; height: number; rect: (...a: unknown[]) => unknown }) => d.rect(0, 0, d.width, d.height, { fill: "#246" }) });
  const manifest = { moments: { wide: {}, tall: { params: { rows: 4, layout: "tall" } } } };
  const sizes: Record<string, string | undefined> = {};
  for (const name of ["wide", "tall"]) {
    const outDir = tmpDir();
    mkdirSync(outDir, { recursive: true });
    const recipe = momentRun(outDir, { module, manifest, name });
    const svg = await renderSvg(teaRunOptions(module, { ...recipe, outDir, every: 0 }));
    sizes[name] = /<svg[^>]* width="(\d+)" height="(\d+)" viewBox="([^"]+)"/u.exec(svg.text)?.slice(1).join(" ");
  }
  assert.deepEqual(sizes, { wide: "300 80 0 0 300 80", tall: "120 320 0 0 120 320" });
});

test("the type check takes a size function of the declared params and refuses one that returns no size", async () => {
  const dir = tmpDir();
  const head = `import type { AcceptsDecl, DrawTools, ParamValues } from "@ianb/dapple";
export const accepts = { params: { rows: { type: "number", min: 1, max: 6, default: 2 }, layout: { type: "select", options: ["wide", "tall"], default: "wide" } } } as const satisfies AcceptsDecl;
export function draw(d: DrawTools<typeof accepts>) { return d.rect(0, 0, d.width, d.height, { fill: "#246" }); }
`;
  const ok = join(dir, "sized-tea.ts");
  writeFileSync(ok, `${head}export const size = (p: ParamValues<typeof accepts.params>) => (p.layout === "wide" ? { width: 300, height: 40 * p.rows } : { width: 120, height: 80 * p.rows });\n`);
  const wrong = join(dir, "unsized-tea.ts");
  writeFileSync(wrong, `${head}export const size = (p: ParamValues<typeof accepts.params>) => ({ w: 300, h: 40 * p.rows });\n`);
  const other = join(dir, "other-params-tea.ts");
  writeFileSync(other, `${head}export const size = (p: { columns: number }) => ({ width: 300, height: 40 * p.columns });\n`);
  const errors = await checkSketchTypes([ok, wrong, other]);
  assert.deepEqual(errors.filter((e) => e.file === ok), []);
  for (const file of [wrong, other]) {
    assert.match(errors.filter((e) => e.file === file).map((e) => e.message).join("\n"), /the accepts, size, images, sound or summary export does not fit the figure contract/u);
  }
});
