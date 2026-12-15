import assert from "node:assert/strict";
import { test } from "node:test";
import { InputsFileError } from "../../src/headless/errors.js";
import { parseTeaInputs } from "../../src/headless/tea-inputs.js";
import { teaRun } from "../../src/headless/tea-runtime/runner.js";
import { toTeaModule } from "../../src/headless/tea-load.js";
import type { LoadedTeaModule } from "../../src/headless/tea-load.js";
import type { Msg, DrawTools } from "../../src/core/tea.js";
import { readDirBytes, readTranscript, teaRunOptions, tmpDir } from "../helpers.js";

// A sketch whose pixels move with the tick number, so an unperturbed run is
// a meaningful thing to diff against.
const mover: LoadedTeaModule = toTeaModule({ accepts: { time: "always" },
  size: { width: 50, height: 50 },
  init: () => ({ tick: 0 }),
  update: (model: { tick: number }, msg: Msg) => (msg.type === "tick" ? { tick: msg.tick } : model),
  draw: (d: DrawTools, model: { tick: number }) => {
    return [
      d.background("#000000"),
      d.circle(model.tick * 4, 25, 4, { fill: "#ffffff" }),
    ];
  },
});

test("a scripted snapshot input forces a capture with its label", async () => {
  const dir = tmpDir();
  // ticks 0..9, every=30 → only ticks 0 and 9 capture on their own. The
  // snapshot pulls tick 5 into the transcript with a labeled heading.
  await teaRun(teaRunOptions(mover, { outDir: dir, ticks: 10, every: 30, inputs: [{ tick: 5, type: "snapshot", label: "midway" }] }));
  assert.match(readTranscript(dir), /### tick 5 — midway/, "labeled snapshot tick appears in the transcript");
});

test("a snapshot input captures without perturbing state", async () => {
  const plain = tmpDir();
  const snapped = tmpDir();
  await teaRun(teaRunOptions(mover, { outDir: plain, ticks: 10, every: 30, inputs: [] }));
  await teaRun(teaRunOptions(mover, { outDir: snapped, ticks: 10, every: 30, inputs: [{ tick: 5, type: "snapshot" }] }));
  const plainTicks = readDirBytes(plain);
  const snappedTicks = readDirBytes(snapped);
  // Every tick the plain run captured is byte-identical in the snapshot run;
  // the snapshot only ADDS tick-0005.png, it changes nothing else.
  for (const [name, bytes] of plainTicks) {
    if (name === "transcript.md" || name === "captures.json") continue;
    assert.deepEqual(snappedTicks.get(name), bytes, `${name} is unchanged by the snapshot`);
  }
  assert.ok(snappedTicks.has("tick-0005.png"), "the snapshot added its tick");
});

test("the inputs parser accepts a snapshot (with and without label) and rejects a non-string label", () => {
  const inputs = parseTeaInputs(
    [
      { tick: 3, type: "snapshot" },
      { tick: 7, type: "snapshot", label: "peak" },
    ],
    {},
  );
  assert.deepEqual(inputs, [
    { tick: 3, type: "snapshot" },
    { tick: 7, type: "snapshot", label: "peak" },
  ]);
  assert.throws(
    () => parseTeaInputs([{ tick: 1, type: "snapshot", label: 5 }], {}),
    (e: unknown) => e instanceof InputsFileError && e.message.includes('"label" must be a string'),
  );
});

test("a mousepath the sketch handles captures its first and last ticks, not the moves between", async () => {
  const dir = tmpDir();
  const follower: LoadedTeaModule = toTeaModule({ accepts: { time: "always", pointer: ["hover"] },
    size: { width: 50, height: 50 },
    init: () => ({ x: 0 }),
    // Handled, with a summary: neither its verdict line nor its summary line makes a move's tick captured.
    // eslint-disable-next-line max-params -- TEA contract signature
    update: (model: { x: number }, msg: Msg, u: { handled: (name: string) => void }) => (msg.type === "pointer" && msg.phase === "move" ? (u.handled("follow"), { x: msg.x }) : model),
    summary: (model: { x: number }) => ({ x: Math.round(model.x) }),
    draw: (d: DrawTools, model: { x: number }) => [d.background("#000000"), d.circle(model.x, 25, 4, { fill: "#ffffff" })],
  });
  const inputs = parseTeaInputs([{ tick: 2, type: "mousepath", points: [[5, 25], [45, 25]], ticks: 8 }], {});
  await teaRun(teaRunOptions(follower, { outDir: dir, ticks: 14, every: 30, inputs }));
  const captured = [...readTranscript(dir).matchAll(/^### tick (\d+)/gm)].map((m) => Number(m[1]));
  assert.deepEqual(captured, [0, 2, 10, 13], "tick 0, the path's ends and the last tick");
});
