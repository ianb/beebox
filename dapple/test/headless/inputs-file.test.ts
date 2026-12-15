// An inputs file's `today` line: the date a recording was made with, which a
// headless replay gives `u.today` unless `--date` names one.
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseTeaScript, runToday } from "../../src/headless/inputs-file.js";
import { parseTeaInputs } from "../../src/headless/tea-inputs.js";
import { CliError, InputsFileError } from "../../src/headless/errors.js";

const click = { tick: 2, type: "mousedown", x: 1, y: 2 };

test("a today line is read, has no tick, and is not an input; a file without one has no date", () => {
  assert.deepEqual(parseTeaScript([{ type: "today", date: "2026-11-29" }, click], {}), { inputs: [click], today: "2026-11-29" });
  assert.deepEqual(parseTeaScript([click], {}), { inputs: [click], today: undefined });
  assert.deepEqual(parseTeaInputs([click], {}), [click]);
});

test("parseTeaInputs refuses a recording's today line rather than drop its date, and names parseTeaScript", () => {
  for (const line of [{ type: "today", date: "2026-11-29" }, { type: "today", date: "bad" }]) {
    assert.throws(() => parseTeaInputs([click, line], {}), (e: unknown) => e instanceof InputsFileError && /input\[1\] is a "today" line.*parseTeaScript/u.test(e.message));
  }
});

test("a bad, extra or second today line is an error naming it", () => {
  for (const [raw, text] of [
    [[{ type: "today", date: "2026-02-30" }], /input\[0\]: "date": "2026-02-30" is not a calendar date/u],
    [[{ type: "today" }], /input\[0\]: "date": a date must be a "YYYY-MM-DD" string/u],
    [[click, { type: "today", date: "2026-11-29", tick: 0 }], /input\[1\]: a "today" line has only "type" and "date"; got "tick"/u],
    [[{ type: "today", date: "2026-11-29" }, { type: "today", date: "2026-11-29" }], /input\[1\]: a second "today" line/u],
  ] as const) assert.throws(() => parseTeaScript(raw, {}), (e: unknown) => e instanceof InputsFileError && text.test(e.message));
});

test("runToday: --date, else the recorded date, else the default; a --date that differs from the recording is an error", () => {
  assert.equal(runToday({ date: undefined, recorded: undefined }), "2026-01-01");
  assert.equal(runToday({ date: "2026-06-21", recorded: undefined }), "2026-06-21");
  assert.equal(runToday({ date: undefined, recorded: "2026-11-29" }), "2026-11-29");
  assert.equal(runToday({ date: "2026-11-29", recorded: "2026-11-29" }), "2026-11-29");
  assert.throws(() => runToday({ date: "2026-06-21", recorded: "2026-11-29" }), (e: unknown) => e instanceof CliError && /--date 2026-06-21 differs from the inputs file's today line, 2026-11-29/u.test(e.message));
  assert.throws(() => runToday({ date: "June 21", recorded: undefined }), (e: unknown) => e instanceof CliError && /--date: a date must be "YYYY-MM-DD"/u.test(e.message));
});
