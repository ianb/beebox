// Unit tests for dapple-pin-check.ts's verdict. Run with:
//   node --import tsx --test bin/dapple-pin-check.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkPin } from "./dapple-pin-check.js";

const pin = (commit: string, tree: string): string => JSON.stringify({ url: "https://github.com/ianb/dapple", commit, tree });

test("no pin: inactive", () => {
  assert.deepEqual(checkPin({ pinText: null, copyTree: "t1" }), { ok: true });
});

test("a pin whose tree matches the copy passes", () => {
  assert.deepEqual(checkPin({ pinText: pin("abc123", "t1"), copyTree: "t1" }), { ok: true });
});

test("a hand edit (the copy's tree differs) is refused, naming the update command", () => {
  const verdict = checkPin({ pinText: pin("abc123def456789", "t1"), copyTree: "t2" });
  assert.equal(verdict.ok, false);
  assert.match(verdict.ok ? "" : verdict.message, /pinned copy of https:\/\/github.com\/ianb\/dapple at abc123def456 .*bin\/dapple-update <commit>/);
});

test("a local pin is refused even when its tree matches", () => {
  const verdict = checkPin({ pinText: pin("local", "t1"), copyTree: "t1" });
  assert.match(verdict.ok ? "" : verdict.message, /local upstream checkout/);
});

test("a malformed pin is refused", () => {
  assert.equal(checkPin({ pinText: "{", copyTree: "t1" }).ok, false);
  assert.equal(checkPin({ pinText: JSON.stringify({ commit: "a" }), copyTree: "t1" }).ok, false);
});
