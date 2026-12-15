// The `keys` export: what a sketch may declare, the errors that name a fix, and
// host diagnostics for an inputs file that sends a key the sketch does not
// declare (plan:dapple-figure-keys).
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseKeysDecl, undeclaredKeyInputs } from "../../src/headless/keys-decl.js";
import { toTeaModule } from "../../src/headless/tea-load.js";

const base = { init: () => ({}), update: (m: object) => m, draw: () => null };

test("keys: a list of key values, or all, with an optional hint; duplicates collapse", () => {
  assert.equal(parseKeysDecl(undefined), undefined);
  assert.deepEqual(parseKeysDecl({ use: [" ", "ArrowUp", "w", "W", "w"], hint: "Hold Space to fly" }), { use: [" ", "ArrowUp", "w", "W"], hint: "Hold Space to fly" });
  assert.deepEqual(parseKeysDecl({ use: "all" }), { use: "all" });
  assert.deepEqual(parseKeysDecl({ use: ["a"], hintCorner: "top-right" }), { use: ["a"], hintCorner: "top-right" });
  assert.deepEqual(toTeaModule({ ...base, accepts: { keys: ["r"] } }).keys, { use: ["r"] });
  assert.equal("keys" in toTeaModule(base), false);
});

test("keys: each mistake is an error naming the fix", () => {
  const cases: [unknown, RegExp][] = [
    [{ use: ["Space"] }, /the space bar is " "/u],
    [{ use: ["Escape"] }, /belongs to the page/u],
    [{ use: ["Tab"] }, /belongs to the page/u],
    [{ use: ["Control"] }, /belongs to the page/u],
    [{ use: ["Meta"] }, /belongs to the page/u],
    [{ use: ["Up"] }, /one character or one of ArrowUp/u],
    [{ use: [] }, /non-empty array/u],
    [{ use: ["a"], hintCorner: "middle" }, /"hintCorner" must be one of bottom-left/u],
    [{ use: ["a"], hint: "x".repeat(49) }, /at most 48 characters/u],
    [["a"], /must be \{ use/u],
  ];
  for (const [raw, message] of cases) assert.throws(() => parseKeysDecl(raw), message, JSON.stringify(raw));
});

test("host diagnostics warn once per undeclared key, and not for a declared one or for all", () => {
  const inputs = [
    { type: "keydown", key: "ArrowUp" }, { type: "keyup", key: "ArrowUp" },
    { type: "keydown", key: "r" }, { type: "keydown", key: "r" }, { type: "mousedown" },
  ];
  assert.deepEqual(undeclaredKeyInputs(inputs, { use: ["ArrowUp"] }).length, 1);
  assert.match(undeclaredKeyInputs(inputs, { use: ["ArrowUp"] })[0] ?? "", /keydown "r": accepts.keys does not include it/u);
  assert.match(undeclaredKeyInputs(inputs, undefined)[0] ?? "", /keydown "ArrowUp": the figure declares no keys/u);
  assert.deepEqual(undeclaredKeyInputs(inputs, { use: "all" }), []);
  assert.match(undeclaredKeyInputs([{ type: "keydown", key: "Escape" }], { use: "all" })[0] ?? "", /belongs to the page/u);
});
