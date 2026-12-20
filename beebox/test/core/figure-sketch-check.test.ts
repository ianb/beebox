// # Figure sketch check
//
// `checkFigureSketch` type-checks a dapple figure's entry against dapple's
// figure contract. Box figures may use dapple's helper modules. A figure
// written for an earlier dapple fails as any figure with an unknown name
// does: dapple dropped its hints for retired names (CHANGELOG, December 2026).

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkFigureSketch } from "../../src/core/figure-sketch-check.js";

/** Write `source` as a figure entry in a fresh box and check it. */
async function check(source: string) {
  const box = await mkdtemp(join(tmpdir(), "figure-check-"));
  const entry = join(box, "figure.ts");
  await writeFile(entry, source);
  return checkFigureSketch(box, entry);
}

// dapple's pure helpers (`/motion`, `/random`, `/geometry`, `/color`,
// `/creature`) are importable as values by a figure. The check maps each name
// as the figure bundler does, so a figure that uses them passes.
const HELPERS_FIGURE = `import type { AcceptsDecl, DeepReadonly, DrawTools, Msg, RootDrawing } from "@ianb/dapple";
import { wave } from "@ianb/dapple/motion";
import { hash } from "@ianb/dapple/random";
import { polar } from "@ianb/dapple/geometry";
import { oklch } from "@ianb/dapple/color";
import { blink } from "@ianb/dapple/creature";
export const accepts = { time: "always" } as const satisfies AcceptsDecl;
export function init(): { t: number } { return { t: 0 }; }
export function update(m: DeepReadonly<{ t: number }>, msg: Msg<typeof accepts>): { t: number } { return msg.type === "tick" ? { t: msg.t } : { t: m.t }; }
export function draw(d: DrawTools<typeof accepts>, m: DeepReadonly<{ t: number }>): RootDrawing {
  const [x, y] = polar([50, 50], 20 + wave(m.t, 2) * 5, hash(1) * 6);
  return [d.circle(x, y, 5 - blink(m.t, { seed: 1 }) * 4, { fill: oklch([0.6, 0.15, 30]) })];
}
export default (dapple, { mount, figure }) => dapple.mountFigure(mount, { initialParams: figure.params });
`;

void test("A figure that imports every helper subpath passes the check.", async (t) => {
  t.check(await check(HELPERS_FIGURE), { ok: true });
});

// A figure written for the earlier dapple: a standalone `params` export,
// `canvas`, `View`/`Util`, a `trigger` param and the factory's `mountSketch`
// (the old smoke fixture and starter, cut down). It fails with plain type errors.
const OLD_FIGURE = `import type { DeepReadonly, Msg, ParamsDecl, RootDrawing, Util, View } from "@ianb/dapple";
export const params = { reset: { type: "trigger" } } as const satisfies ParamsDecl;
export const canvas = { width: 60, height: 40 };
export function init(): number { return 0; }
export function update(m: DeepReadonly<number>, msg: Msg, _u: Util<typeof params>): number { return msg.type === "tick" ? m + 1 : m; }
export function draw(v: View, m: DeepReadonly<number>): RootDrawing { return [v.background("#fff"), v.circle(m, 20, 3, { fill: "#c33" })]; }
export default (cl, { mount, figure }) => cl.mountSketch(mount, { module: { params, canvas, init, update, draw }, initialParams: figure.params });
`;

void test("A figure in the earlier dapple's spellings fails with plain type errors.", async (t) => {
  const result = await check(OLD_FIGURE);
  t.check(result.ok ? undefined : result.own, [
    "figure.ts:1:59 - error TS2305: Module '\"@ianb/dapple\"' has no exported member 'Util'.",
    "figure.ts:1:65 - error TS2305: Module '\"@ianb/dapple\"' has no exported member 'View'.",
    "figure.ts:2:34 - error TS2322: Type '\"trigger\"' is not assignable to type '\"boolean\" | \"button\" | \"number\" | \"select\" | \"text\"'.",
    "figure.ts - error TS2322: the update message (use Msg<typeof accepts>) does not fit the figure contract (TeaModule, with the model init returns and the declared params): Type 'true' is not assignable to type 'false'.",
    "figure.ts:7:46 - error: Property 'mountSketch' does not exist on the dapple library.",
  ]);
});

// The current figure above with one old spelling put back. A retired name in
// a typed position is an unknown name; a retired export (`canvas`,
// `activity`) is an export dapple does not know, so it is ignored. A factory
// that still calls `mountSketch` type-checks (its parameters are implicit
// `any`) and would fail only in the browser, so the check refuses it itself.
void test("Each retired spelling fails as an unknown name, or passes when dapple ignores it.", async (t) => {
  const variants: Record<string, string> = {
    params: HELPERS_FIGURE.replace("export const accepts = { time: \"always\" }", "export const params = {};\nexport const accepts = { time: \"always\" }"),
    canvas: HELPERS_FIGURE.replace("export function init", "export const canvas = { width: 60, height: 40 };\nexport function init"),
    view: HELPERS_FIGURE.replace("DrawTools, Msg", "Msg, View").replace("d: DrawTools<typeof accepts>", "d: View"),
    trigger: HELPERS_FIGURE.replace("{ time: \"always\" }", "{ time: \"always\", params: { reset: { type: \"trigger\" } } }"),
    message: HELPERS_FIGURE.replace("msg.type === \"tick\"", "msg.type === \"mousedown\" ? { t: 0 } : msg.type === \"tick\""),
    activity: HELPERS_FIGURE.replace("export function init", "export function activity(m: DeepReadonly<{ t: number }>): Record<string, number> { return { t: m.t }; }\nexport function init"),
    cache: HELPERS_FIGURE.replace("return [d.circle", "return [d.cache(\"ring\", 10, 10, () => null), d.circle"),
    mountSketch: HELPERS_FIGURE.replace("dapple.mountFigure(", "dapple.mountSketch("),
  };
  // The first error line of each; "passes" for a clean check.
  const outcomes: Record<string, string | undefined> = {};
  for (const [name, source] of Object.entries(variants)) {
    const result = await check(source);
    outcomes[name] = result.ok ? "passes" : result.own[0];
  }
  t.check(outcomes, {
    params: "passes",
    canvas: "passes",
    view: "figure.ts:1:47 - error TS2305: Module '\"@ianb/dapple\"' has no exported member 'View'.",
    trigger: "figure.ts - error TS2322: dapple: params.reset: \"type\" must be number|boolean|select|text|button",
    message: "figure.ts:9:106 - error TS2367: This comparison appears to be unintentional because the types '\"tick\"' and '\"mousedown\"' have no overlap.",
    activity: "passes",
    cache: "figure.ts:12:13 - error TS2339: Property 'cache' does not exist on type 'DrawTools'.",
    mountSketch: "figure.ts:14:54 - error: Property 'mountSketch' does not exist on the dapple library.",
  });
});

// A migrated figure may say what it used to call; only a property call counts.
void test("A comment or a string that mentions mountSketch( is not an error.", async (t) => {
  const result = await check(`// Before December 2026 this called cl.mountSketch(mount, …).\n/* mountSketch(x) */\nexport const note = "mountSketch(";\n${HELPERS_FIGURE}`);
  t.check(result.ok, true);
});

// An ordinary type error in a current figure is reported as the entry's own.
void test("An ordinary type error in a current figure is the entry's own error.", async (t) => {
  const result = await check(HELPERS_FIGURE.replace("const [x, y]", "const label: number = \"4\";\n  const [x, y]"));
  t.check(result.ok ? undefined : result.own, ["figure.ts:11:9 - error TS2322: Type 'string' is not assignable to type 'number'."]);
});
