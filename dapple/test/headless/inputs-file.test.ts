// An inputs file's metadata lines, and the date a headless run uses without
// a clock (`--date`, else the default). A `today` line is not one of them: it
// is an unknown input type.
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseTeaScript, runToday } from "../../src/headless/inputs-file.js";
import { parseTeaInputs } from "../../src/headless/tea-inputs.js";
import { CliError, InputsFileError } from "../../src/headless/errors.js";

const click = { tick: 2, type: "mousedown", x: 1, y: 2 };

test("a file of inputs has no date", () => {
  assert.deepEqual(parseTeaScript([click], {}), { inputs: [click] });
  assert.deepEqual(parseTeaInputs([click], {}), [click]);
});

test("a today line fails as any unknown input type does", () => {
  const unknown = (e: unknown): boolean => e instanceof InputsFileError && /input\[1\]: "type" must be one of mousedown\|.*\|clock$/u.test(e.message) && !/today/u.test(e.message);
  for (const read of [parseTeaScript, parseTeaInputs]) {
    assert.throws(() => read([click, { tick: 0, type: "today", date: "2026-11-29" }], {}), unknown);
  }
  // In a sequence too, where entries carry no tick.
  assert.throws(() => parseTeaScript([{ type: "mousedown", x: 1, y: 2 }, { type: "today", date: "2026-11-29" }], {}), unknown);
});

test("runToday: --date, else the default; a bad --date is an error", () => {
  assert.equal(runToday(undefined), "2026-01-01");
  assert.equal(runToday("2026-06-21"), "2026-06-21");
  assert.throws(() => runToday("June 21"), (e: unknown) => e instanceof CliError && /--date: a date must be "YYYY-MM-DD"/u.test(e.message));
});
