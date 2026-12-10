// `u.warn` and `v.warn`: one warning per key and call line with the sketch's line, counted with its frames, and no extra frame captures.
import assert from "node:assert/strict";
import { test } from "node:test";
import { teaRun } from "../../src/headless/tea-runtime/runner.js";
import { toTeaModule } from "../../src/headless/tea-load.js";
import type { Msg } from "../../src/core/tea.js";
import { readTranscript, teaRunOptions, tmpDir } from "../helpers.js";

interface Warner {
  warn: (key: string, message: string) => void;
}

function sketch(warns: boolean): ReturnType<typeof toTeaModule> {
  return toTeaModule({
    canvas: { width: 20, height: 20 },
    init: () => ({ frame: 0 }),
    update: (...[model, msg, u]: [{ frame: number }, Msg, Warner]) => {
      if (warns && msg.type === "tick" && msg.frame >= 3) u.warn("prob-sum", "probabilities sum to more than 1");
      return msg.type === "tick" ? { frame: msg.frame } : model;
    },
    draw: (v: Warner & { background: (c: string) => unknown }, model: { frame: number }) => {
      if (warns && model.frame >= 5 && model.frame < 8) v.warn("too-dark", "the background is nearly black");
      return v.background(model.frame % 2 === 0 ? "#000000" : "#101010");
    },
  });
}

test("a warning raised every frame is one line with its sketch line, a count and a frame span, and forces no capture", async () => {
  const dir = tmpDir();
  const result = await teaRun(teaRunOptions(sketch(true), { outDir: dir, frames: 12 }));
  const quiet = await teaRun(teaRunOptions(sketch(false), { outDir: tmpDir(), frames: 12 }));
  assert.equal(result.errors.length, 0);
  assert.equal(result.warnLines.length, 2, result.warnLines.join("\n"));
  assert.match(result.warnLines[0] ?? "", /^frame 3: prob-sum: probabilities sum to more than 1 \(at .*warn\.gpu\.test\.ts:\d+:\d+\)$/u);
  assert.match(result.warnLines[1] ?? "", /^frame 5: too-dark: /u);
  assert.equal(result.warnSummary.length, 2);
  assert.match(result.warnSummary[0] ?? "", /^prob-sum: frames 3–11, 9 frames \(at /u);
  assert.match(result.warnSummary[1] ?? "", /^too-dark: frames 5–7, 3 frames \(at /u);
  assert.equal(result.imageCount, quiet.imageCount, "a warning forces no frame capture");
  assert.deepEqual(
    result.captures.map((c) => c.frame),
    quiet.captures.map((c) => c.frame),
  );
  assert.ok(readTranscript(dir).includes("warning summary: prob-sum: frames 3–11, 9 frames"));
});

test("one helper warning from both update and draw is one line and one count per frame; two calls on one line are one warning", async () => {
  const both = (api: Warner): void => api.warn("same", "raised in a helper");
  const twice = (api: Warner): void => void [api.warn("pair", "first"), api.warn("pair", "second")];
  const module = toTeaModule({
    canvas: { width: 20, height: 20 },
    init: () => ({ frame: 0 }),
    update: (...[model, msg, u]: [{ frame: number }, Msg, Warner]) => {
      both(u);
      return msg.type === "tick" ? { frame: msg.frame } : model;
    },
    draw: (v: Warner & { background: (c: string) => unknown }, model: { frame: number }) => {
      both(v);
      twice(v);
      return v.background(model.frame % 2 === 0 ? "#000000" : "#101010");
    },
  });
  const result = await teaRun(teaRunOptions(module, { outDir: tmpDir(), frames: 4 }));
  assert.equal(result.warnLines.filter((l) => l.includes("same:")).length, 1, result.warnLines.join("\n"));
  assert.equal(result.warnLines.filter((l) => l.includes("pair:")).length, 1, result.warnLines.join("\n"));
  assert.match(result.warnSummary.find((l) => l.startsWith("same:")) ?? "", /^same: frames 0–3, 4 frames/u);
});
