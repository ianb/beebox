// A sketch written for the old message names (`mousedown`, `keydown`, …)
// fails the contract check, and each such file's first error names the
// migration note (plan:canvas-loop-wheel-and-pinch, "Message categories").
// A migrated sketch that handles wheel and pinch is clean.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { checkSketchTypes, MSG_MIGRATION_DOC } from "../../src/headless/sketch-types.js";

const dir = mkdtempSync(join(tmpdir(), "canvas-loop-msg-types-"));
after(() => rmSync(dir, { recursive: true, force: true }));

const HEAD = 'import type { Msg, RootDrawing, View } from "@ianbicking/canvas-loop";\n';
const REST = ["export function init(): number { return 0; }", 'export function draw(v: View): RootDrawing { return v.background("#fff"); }', ""];

function sketch(name: string, update: string): string {
  const path = join(dir, `${name}-tea.ts`);
  writeFileSync(path, [HEAD, update, ...REST].join("\n"));
  return path;
}

const old = {
  switch: sketch("old-switch", 'export function update(model: number, msg: Msg): number {\n  switch (msg.type) {\n    case "mousedown": return model + 1;\n    case "keydown": return model - 1;\n    default: return model;\n  }\n}'),
  compare: sketch("old-compare", 'export function update(model: number, msg: Msg): number {\n  return msg.type === "keyup" ? model + 1 : model;\n}'),
  // An Extract of an old type is `never`: its errors name no old type, so the source is read.
  extract: sketch("old-extract", 'type Down = Extract<Msg, { type: "mousedown" }>;\nfunction grab(model: number, msg: Down): number { return model + msg.x; }\nexport function update(model: number, msg: Msg): number {\n  return msg.type === "pointer" && msg.phase === "down" ? grab(model, msg) : model;\n}'),
};
const migrated = sketch("migrated", [
  "export function update(model: number, msg: Msg): number {",
  "  switch (msg.type) {",
  '    case "pointer": return msg.phase === "down" ? model + msg.x : model;',
  '    case "key": return msg.phase === "down" && msg.key === "r" ? 0 : model;',
  '    case "wheel": return model + msg.dy;',
  '    case "pinch": return model * msg.scale;',
  '    case "tick": case "param": case "trigger": case "html": return model;',
  "  }",
  "}",
].join("\n"));

test("an old message name fails, and each file's first such error names the migration note", async () => {
  const errors = await checkSketchTypes([old.switch, old.compare, old.extract, migrated]);
  assert.deepEqual(errors.filter((e) => e.file === migrated), [], "a migrated sketch is clean");
  for (const file of [old.switch, old.compare, old.extract]) {
    const mine = errors.filter((e) => e.file === file);
    assert.ok(mine.length > 0, file);
    const hinted = mine.filter((e) => e.message.includes(MSG_MIGRATION_DOC));
    assert.equal(hinted.length, 1, "one hint per file");
    assert.match(hinted[0]?.message ?? "", /msg\.type "(mousedown|keyup)" was removed: input messages are grouped now/u);
  }
});

test("a host names its own copy of the note", async () => {
  const errors = await checkSketchTypes([old.compare], { migrationDoc: "canvas-loop-msg-categories.md (box-docs)" });
  assert.ok(errors.some((e) => e.message.endsWith("migrate the sketch by canvas-loop-msg-categories.md (box-docs)")));
});

test("an unrelated error in a sketch that mentions an old name as data gets no hint", async () => {
  const unrelated = sketch("unrelated", 'export const recorded = [{ frame: 1, type: "mousedown", x: 1, y: 1 }];\nconst wrong: number = "four";\nexport function update(model: number, _msg: Msg): number { return model + wrong; }');
  const errors = await checkSketchTypes([unrelated]);
  assert.equal(errors.length, 1);
  assert.equal(errors[0]?.message.includes("was removed"), false);
});
