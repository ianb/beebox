// # Figure sketch check
//
// `checkFigureSketch` type-checks a dapple figure's entry against dapple's
// figure contract. Box figures may use dapple's helper modules, and a figure
// written for an earlier dapple is told apart from one with an ordinary type
// error: its `removed` line drives the card's "being updated" notice.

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
// (the old smoke fixture and starter, cut down). The checker names each
// retired spelling; the first one becomes `removed`, the card's notice.
const OLD_FIGURE = `import type { DeepReadonly, Msg, ParamsDecl, RootDrawing, Util, View } from "@ianb/dapple";
export const params = { reset: { type: "trigger" } } as const satisfies ParamsDecl;
export const canvas = { width: 60, height: 40 };
export function init(): number { return 0; }
export function update(m: DeepReadonly<number>, msg: Msg, _u: Util<typeof params>): number { return msg.type === "tick" ? m + 1 : m; }
export function draw(v: View, m: DeepReadonly<number>): RootDrawing { return [v.background("#fff"), v.circle(m, 20, 3, { fill: "#c33" })]; }
export default (cl, { mount, figure }) => cl.mountSketch(mount, { module: { params, canvas, init, update, draw }, initialParams: figure.params });
`;

void test("A figure in the earlier dapple's spellings is outdated.", async (t) => {
  const result = await check(OLD_FIGURE);
  t.check(result.ok ? undefined : result.removed, "move the \"params\" export into accepts");
});

// Each shape of line the checker prints for a retired spelling, one per
// figure: the current figure above with one old spelling put back. The
// `canvas` export's line is rephrased as the loader says it. A factory that
// still calls `mountSketch` type-checks (its parameters are implicit `any`)
// and would fail only in the browser, so the check refuses it itself.
void test("Each retired spelling is named as the figure's removed line.", async (t) => {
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
  const removed: Record<string, string | undefined> = {};
  for (const [name, source] of Object.entries(variants)) {
    const result = await check(source);
    removed[name] = result.ok ? "(passes)" : result.removed;
  }
  t.check(removed, {
    params: "move the \"params\" export into accepts",
    canvas: "the canvas export was renamed to size",
    view: "View was renamed to DrawTools",
    trigger: "params.reset: type \"trigger\" was renamed to \"button\"",
    message: "msg.type \"mousedown\" was removed: input messages are grouped now ({ type: \"pointer\", phase: \"down\" }, { type: \"key\", phase: \"down\" }); migrate the sketch by dapple-msg-categories.md (box-docs)",
    activity: "the activity export was renamed to summary",
    cache: "d.cache was removed: use d.symbol({ key, width, height, deps }, body) and d.use(symbol, x, y) (dapple docs, draw-symbols)",
    mountSketch: "mountSketch was renamed to mountFigure",
  });
});

// A migrated figure may say what it used to call; only a call counts.
void test("A comment that mentions mountSketch( does not mark a migrated figure outdated.", async (t) => {
  const result = await check(`// Before December 2026 this called cl.mountSketch(mount, …).\n/* mountSketch(x) */\n${HELPERS_FIGURE}`);
  t.check(result.ok, true);
});

// An ordinary type error in a current figure is an error, not an outdated figure.
void test("An ordinary type error in a current figure is not outdated.", async (t) => {
  const result = await check(HELPERS_FIGURE.replace("const [x, y]", "const label: number = \"4\";\n  const [x, y]"));
  t.check(result.ok ? undefined : { own: result.own, removed: result.removed }, {
    own: ["figure.ts:11:9 - error TS2322: Type 'string' is not assignable to type 'number'."],
    removed: undefined,
  });
});
