import assert from "node:assert/strict";
import { test } from "node:test";
import { printShader } from "@ianb/dapple/pixel";

test("screen print defaults to the full treatment and has a lighter variant", () => {
  assert.equal(printShader(), printShader("screen"));
  assert.notEqual(printShader("light"), printShader());
});
