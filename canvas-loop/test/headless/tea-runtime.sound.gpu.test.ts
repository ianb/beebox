import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Msg } from "../../src/core/tea.js";
import type { Voice } from "../../src/core/sound/voice.js";
import { teaRun } from "../../src/headless/tea-runtime/runner.js";
import type { LoadedTeaModule } from "../../src/headless/tea-load.js";
import { toTeaModule } from "../../src/headless/tea-load.js";
import { readTranscript, teaRunOptions, tmpDir } from "../helpers.js";

interface Model {
  plucks: readonly number[];
}

/** The loaded-module boundary hands models back as `unknown`; this test's model is always a Model. */
function asModel(model: unknown): Model {
  // eslint-disable-next-line no-restricted-syntax -- loaded-module boundary: the runtime passes back the Model this test's init made
  return model as Model;
}

// Plucks a string on frames 10 and 40; each pluck is its own voice.
const module: LoadedTeaModule = {
  params: {},
  canvas: { width: 20, height: 20 },
  init: (): Model => ({ plucks: [] }),
  update: (model, msg: Msg) => {
    const m = asModel(model);
    if (msg.type === "tick" && (msg.frame === 10 || msg.frame === 40)) return { plucks: [...m.plucks, msg.frame] };
    return m;
  },
  draw: () => null,
  sound: (model): readonly Voice[] => asModel(model).plucks.map((at, i) => ({ id: `pluck-${i}`, at, kind: "pluck", freq: 196 })),
};

test("a run's voices become sound.wav, sound.png and transcript lines, the same bytes every run", async () => {
  const a = tmpDir();
  const b = tmpDir();
  assert.deepEqual((await teaRun(teaRunOptions(module, { outDir: a, frames: 60 }))).errors, []);
  await teaRun(teaRunOptions(module, { outDir: b, frames: 60 }));
  const wav = readFileSync(join(a, "sound.wav"));
  assert.ok(wav.equals(readFileSync(join(b, "sound.wav"))), "deterministic");
  assert.equal(wav.length, 44 + 44_100 * 2, "one second of 16-bit mono");
  assert.ok(readFileSync(join(a, "sound.png")).length > 0);
  const transcript = readTranscript(a);
  assert.match(transcript, /sound pluck "pluck-0" 196 Hz/u);
  assert.match(transcript, /sound pluck "pluck-1" 196 Hz/u);
});

test("a longer run keeps the shorter run's audio as its prefix", async () => {
  const short = tmpDir();
  const long = tmpDir();
  await teaRun(teaRunOptions(module, { outDir: short, frames: 30 }));
  await teaRun(teaRunOptions(module, { outDir: long, frames: 60 }));
  const s = readFileSync(join(short, "sound.wav")).subarray(44);
  const l = readFileSync(join(long, "sound.wav")).subarray(44);
  assert.ok(l.subarray(0, s.length).equals(s));
});

test("a run with no sound writes no sound files", async () => {
  const dir = tmpDir();
  await teaRun(teaRunOptions({ ...module, sound: () => [] }, { outDir: dir, frames: 5 }));
  assert.throws(() => readFileSync(join(dir, "sound.wav")));
});

test("a sound export that is not a function is a loader error", () => {
  assert.throws(() => toTeaModule({ init: () => ({}), update: (m: unknown) => m, draw: () => null, sound: 42 }), /"sound" export must be a function/u);
});

test("the run's first voice the budget drops is a warning; later drops are log lines, and the run ends with their count", async () => {
  // Six knocks start on frame 5: the fifth and sixth of one sound are dropped.
  const knocks: LoadedTeaModule = {
    ...module,
    update: (model) => model,
    sound: (): readonly Voice[] => Array.from({ length: 6 }, (_, n): Voice => ({ id: `knock-${n}`, at: 5, kind: "sample", name: "knock" })),
  };
  const dir = tmpDir();
  const result = await teaRun(teaRunOptions(knocks, { outDir: dir, frames: 10 }));
  assert.deepEqual(result.warnLines, ['frame 0: sound "knock-4" knock (starts frame 5) dropped: 4 voices of the same sound already start within 15 frames of it. Return fewer voices of one sound close together (canvas-loop docs, sound-samples).']);
  const transcript = readTranscript(dir);
  assert.match(transcript, /log: sound dropped "knock-5" knock: 4 of the same sound/u);
  assert.match(transcript, /log: 2 voices dropped by the voice budget/u);
});
