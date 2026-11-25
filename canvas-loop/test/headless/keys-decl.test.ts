// The `keys` export: what a sketch may declare, the errors that name a fix, and
// the replay warning for an events file that sends a key the sketch does not
// declare (plan:canvas-loop-figure-keys).
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseKeysDecl, undeclaredKeyEvents } from "../../src/headless/keys-decl.js";
import { toTeaModule } from "../../src/headless/tea-load.js";

const base = { init: () => ({}), update: (m: object) => m, draw: () => null };

test("keys: a list of key values, or all, with an optional hint; duplicates collapse", () => {
  assert.equal(parseKeysDecl(undefined), undefined);
  assert.deepEqual(parseKeysDecl({ use: [" ", "ArrowUp", "w", "W", "w"], hint: "Hold Space to fly" }), { use: [" ", "ArrowUp", "w", "W"], hint: "Hold Space to fly" });
  assert.deepEqual(parseKeysDecl({ use: "all" }), { use: "all" });
  assert.deepEqual(parseKeysDecl({ use: ["a"], hintCorner: "top-right" }), { use: ["a"], hintCorner: "top-right" });
  assert.deepEqual(toTeaModule({ ...base, keys: { use: ["r"] } }).keys, { use: ["r"] });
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

test("replay warns once per undeclared key, and not for a declared one or for all", () => {
  const events = [
    { type: "keydown", key: "ArrowUp" }, { type: "keyup", key: "ArrowUp" },
    { type: "keydown", key: "r" }, { type: "keydown", key: "r" }, { type: "mousedown" },
  ];
  assert.deepEqual(undeclaredKeyEvents(events, { use: ["ArrowUp"] }).length, 1);
  assert.match(undeclaredKeyEvents(events, { use: ["ArrowUp"] })[0] ?? "", /keydown "r": the sketch's keys do not include it/u);
  assert.match(undeclaredKeyEvents(events, undefined)[0] ?? "", /keydown "ArrowUp": the sketch exports no keys/u);
  assert.deepEqual(undeclaredKeyEvents(events, { use: "all" }), []);
  assert.match(undeclaredKeyEvents([{ type: "keydown", key: "Escape" }], { use: "all" })[0] ?? "", /belongs to the page/u);
});
