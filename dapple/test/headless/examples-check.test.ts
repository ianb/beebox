// The lines that fail an example: a tick-tagged warning or error, and a scripted
// input that engaged nothing.
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderTranscript } from "../../src/headless/transcript.js";
import { transcriptFailure, transcriptProblems } from "../../src/headless/examples-check.js";

test("transcriptProblems finds tick-tagged warnings, errors and unhandled inputs, and nothing else", () => {
  const text = [
    "# dapple transcript",
    "- inputs: `bounce-tea-inputs.json`",
    "**[tick 3]** warn: d.circle made a drawing that was not returned",
    "**[tick 4]** mousedown (180,216) on ball → grab",
    "**[tick 5]** mousedown (200,150) → (unhandled)",
    "**[tick 6]** keydown r → Δmodel",
    "**[tick 7]** log: the warn: in a log line is not a warning",
    "**[tick 8]** error: console.error from the sketch",
    "**[tick 120]** log: mousemove: 3 more unhandled (not listed)",
  ].join("\n");
  assert.deepEqual(transcriptProblems(text), [
    "**[tick 3]** warn: d.circle made a drawing that was not returned",
    "**[tick 5]** mousedown (200,150) → (unhandled)",
    "**[tick 8]** error: console.error from the sketch",
  ]);
});

test("a bad example fails on either a real warning or an unhandled input in a rendered transcript", () => {
  const meta = { sketchPath: "bad-tea.ts", seed: 42, today: "2026-01-01", ticks: 41, tickRate: 60, inputsPath: "bad-tea-inputs.json", width: 30, height: 30 };
  const warning = renderTranscript(meta, [{ kind: "log", level: "warn", tick: 40, message: "lost drawing" }]);
  const unhandled = renderTranscript(meta, [{ kind: "input", tick: 0, input: "key down r", verdict: "(unhandled)" }]);
  for (const text of [warning, unhandled]) assert.equal(transcriptFailure("bad", text)?.ok, false);
  assert.equal(transcriptFailure("good", renderTranscript(meta, [])), undefined);
});
