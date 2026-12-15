// A sketch written for the old message names (`mousedown`, `keydown`, …)
// fails the contract check, and each such file's first error names the
// migration note (plan:dapple-wheel-and-pinch, "Message categories").
// A migrated sketch that handles wheel and pinch is clean.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { checkSketchTypes, MSG_MIGRATION_DOC } from "../../src/headless/sketch-types.js";

test("MIGRATION-HINT the default migration path points at a shipped note", () => {
  assert.ok(existsSync(MSG_MIGRATION_DOC));
});

const dir = mkdtempSync(join(tmpdir(), "dapple-msg-types-"));
after(() => rmSync(dir, { recursive: true, force: true }));

const HEAD = 'import type { Msg, RootDrawing, DrawTools } from "@ianb/dapple";\n';
const REST = ["export function init(): number { return 0; }", 'export function draw(d: DrawTools): RootDrawing { return d.background("#fff"); }', ""];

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
  'export const accepts = { pointer: ["down"], keys: ["r"], wheel: true, pinch: true } as const;',
  "export function update(model: number, msg: Msg<typeof accepts>): number {",
  "  switch (msg.type) {",
  '    case "pointer": return msg.phase === "down" ? model + msg.x : model;',
  '    case "key": return msg.phase === "down" && msg.key === "r" ? 0 : model;',
  '    case "wheel": return model + msg.dy;',
  '    case "pinch": return model * msg.scale;',
  "    default: return model;",
  "  }",
  "}",
].join("\n"));

test("MIGRATION-HINT an old message name fails, and each file's first such error names the migration note", async () => {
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

test("MIGRATION-HINT a host names its own copy of the note", async () => {
  const errors = await checkSketchTypes([old.compare], { migrationDoc: "dapple-msg-categories.md (box-docs)" });
  assert.ok(errors.some((e) => e.message.endsWith("migrate the sketch by dapple-msg-categories.md (box-docs)")));
});

test("MIGRATION-HINT an unrelated error in a sketch that mentions an old name as data gets no hint", async () => {
  const unrelated = sketch("unrelated", 'export const recorded = [{ tick: 1, type: "mousedown", x: 1, y: 1 }];\nconst wrong: number = "four";\nexport function update(model: number): number { return model + wrong; }');
  const errors = await checkSketchTypes([unrelated]);
  assert.equal(errors.length, 1);
  assert.equal(errors[0]?.message.includes("was removed"), false);
});

test("MIGRATION-HINT an old tick field points to msg.tick", async () => {
  const file = sketch("old-time", 'export function update(model: number, msg: Msg): number { return msg.type === "tick" ? msg.frame : model; }');
  const errors = await checkSketchTypes([file]);
  assert.match(errors.map(e => e.message).join(" "), /msg\.frame was renamed to msg\.tick/u);
});
