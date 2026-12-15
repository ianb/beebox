import assert from "node:assert/strict";
import { test } from "node:test";
import { dateOption, sceneArgs } from "../../../src/headless/cli/args.js";
import { CliError } from "../../../src/headless/errors.js";

test("--scene alone outlines every captured tick; --scene first only the first", () => {
  assert.deepEqual(sceneArgs(["s.ts", "--scene", "--ticks", "4"]), ["s.ts", "--scene=all", "--ticks", "4"]);
  assert.deepEqual(sceneArgs(["s.ts", "--scene", "first", "--ticks", "4"]), ["s.ts", "--scene=first", "--ticks", "4"]);
});

test("--date takes a YYYY-MM-DD calendar date; anything else is an error", () => {
  assert.equal(dateOption(undefined), undefined);
  assert.equal(dateOption("2026-11-29"), "2026-11-29");
  for (const bad of ["2026-11-31", "29-11-2026", "today", ""]) assert.throws(() => dateOption(bad), (e: unknown) => e instanceof CliError && e.message.includes("--date: "), bad);
});
