// The gestures contract, both ways (plan:canvas-loop-wheel-and-pinch, A1): a
// sketch that exports `gestures` must type update's msg as `Msg | GestureMsg`,
// and one whose update takes a wheel or a pinch message must export
// `gestures`. `msg: unknown` says nothing about gestures and passes either way.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { checkSketchTypes } from "../../src/headless/sketch-types.js";

const dir = mkdtempSync(join(tmpdir(), "canvas-loop-gesture-types-"));
after(() => rmSync(dir, { recursive: true, force: true }));

const HEAD = 'import type { GestureMsg, GesturesDecl, Msg, PinchMsg, RootDrawing, View, WheelMsg } from "@ianbicking/canvas-loop";\n';
const DECL = 'export const gestures: GesturesDecl = { use: ["wheel"], hint: "Scroll to move" };\n';

function sketch(name: string, a: { msg: string; declared: boolean }): string {
  const path = join(dir, `${name}-tea.ts`);
  const lines = [
    HEAD,
    a.declared ? DECL : "",
    "export function init(): number { return 0; }",
    `export function update(model: number, _msg: ${a.msg}): number { return model; }`,
    "export function draw(v: View): RootDrawing { return v.background(\"#fff\"); }",
    // Each type import is used, so an unused one is no error of its own.
    "export type Used = [GestureMsg, Msg, PinchMsg, WheelMsg, GesturesDecl];",
    "",
  ];
  writeFileSync(path, lines.join("\n"));
  return path;
}

const MSGS = { plain: "Msg", wheel: "Msg | WheelMsg", pinch: "Msg | PinchMsg", union: "Msg | GestureMsg", unknown: "unknown" } as const;
const cases = Object.entries(MSGS).flatMap(([name, msg]) => [
  { name, declared: true, path: sketch(`${name}-declared`, { msg, declared: true }) },
  { name, declared: false, path: sketch(`${name}-bare`, { msg, declared: false }) },
]);

test("gestures: each update type, with and without the export", async () => {
  const errors = await checkSketchTypes(cases.map((c) => c.path));
  const outcome = Object.fromEntries(cases.map((c) => {
    const mine = errors.filter((e) => e.file === c.path);
    const which = mine.map((e) => (e.message.startsWith('the export "update"') ? "update" : e.message.startsWith('the export "gestures"') ? "gestures" : e.message));
    return [`${c.name} ${c.declared ? "declared" : "bare"}`, which];
  }));
  assert.deepEqual(outcome, {
    "plain declared": ["update"],
    "plain bare": [],
    // One variant is not the whole union a declared sketch must take; undeclared, it needs the export.
    "wheel declared": ["update"],
    "wheel bare": ["gestures"],
    "pinch declared": ["update"],
    "pinch bare": ["gestures"],
    "union declared": [],
    "union bare": ["gestures"],
    "unknown declared": [],
    "unknown bare": [],
  });
  const plain = errors.find((e) => e.file === cases[0]?.path);
  assert.match(plain?.message ?? "", /types update's msg as Msg \| GestureMsg/u, "the update error names the fix");
  const bare = errors.find((e) => e.file === cases.find((c) => c.name === "union" && !c.declared)?.path);
  assert.match(bare?.message ?? "", /needs export const gestures/u, "the missing export is named");
});
