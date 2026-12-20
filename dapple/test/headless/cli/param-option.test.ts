// `dapple run --param name=value`: starting params read by each param's declared type.
import assert from "node:assert/strict";
import { test } from "node:test";
import { paramOptions } from "../../../src/headless/cli/args.js";

const decl = {
  speed: { type: "number", min: 0, max: 10, default: 1 },
  on: { type: "boolean", default: false },
  look: { type: "select", options: ["day", "night"], default: "day" },
  view: { type: "text", default: "" },
  reset: { type: "button" },
} as const;

test("each value is read as its param's type; text keeps its spaces and equals signs", () => {
  assert.deepEqual(paramOptions(["speed=2.5", "on=true", "look=night", "view=10 20 a=b"], decl), { speed: 2.5, on: true, look: "night", view: "10 20 a=b" });
  assert.deepEqual(paramOptions(undefined, decl), {});
  assert.deepEqual(paramOptions(["view="], decl), { view: "" });
});

test("a bad --param names the param and what it takes", () => {
  assert.throws(() => paramOptions(["speed"], decl), /--param speed: expected name=value \(declared: speed, on, look, view\)/u);
  assert.throws(() => paramOptions(["wind=3"], decl), /the figure declares no param "wind"/u);
  assert.throws(() => paramOptions(["speed=fast"], decl), /"speed" takes a number/u);
  assert.throws(() => paramOptions(["on=yes"], decl), /"on" is true or false/u);
  assert.throws(() => paramOptions(["reset=1"], decl), /"reset" is a button/u);
});
