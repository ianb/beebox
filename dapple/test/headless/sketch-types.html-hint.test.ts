// `Msg` gained `html` (plan:dapple-html-layer, track B): an exhaustive
// `update` switch that misses it fails the type check, with one line naming
// the migration note, whether `update` names its return type (TS2366) or not
// (the contract check); a switch with `default:` stays clean; and an `html`
// case in another function does not count for `update`.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { checkSketchTypes, MSG_MIGRATION_DOC } from "../../src/headless/sketch-types.js";

const dir = mkdtempSync(join(tmpdir(), "dapple-html-hint-"));
after(() => rmSync(dir, { recursive: true, force: true }));

const HEAD = 'import type { Msg, RootDrawing, DrawTools } from "@ianb/dapple";\n';
const REST = ["export function init(): number { return 0; }", 'export function draw(d: DrawTools): RootDrawing { return d.background("#fff"); }', ""];
const CASES = ['    case "pointer": case "key": case "wheel": case "pinch": case "tick": case "param": case "button":', "      return model;"];

function sketch(name: string, lines: readonly string[]): string {
  const path = join(dir, `${name}-tea.ts`);
  writeFileSync(path, [HEAD, ...lines, ...REST].join("\n"));
  return path;
}

const annotated = sketch("annotated", ["export function update(model: number, msg: Msg): number {", "  switch (msg.type) {", ...CASES, "  }", "}"]);
const inferred = sketch("inferred", ["export function update(model: number, msg: Msg) {", "  switch (msg.type) {", ...CASES, "  }", "}"]);
const withDefault = sketch("default", ['export const accepts = { time: "always" } as const;', "export function update(model: number, msg: Msg<typeof accepts>): number {", "  switch (msg.type) {", '    case "tick": return model + 1;', "    default: return model;", "  }", "}"]);
const elsewhere = sketch("elsewhere", [
  'export function kind(msg: Msg): string { switch (msg.type) { case "html": return "html"; default: return "other"; } }',
  "export function update(model: number, msg: Msg): number {", "  switch (msg.type) {", ...CASES, "  }", "}",
]);

// A default that returns on some paths only: its error is not the html migration.
const partialDefault = sketch("partial-default", ["export function update(model: number, msg: Msg): number {", "  switch (msg.type) {", '    case "tick": return model + 1;', "    default: if (model > 0) return model;", "  }", "}"]);
// An old exhaustive switch that mentions "html" as data still misses the case.
const mentions = sketch("mentions", ["export function update(model: number, msg: Msg): number {", '  const label = "html";', "  switch (msg.type) {", ...CASES, "  }", "}"]);

test("MIGRATION-HINT a default that does not return everywhere gets no html hint; an \"html\" string that is not a case does not hide it", async () => {
  const errors = await checkSketchTypes([partialDefault, mentions]);
  assert.ok(errors.some((e) => e.file === partialDefault), "the partial default still fails");
  assert.equal(errors.filter((e) => e.file === partialDefault && e.message.includes('msg.type "html" was added')).length, 0);
  assert.equal(errors.filter((e) => e.file === mentions && e.message.includes('msg.type "html" was added')).length, 1);
});

test("MIGRATION-HINT an update switch without case \"html\" fails with one hint naming the note; a default switch is clean", async () => {
  const errors = await checkSketchTypes([annotated, inferred, withDefault, elsewhere]);
  assert.deepEqual(errors.filter((e) => e.file === withDefault), [], "default: return model needs no change");
  for (const file of [annotated, inferred, elsewhere]) {
    const hinted = errors.filter((e) => e.file === file && e.message.includes('msg.type "html" was added'));
    assert.equal(hinted.length, 1, file);
    assert.ok(hinted[0]?.message.includes(MSG_MIGRATION_DOC));
  }
  assert.ok(errors.some((e) => e.file === annotated && e.code === 2366), "the annotated update reports TS2366");
});
