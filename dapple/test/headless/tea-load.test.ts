// The loader ignores a `renderer` export: it was the marker of the move to the
// scene renderer, and a figure written then still exports it. Every sketch
// draws on the scene renderer.
import assert from "node:assert/strict";
import { test } from "node:test";
import { toTeaModule } from "../../src/headless/tea-load.js";

test("a renderer export, whatever its value, is ignored", () => {
  const base = { init: () => ({}), update: (m: object) => m, draw: () => null };
  for (const renderer of ["scene", "Scene", true]) assert.deepEqual(Object.keys(toTeaModule({ ...base, renderer })), Object.keys(toTeaModule(base)));
});

test("MIGRATION-HINT the loader rejects retired module names even without type checking", () => {
  const base = { init: () => ({}), update: (m: object) => m, draw: () => null };
  assert.throws(() => toTeaModule({ setup: () => {} }), /p5-style sketch form is retired/u);
  assert.throws(() => toTeaModule({ ...base, canvas: {} }), /canvas export was renamed to size/u);
  assert.throws(() => toTeaModule({ ...base, activity: () => ({}) }), /activity export was renamed to summary/u);
  assert.throws(() => toTeaModule({ ...base, accepts: { params: { reset: { type: "trigger" } } } }), /"trigger" was renamed to "button"/u);
});
